// Lettura di scontrini e cartellini con un modello che legge le immagini (tramite il server).
// Le funzioni pure sono in H e si provano con Node (tests/ai-scan.test.mjs). Il resto gira solo nel browser:
// prepareImage (foto -> JPEG base64), aiScan (chiama api('scan')) e la riga "Letture automatiche" nella pagina Gruppo.
(function () {
  'use strict';

  const MAX_SIDE = 2000;
  const MAX_BYTES = 4 * 1024 * 1024;
  const USD_TO_EUR = 0.92;
  const UNITS = ['pz', 'kg', 'l'];
  // Tentativi in ordine: lato lungo massimo e qualità JPEG. Si scende solo se la foto pesa più di 4 MB.
  const ATTEMPTS = [{max: MAX_SIDE, quality: 0.85}, {max: 1600, quality: 0.8}, {max: 1280, quality: 0.75}, {max: 1000, quality: 0.7}];

  /* ---------- funzioni pure ---------- */

  const isNum = v => typeof v === 'number' && Number.isFinite(v);
  const num = v => {
    if (v === null || v === undefined || v === '') return null;
    const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const text = (v, max = 200) => (typeof v === 'string' || isNum(v) ? String(v) : '').replace(/\s+/g, ' ').trim().slice(0, max);
  const same = (a, b) => text(a).toLowerCase() === text(b).toLowerCase() && text(a) !== '';
  const unitOf = u => {
    const k = text(u, 20).toLowerCase();
    if (UNITS.includes(k)) return k;
    if (/^(kg|chil|kilo)/.test(k)) return 'kg';
    if (/^(l|lt|ltr|lit)/.test(k)) return 'l';
    return 'pz';
  };

  // Prezzo in euro (numero) -> centesimi interi, senza gli errori dei decimali (1.005 -> 101).
  const cents = euro => Math.round(Number((Number(euro) * 100).toPrecision(12)));
  // 1.5 -> "1,50"
  const euros = n => (cents(n) / 100).toFixed(2).replace('.', ',');
  const eurosText = n => euros(n) + ' €';

  // Dimensioni dopo il ridimensionamento: il lato lungo non supera max, mai ingrandire.
  function fitSize(width, height, max = MAX_SIDE) {
    const w = Math.max(1, Math.round(width)), h = Math.max(1, Math.round(height));
    const long = Math.max(w, h);
    if (long <= max) return {width: w, height: h};
    const k = max / long;
    return {width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k))};
  }

  const stripPrefix = dataUrl => String(dataUrl || '').replace(/^data:[^,]*,/, '');
  // Peso in byte dei dati dentro una stringa base64.
  const base64Bytes = b64 => {
    const s = String(b64 || '');
    return Math.floor(s.length * 3 / 4) - (s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0);
  };

  // Prodotto dell'elenco (state.products: [nome, categoria, codice, unità]) con questo nome, senza badare alle maiuscole.
  const findProduct = (products, name) => text(name) ? (products || []).find(p => same(p[0], name)) || null : null;

  // Righe della revisione. Ogni riga: {name, existing, category, qty, unit, price, discount, raw, scanUnit}
  // (scanUnit = unità letta; se è diversa da quella del prodotto in elenco, la schermata avvisa).
  // Un prodotto già in elenco tiene nome, categoria e unità dell'elenco (il server vuole la stessa unità).
  function reviewRows(scan, products) {
    const out = [];
    for (const it of (scan && Array.isArray(scan.items) ? scan.items : [])) {
      if (!it || typeof it !== 'object') continue;
      const raw = text(it.raw), printed = text(it.name) || raw;
      if (!printed) continue;
      const known = findProduct(products, it.match) || findProduct(products, printed);
      const qty = num(it.qty) > 0 ? num(it.qty) : 1;
      const scanUnit = unitOf(it.unit);
      let price = num(it.unit_price);
      const total = num(it.line_total);
      if (price === null && total !== null) price = total / qty;
      if (price !== null && !(price > 0)) price = null;
      if (price !== null) price = cents(price) / 100;
      const unit = known ? known[3] : scanUnit;
      const row = {
        name: known ? known[0] : printed,
        existing: known ? known[0] : null,
        category: known ? known[1] : text(it.category, 80) || 'Spesa',
        qty, unit, price,
        discount: num(it.discount) > 0 ? num(it.discount) : 0,
        raw, scanUnit
      };
      out.push(row);
    }
    return out;
  }
  const unitName = u => u === 'kg' ? 'kg' : u === 'l' ? 'litro' : 'pezzo';

  // Quantità in parole per la riga di dettaglio ("2 pz", "0,820 kg"); vuoto per un pezzo solo.
  function qtyText(qty, unit) {
    if (!(qty > 0) || (qty === 1 && unit === 'pz')) return '';
    const n = Number.isInteger(qty) ? String(qty) : String(Number(qty.toFixed(3))).replace('.', ',');
    return (unit === 'kg' ? 'Peso ' : 'Quantità ') + n + ' ' + unit;
  }

  // Somma delle righe in euro: line_total se c'è, altrimenti quantità x prezzo meno lo sconto.
  function linesSum(scan) {
    let c = 0;
    for (const it of (scan && Array.isArray(scan.items) ? scan.items : [])) {
      if (!it || typeof it !== 'object') continue;
      const total = num(it.line_total), price = num(it.unit_price), qty = num(it.qty) > 0 ? num(it.qty) : 1;
      if (total !== null) c += cents(total);
      else if (price !== null) c += cents(price * qty) - cents(num(it.discount) > 0 ? num(it.discount) : 0);
    }
    return c / 100;
  }

  // Frase sul totale: {state:'ok'|'mismatch'|'unknown', text}.
  function checkMessage(scan) {
    const total = scan ? num(scan.total) : null;
    if (total === null || total <= 0) return {state: 'unknown', text: 'Totale non letto: controlla le righe una per una.'};
    const sum = linesSum(scan);
    if (scan.check === 'mismatch') {
      return {state: 'mismatch', text: 'Il totale dello scontrino (' + eurosText(total) + ') non coincide con la somma delle righe (' + eurosText(sum) + '): controlla.'};
    }
    if (scan.check === 'ok') return {state: 'ok', text: 'Il totale dello scontrino (' + eurosText(total) + ') coincide con le righe.'};
    return {state: 'unknown', text: 'Totale dello scontrino: ' + eurosText(total) + '. Non riesco a confrontarlo con le righe.'};
  }

  // Id del negozio che ha questo nome e questo indirizzo (state.shops: [id, nome, indirizzo, ...]); l'ultimo se ce ne sono più d'uno.
  function findShopId(shops, name, address) {
    const rows = (shops || []).filter(r => r && same(r[1], name) && text(r[2]).toLowerCase() === text(address).toLowerCase());
    return rows.length ? String(rows[rows.length - 1][0]) : '';
  }

  // Che fare col negozio letto: usare uno già in elenco o proporre di aggiungerlo.
  function shopPlan(shop, shops) {
    const name = text(shop && shop.name), address = text(shop && shop.address);
    const id = shop && shop.match_id !== null && shop.match_id !== undefined ? String(shop.match_id) : '';
    const list = shops || [];
    if (id && list.some(r => r && String(r[0]) === id)) return {kind: 'match', id, name, address};
    if (!name) return {kind: 'none', id: '', name: '', address: ''};
    const again = findShopId(list, name, address);
    if (again) return {kind: 'match', id: again, name, address};
    return {kind: 'new', id: '', name, address, label: 'Aggiungi «' + name + '»' + (address ? ' (' + address + ')' : '')};
  }

  // Data dello scontrino (AAAA-MM-GG) -> "5 dicembre 2026"; vuoto se non è valida.
  const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  function dateText(date) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(text(date, 20));
    if (!m) return '';
    const mo = Number(m[2]), d = Number(m[3]);
    return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? d + ' ' + MONTHS[mo - 1] + ' ' + m[1] : '';
  }

  // Cartellino: cosa mettere nel modulo. Se il prodotto è già in elenco vale la sua unità: il prezzo
  // si prende da quello del cartellino o da quello al kg/litro, a seconda di quale ha la stessa unità.
  function labelPlan(scan, products) {
    const it = scan && Array.isArray(scan.items) && scan.items[0] && typeof scan.items[0] === 'object' ? scan.items[0] : {};
    const ref = scan && scan.reference_price && num(scan.reference_price.value) > 0
      ? {value: cents(num(scan.reference_price.value)) / 100, unit: unitOf(scan.reference_price.unit)} : null;
    const matched = findProduct(products, it.match);
    const printed = text(it.name) || text(it.raw);
    const known = matched || findProduct(products, printed);
    let price = num(it.unit_price);
    price = price !== null && price > 0 ? cents(price) / 100 : null;
    let unit = unitOf(it.unit), reference = ref, note = '';
    if (known) {
      if (known[3] !== unit) {
        if (ref && ref.unit === known[3]) { price = ref.value; reference = null; }
        else if (price !== null) note = 'In lista è per ' + unitName(known[3]) + ': controlla il prezzo.';
      }
      unit = known[3];
    }
    const barcode = /^\d{8}$|^\d{13}$/.test(text(scan && scan.barcode, 20)) ? text(scan.barcode, 20) : '';
    return {
      name: known ? known[0] : printed,
      matched: !!matched,
      barcode, price, unit, note,
      reference: reference && reference.unit !== unit ? reference : null
    };
  }

  // Avanzamento di finta mentre il server legge (5-20 secondi): sale in fretta e poi rallenta, mai oltre il 92%.
  function progressAt(ms) {
    const t = Math.max(0, Number(ms) || 0);
    const fraction = Math.min(0.92, 0.92 * (1 - Math.exp(-t / 9000)));
    const message = t < 4000 ? 'Lettura dello scontrino…' : t < 12000 ? 'Lettura dello scontrino… sto leggendo le righe' : 'Lettura dello scontrino… ancora un momento';
    return {fraction, message};
  }

  // Riga sul consumo: "Letture automatiche questo mese: 12 · costo stimato 0,05 €" (dollari -> euro a 0,92).
  function costText(costUsd) {
    const eur = (num(costUsd) > 0 ? num(costUsd) : 0) * USD_TO_EUR;
    if (eur > 0 && Math.round(eur * 100) < 1) return '< 0,01 €';
    return eurosText(eur);
  }
  function usageText(month) {
    if (!month || typeof month !== 'object') return '';
    const count = Math.max(0, Math.round(num(month.count) || 0));
    const free = text(month.tier, 20).toLowerCase() === 'free';
    return 'Letture automatiche questo mese: ' + count + ' · costo stimato ' + costText(month.cost_usd) + (free ? ' (fascia gratuita: oggi non paghi)' : '');
  }

  // Si può usare solo se il server ha mandato una lettura.
  function pickScan(result) {
    const s = result && result.scan;
    return s && typeof s === 'object' && Array.isArray(s.items) ? s : null;
  }

  // Legge una foto: la prepara e chiede la lettura al server. deps serve ai test.
  async function aiScan(kind, file, deps) {
    const d = deps || {};
    const call = d.api || (typeof api === 'function' ? api : null);
    const prepare = d.prepareImage || prepareImage;
    if (!call) throw Error('Lettura automatica non disponibile.');
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw Error('Per questa operazione serve Internet.');
    const image = await prepare(file);
    const result = await call('scan', {kind, image, mime: 'image/jpeg'});
    if (result === undefined) throw Error('Accesso scaduto. Accedi di nuovo.');
    if (d.onResult) d.onResult(result);
    const scan = pickScan(result);
    if (!scan) throw Error('Non riesco a leggere la foto. Riprova con più luce.');
    return scan;
  }

  /* ---------- foto -> JPEG base64 (solo nel browser) ---------- */

  async function decode(file) {
    if (typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(file, {imageOrientation: 'from-image'});
        return {source: bmp, width: bmp.width, height: bmp.height, done: () => bmp.close && bmp.close()};
      } catch (e) { /* vecchio Safari: si passa dall'immagine */ }
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch (e) {
      URL.revokeObjectURL(url);
      throw Error('Non riesco a leggere la foto. Riprova con più luce.');
    }
    // L'immagine applica da sola l'orientamento EXIF (image-orientation: from-image è il comportamento di base).
    return {source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url)};
  }

  async function prepareImage(file) {
    if (!file) throw Error('Non riesco a leggere la foto. Riprova con più luce.');
    const pic = await decode(file);
    try {
      for (const a of ATTEMPTS) {
        const {width, height} = fitSize(pic.width, pic.height, a.max);
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(pic.source, 0, 0, width, height);
        const b64 = stripPrefix(canvas.toDataURL('image/jpeg', a.quality));
        canvas.width = canvas.height = 0;
        if (b64 && base64Bytes(b64) <= MAX_BYTES) return b64;
      }
    } finally { pic.done(); }
    throw Error('Foto troppo grande.');
  }

  const H = {MAX_SIDE, MAX_BYTES, USD_TO_EUR, ATTEMPTS, cents, euros, eurosText, fitSize, stripPrefix, base64Bytes, findProduct, reviewRows, qtyText, linesSum, checkMessage, findShopId, shopPlan, dateText, labelPlan, progressAt, costText, usageText, pickScan, aiScan, unitName};
  if (typeof module === 'object' && module.exports) module.exports = H;
  if (typeof document === 'undefined') return;

  /* ---------- riga sul consumo, nella pagina Gruppo ---------- */

  const style = document.createElement('style');
  style.textContent = '#scan-usage{font-size:14px;max-width:640px;margin-top:16px;overflow-wrap:anywhere}#scan-usage:empty{display:none}';
  document.head.append(style);

  const usage = document.createElement('p');
  usage.id = 'scan-usage';
  usage.setAttribute('role', 'status');
  const shopsBox = document.getElementById('shop-group');
  if (shopsBox) shopsBox.after(usage);
  else { const g = document.getElementById('group'); if (g) g.append(usage); }

  function showUsage(s) { usage.textContent = usageText(s && s.scan_month); }

  // draw() è globale: lo avvolgiamo, così la riga si aggiorna a ogni cambio di stato.
  if (typeof window.draw === 'function' && !window.draw.aiWrapped) {
    const original = window.draw;
    const wrapped = function (s) {
      const r = original.apply(this, arguments);
      try { showUsage(s); } catch (e) { /* la riga non deve mai bloccare il disegno */ }
      return r;
    };
    wrapped.aiWrapped = true;
    window.draw = wrapped;
  }
  if (typeof state !== 'undefined' && state) showUsage(state);

  window.AiScan = H;
  window.prepareImage = prepareImage;
  window.aiScan = (kind, file) => aiScan(kind, file, {
    onResult: result => {
      // Il consumo cambia con ogni lettura: si aggiorna la riga e lo stato in memoria, senza ridisegnare tutto.
      if (result && result.scan_month) {
        if (typeof state !== 'undefined' && state) state.scan_month = result.scan_month;
        showUsage(result);
      }
    }
  });
})();
