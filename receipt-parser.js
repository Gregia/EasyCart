// Lettura del testo dello scontrino (OCR): restituisce {shop, products:[{name, price, unit, note?}]}.
function parseReceipt(text) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const fiscal = /^(?:documento|scontrino|p\.?\s*iva|partita|via\b|viale\b|piazza\b|tel\b|cassa\b|descrizione|codice|data\b)/i;
  const chains = /\b(?:coop|conad|esselunga|lidl|eurospin|aldi|carrefour|pam|despar|iper|tigros|famila|penny|md|bennet)\b/i;
  const legal = /(?:^|[^a-z])(?:s\.?p\.?a|s\.?r\.?l|s\.?a\.?s|s\.?n\.?c|s\.?c\.?a\.?r\.?l|soc(?:iet[àa])?|cooperativa|gmbh)(?![a-z])|&\s*c\b/i;

  // Negozio: prima riga plausibile nelle prime 8, saltando la ragione sociale se altrove compare una catena nota
  const head = lines.slice(0, 8);
  const plausible = head.filter(line => /[a-z]{3}/i.test(line) && !fiscal.test(line) && !/\d+[.,]\d{2}$/.test(line));
  const shop = plausible.find(line => !(legal.test(line) && head.some(other => other !== line && chains.test(other)))) || plausible[0] || '';

  const stop = /^(?:totale(?!\w)(?!\s+(?:sconti|risparmi))|pagamento|contante|bancomat|carta di|resto\b|importo pagato|da pagare)/i;
  const skip = /\b(?:iva|subtotale|imponibile|risparmio|pagato|punti|saldo|arrotondamento|sconto|sconti|totale|resto|contante|bancomat|credito|importo|articoli|tessera|bollini)\b|carta (?:di|fedelt|socio|soci|fidaty)/i;
  const dateRe = /\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\b|\b\d{1,2}:\d{2}\b/;
  const voidRe = /^(?:reso|storno|annull\w*|ann\.?|rimborso)(?![a-z])/i;
  const discountStart = /^(?:sconto|sc\.?|promo(?:zione)?|riduzione|offerta|coupon|ribasso|abbuono)(?![a-z])/i;
  const discountAny = /sconto|promo|riduzione|coupon/i;
  const bareDiscount = /^-\d+,\d{2}(?:\s*[a-z*])?$/i;
  const summary = /\b(?:totale|complessiv\w*|cumulat\w*|sconti)\b/i;
  // "2 X 0,85", "0,820 kg x 1,50 /kg", "KG 0,820 X 1,50", con totale facoltativo
  const qtyLine = /^(?:(kg|l|lt)\s*)?(\d+(?:,\d+)?)\s*(kg|l|lt|pz)?\s*[x×]\s*(?:(kg|l|lt)\s*)?(\d+,\d{2})(?:\s*\/\s*(kg|l|lt))?(?:\s+(\d+,\d{2}))?(?:\s*(?:[a-z*]|\d{1,2}%))*$/i;
  const qtyInName = /^(.*?)\s+(\d+(?:,\d+)?)\s*(kg|l|lt|pz)?\s*[x×]\s*(\d+,\d{2})(?:\s*\/\s*(kg|l|lt))?$/i;
  const productLine = /^(.+?)\s+(-?\d+,\d{2})(?:\s*(?:[a-z*#]|\d{1,2}\s?%)){0,2}$/i;

  const money = s => Math.round(parseFloat(s.replace(',', '.')) * 100);
  const fmt = cents => (cents / 100).toFixed(2).replace('.', ',');
  const tidy = s => s.replace(/^\d{5,}\s+/, '').replace(/\s+\d{1,2}\s?%$/, '').replace(/[\s*#.:-]+$/, '').replace(/\s+/g, ' ').trim();
  // Pulisce il rumore OCR: simboli, €/EUR, "1 ,29", "1.29", "0,30-", "- 0,30"
  const clean = line => line
    .replace(/[|_~•¦]/g, ' ')
    .replace(/€|(^|[^a-z])eur(?![a-z])/gi, '$1 ')
    .replace(/(\d)\s+([.,])\s*(?=\d)/g, '$1$2')
    .replace(/(\d[.,]\d?)o(?![a-z])/gi, (m, digits) => digits + '0')
    .replace(/(\d)\.(?=\d{2,3}(?!\d))/g, '$1,')
    .replace(/(\d,\d{2})-(?=\s|$)/g, '-$1')
    .replace(/(^|\s)-\s+(?=\d)/g, '$1-')
    .replace(/\s+/g, ' ').trim();
  // Dettaglio quantità/peso da una riga "q x prezzo"
  const detail = (qty, unit, price) => {
    unit = (unit || '').toLowerCase();
    if (unit === 'lt') unit = 'l';
    if (!unit) unit = qty.includes(',') ? 'kg' : 'pz';
    const n = parseFloat(qty.replace(',', '.'));
    const note = unit === 'pz' ? (n === 1 ? '' : 'Quantità ' + qty) : (unit === 'kg' ? 'Peso ' : 'Quantità ') + qty + ' ' + unit;
    return {qty: n, unit, price: money(price), note};
  };
  const fits = (d, total) => Math.abs(d.qty * d.price - total) <= (d.unit === 'pz' ? 1 : Math.max(2, total * 0.01));

  const products = [];
  const find = test => { for (let i = products.length - 1; i >= 0; i--) if (test(products[i])) return i; return -1; };
  const attach = (product, d) => Object.assign(product, {price: d.price, unit: d.unit, qty: d.qty, detail: d.note, detailed: true});
  const discount = cents => {
    const p = products[products.length - 1];
    if (!p || cents <= 0 || cents >= p.total) return;
    p.before = p.before || p.price;
    p.total -= cents;
    p.price = Math.round(p.total / p.qty);
  };
  const cancel = (name, cents, anything) => {
    const key = name.toLowerCase();
    let i = key ? find(p => p.name.toLowerCase().includes(key) || key.includes(p.name.toLowerCase())) : -1;
    if (i < 0) i = find(p => p.gross === cents);
    if (i < 0 && anything) i = products.length - 1;
    if (i >= 0) products.splice(i, 1);
  };

  let pending = null;
  for (const raw of lines) {
    const line = clean(raw);
    if (!line || dateRe.test(raw)) continue;
    if (stop.test(line)) break;

    const q = qtyLine.exec(line);
    if (q) {
      const d = detail(q[2], q[3] || q[1] || q[4] || q[6], q[5]);
      const prev = products[products.length - 1];
      if (prev && !prev.detailed && fits(d, prev.gross)) attach(prev, d); else pending = d;
      continue;
    }

    const amounts = line.match(/-?\d+,\d{2}(?!\d)/g) || [];
    if (voidRe.test(line)) {
      const rest = line.replace(voidRe, '').trim(), m = rest.match(/^(.*?)\s*-?(\d+,\d{2})(?:\s*[a-z*])*$/i);
      if (m) cancel(tidy(m[1]), money(m[2]), true);
      continue;
    }
    const keyword = discountStart.test(line) || (discountAny.test(line) && /-\d+,\d{2}\D*$/.test(line));
    if (bareDiscount.test(line) || (keyword && !summary.test(line))) {
      if (amounts.length) discount(Math.abs(money(amounts[amounts.length - 1])));
      continue;
    }
    if (fiscal.test(line) || skip.test(line)) continue;

    const match = line.match(productLine);
    if (!match) continue;
    let name = tidy(match[1]);
    const total = money(match[2]);
    if (total < 0) { cancel(name, -total, false); continue; }
    if (!/[a-zà-ÿ]{2}/i.test(name)) continue;
    const product = {name, price: total, unit: 'pz', qty: 1, total, gross: total, detail: ''};
    const same = name.match(qtyInName);
    if (same && /[a-zà-ÿ]{2}/i.test(same[1])) {
      product.name = tidy(same[1]);
      attach(product, detail(same[2], same[3] || same[5], same[4]));
    } else if (pending && fits(pending, total)) attach(product, pending);
    pending = null;
    products.push(product);
  }

  return {shop, products: products.map(p => {
    const note = [p.detail, p.before && 'Sconto applicato: da ' + fmt(p.before) + ' €'].filter(Boolean).join(' · ');
    return note ? {name: p.name, price: fmt(p.price), unit: p.unit, note} : {name: p.name, price: fmt(p.price), unit: p.unit};
  })};
}
if (typeof module === 'object' && module.exports) module.exports = { parseReceipt };
