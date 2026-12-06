// Foto del cartellino a scaffale: legge il testo di un cartellino (OCR) e compila il modulo prezzo.
(function () {
  'use strict';

  /* ---------- Parser ---------- */

  const CUR = '(?:€|eur(?:o)?\\b)';
  // Importo con virgola o punto; accetta anche gli spazi che l'OCR mette nel mezzo ("1,2 9", "1 29").
  const AMT = '\\d{1,3}(?:[ \\t]*[.,][ \\t]*\\d(?:[ \\t]?\\d)?|[ \\t]\\d{2})(?!\\d)';
  const UNIT = '(kg|k\\.?g|chil[oi]|kilo|litri|litro|ltr|lt|l)(?![a-zà-ù\'’])';
  const ETTO = '(?:hg|etto|ettogrammo|100[ \\t]*(?:g|gr|ml|cl)|10[ \\t]*dl)(?![a-zà-ù])';
  const MARK_POST = '(?:\\/|\\bal(?:l[\'’])?|\\bper\\b)';
  const MARK_PRE = '(?:' + CUR + '[ \\t]*\\/|\\bprezzo(?:[ \\t]*\\/|[ \\t]+(?:al|per))?|\\bal(?:l[\'’])?|\\bper\\b|\\/)';

  const RE_ETTO_POST = new RegExp(AMT + '[ \\t]*' + CUR + '?[ \\t]*' + MARK_POST + '[ \\t]*' + ETTO, 'gi');
  const RE_ETTO_PRE = new RegExp(MARK_PRE + '[ \\t]*' + ETTO + '[ \\t:=]*' + CUR + '?[ \\t]*' + AMT, 'gi');
  const RE_UNIT_POST = new RegExp('(' + AMT + ')[ \\t]*' + CUR + '?[ \\t]*' + MARK_POST + '[ \\t]*' + UNIT, 'gi');
  const RE_UNIT_PRE = new RegExp(MARK_PRE + '[ \\t]*' + UNIT + '\\.?[ \\t:=]*' + CUR + '?[ \\t]*(' + AMT + ')', 'gi');
  const RE_UNIT_NEXT_LINE = new RegExp(MARK_PRE + '[ \\t]*' + UNIT + '\\.?[ \\t:=]*' + CUR + '?[ \\t]*\\n[ \\t]*' + CUR + '?[ \\t]*(' + AMT + ')', 'gi');

  const RE_DISCOUNTS = [
    new RegExp('(?:sconto|risparmi\\w*|risparmio|riduzione|taglio)[ \\t:.\\-]*(?:di[ \\t]*)?' + CUR + '?[ \\t]*' + AMT + '[ \\t]*' + CUR + '?', 'gi'),
    new RegExp(AMT + '[ \\t]*' + CUR + '?[ \\t]*(?:di[ \\t]+)?(?:sconto|risparmio)', 'gi'),
    /(^|\s)-[ \t]?\d{1,3}[.,]\d{1,2}(?!\d)[ \t]*(?:€|eur(?:o)?\b)?/gi
  ];
  const RE_DATES = [
    /\b(?:dal|al|fino\s+al|entro(?:\s+il)?|scad\w*|val\w*|data)\b[ \t:.]*\d{1,2}[\/.\-]\d{1,2}(?:[\/.\-]\d{2,4})?/gi,
    /\b\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}\b/g,
    /\b\d{1,2}\/\d{1,2}\b/g
  ];
  const RE_SHELF_NOISE = /\b(?:corsia|scaffale|ripiano|reparto|rep|rip|banco|settore|cod|codice|art|articolo|lotto|plu|sku|ubicazione)\b\.?[ \t:#nº°.]*[A-Za-z]?\d[\w\-\/]*/gi;
  const RE_PERCENT = /[-–]?[ \t]?\d{1,2}(?:[.,]\d{1,2})?[ \t]*%/g;
  const RE_MULTIBUY = /\b\d[ \t]*(?:x|×|per)[ \t]*\d\b(?![.,]\d)/gi;
  const RE_SIZE = /\d+(?:[.,]\d+)?[ \t]*(?:kg|gr?|mg|ml|cl|dl|lt|l|pz|pezzi|conf|ct)\b\.?/gi;
  const RE_MULTIPACK = /\d+[ \t]*[x×][ \t]*(?=\d)/gi;
  const RE_CODE = /\b\d{5,}\b/g;
  const RE_ROLE = /\b(prima|invece\s+di|ante|statt|listino|prezzo\s+pieno|precedente)\b|\b(ora|adesso|oggi|solo|soli|ribassato)\b/gi;
  const RE_PROMO_CONTEXT = /%|sconto|offert|promo|sottocosto|risparm|ribass|\bprima\b|invece\s+di/i;

  const NOISE = new Set(('offerta promo promozione promozioni sconto sconti scontato sottocosto prezzo prezzi prima ora adesso oggi ' +
    'solo soli risparmi risparmio risparmia al alla kg litro litri lt etto hg euro eur iva cod codice art articolo lotto corsia ' +
    'scaffale reparto scad scadenza valido valida validi valide dal fino entro pezzo pz cad cadauno confezione conf unit unita ' +
    'invece per soci socio carta punti esclusivo vale esaurimento scorte speciale nuovo convenienza').split(' '));
  const STRIP = new Set('offerta promo promozione sottocosto sconto scontato prezzo soci prima ora solo adesso oggi'.split(' '));
  const SMALL_WORDS = new Set('di del dello della dei degli delle da dal dalla in con su per tra fra a al alla e ed o il lo la i gli le un una'.split(' '));
  const ACRONYMS = new Set('uht igp dop igt doc docg pet kg ml cl lt tv ue'.split(' '));
  const SIZE_ONLY = /^\d+(?:[.,]\d+)?[ ]?(?:kg|g|gr|ml|cl|dl|lt|l|pz)\.?$/i;

  const blank = (text, re) => text.replace(re, s => s.replace(/[^\n]/g, ' '));

  function toNumber(s) {
    const m = /^(\d{1,3})(?:[ \t]*[.,][ \t]*(\d)(?:[ \t]?(\d))?|[ \t]+(\d{2}))$/.exec(String(s).trim());
    if (!m) return null;
    return Number(m[1] + '.' + (m[4] || m[2] + (m[3] || '0')));
  }

  function eanOk(digits) {
    const n = digits.length;
    let sum = 0;
    for (let i = 0; i < n - 1; i++) sum += Number(digits[i]) * ((n - 2 - i) % 2 === 0 ? 3 : 1);
    return (10 - (sum % 10)) % 10 === Number(digits[n - 1]);
  }

  function allMatches(re, text) {
    const out = [];
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(text))) {
      out.push(m);
      if (m[0].length === 0) re.lastIndex++;
    }
    return out;
  }

  // Cerca un codice EAN-13 o EAN-8. Preferisce quelli con cifra di controllo corretta.
  function takeBarcode(text) {
    const plain = re => allMatches(re, text).map(m => ({ digits: m[2], start: m.index + m[1].length }));
    const p13 = plain(/(^|\D)(\d{13})(?!\d)/g);
    const p8 = plain(/(^|\D)(\d{8})(?!\d)/g);
    const spaced = allMatches(/\d(?:[ \t]?\d){12}(?!\d)/g, text)
      .filter(m => m.index === 0 || !/\d/.test(text[m.index - 1]))
      .map(m => ({ digits: m[0].replace(/[ \t]/g, ''), start: m.index, length: m[0].length }))
      .filter(c => c.digits.length === 13 && eanOk(c.digits));
    const found = p13.find(c => eanOk(c.digits)) || spaced[0] || p8.find(c => eanOk(c.digits)) || p13[0];
    if (!found) return { barcode: null, text };
    const length = found.length || found.digits.length;
    const cleaned = text.slice(0, found.start) + ' '.repeat(length) + text.slice(found.start + length);
    return { barcode: found.digits, text: cleaned };
  }

  function takeUnitPrice(text) {
    let unitPrice = null;
    let unit = null;
    const grab = (re, amountGroup, unitGroup) => {
      text = text.replace(re, (...a) => {
        if (unitPrice === null) {
          const v = toNumber(a[amountGroup]);
          if (v !== null && v >= 0.05 && v <= 999) {
            unitPrice = v;
            unit = /^(k|chil)/i.test(a[unitGroup]) ? 'kg' : 'l';
          }
        }
        return a[0].replace(/[^\n]/g, ' ');
      });
    };
    // Prezzi "all'etto" o "per 100 g": servono solo a non confonderli con il prezzo di vendita.
    text = blank(blank(text, RE_ETTO_POST), RE_ETTO_PRE);
    grab(RE_UNIT_POST, 1, 2);
    grab(RE_UNIT_PRE, 2, 1);
    if (unitPrice === null) grab(RE_UNIT_NEXT_LINE, 2, 1);
    return { unitPrice, unit, text };
  }

  function nearEuro(text, start, end) {
    return /(?:€|\beuro?)[ \t]*$/i.test(text.slice(Math.max(0, start - 8), start)) ||
      /^[ \t]*(?:€|eur(?:o)?\b)/i.test(text.slice(end, end + 8));
  }

  // rank 3 = decimali chiari, 2 = con simbolo € (anche intero o spezzato), 1 = solo numeri separati da spazio.
  function findCandidates(t) {
    const out = [];
    const re = /(^|[^\d.,])(\d{1,3})(?:[ \t]*([.,])[ \t]*(\d)(?:[ \t]?(\d))?|[ \t](\d{2}))(?!\d)/g;
    allMatches(re, t).forEach(m => {
      const start = m.index + m[1].length;
      const end = m.index + m[0].length;
      const euro = nearEuro(t, start, end);
      let value;
      let rank;
      if (m[3]) {
        value = Number(m[2] + '.' + m[4] + (m[5] || '0'));
        rank = m[5] ? 3 : euro ? 2 : 0;
      } else {
        value = Number(m[2] + '.' + m[6]);
        rank = euro ? 2 : 1;
      }
      if (rank) out.push({ value, start, end, rank, euro });
    });
    allMatches(/(^|[^\d.,])(\d{1,3})(?![\d])/g, t).forEach(m => {
      const start = m.index + m[1].length;
      const end = m.index + m[0].length;
      if (out.some(c => start < c.end && end > c.start)) return;
      if (/^[.,]\d/.test(t.slice(end, end + 2))) return;
      if (nearEuro(t, start, end)) out.push({ value: Number(m[2]), start, end, rank: 2, euro: true });
    });
    return out.sort((a, b) => a.start - b.start);
  }

  function pickPrice(cands, t, original) {
    const ok = cands.filter(c => c.value >= 0.05 && c.value <= 999);
    if (!ok.length) return null;
    let prevEnd = 0;
    ok.forEach(c => {
      const seg = t.slice(Math.max(prevEnd, c.start - 40), c.start);
      let role = '';
      RE_ROLE.lastIndex = 0;
      let m;
      while ((m = RE_ROLE.exec(seg))) role = m[1] ? 'old' : 'new';
      c.role = role;
      prevEnd = c.end;
    });
    const pool = ok.some(c => c.rank >= 2) ? ok.filter(c => c.rank >= 2) : ok;
    const current = pool.filter(c => c.role === 'new');
    const notOld = pool.filter(c => c.role !== 'old');
    const list = current.length ? current : notOld.length ? notOld : pool;
    if (list.length === 1) return list[0].value;
    if (current.length || RE_PROMO_CONTEXT.test(original)) return Math.min(...list.map(c => c.value));
    return (list.find(c => c.euro) || list[0]).value;
  }

  function titleCase(name) {
    const letters = name.replace(/[^A-Za-zÀ-ÿ]/g, '');
    const upper = letters.replace(/[^A-ZÀ-ß]/g, '').length;
    if (!letters || upper / letters.length < 0.6) return name;
    return name.toLowerCase().split(' ').map((w, i) => {
      const bare = w.replace(/[^a-zà-ÿ]/g, '');
      if (/^n\.?\d/.test(w)) return 'N' + w.slice(1);
      if (!bare || bare.length === 1 || /^\d/.test(w)) return w;
      if (ACRONYMS.has(bare) && bare.length <= 4 && !/^(kg|ml|cl|lt)$/.test(bare)) return w.toUpperCase();
      if (/^(kg|ml|cl|lt|g|gr|l|pz)\.?$/.test(w)) return w;
      if (i > 0 && SMALL_WORDS.has(bare)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).join(' ');
  }

  function cleanLine(line) {
    return line
      .replace(/€|\beuro?\b/gi, ' ')
      .replace(/[^A-Za-zÀ-ÿ0-9 .,'’%&+\/\-°]/g, ' ')
      .split(' ')
      .filter(w => !STRIP.has(w.toLowerCase().replace(/[^a-zà-ÿ]/g, '')))
      .join(' ')
      .replace(/\s+/g, ' ')
      .replace(/^[ .,\-\/]+|[ .,\-\/]+$/g, '');
  }

  function isNameLine(line) {
    const words = line.match(/[A-Za-zÀ-ÿ]{3,}/g) || [];
    if (!words.some(w => !NOISE.has(w.toLowerCase()))) return false;
    const letters = (line.match(/[A-Za-zÀ-ÿ]/g) || []).length;
    return letters / line.replace(/\s/g, '').length >= 0.5;
  }

  function extractName(text) {
    const block = [];
    let wordLines = 0;
    for (const raw of text.split('\n')) {
      const line = cleanLine(raw);
      if (line && isNameLine(line)) {
        if (wordLines >= 2) break;
        block.push(line);
        wordLines++;
      } else if (block.length && SIZE_ONLY.test(line)) {
        block.push(line);
        break;
      } else if (block.length) {
        break;
      }
    }
    if (!block.length) return null;
    const name = titleCase(block.join(' ').replace(/\s+/g, ' ').trim()).slice(0, 80).trim();
    return name.length >= 3 ? name : null;
  }

  function parseShelfLabel(input) {
    const result = { name: null, price: null, unitPrice: null, unit: null, barcode: null };
    const original = String(input == null ? '' : input).replace(/\r/g, '').replace(/[   ]/g, ' ');
    if (!original.trim()) return result;

    let work = original;
    const bc = takeBarcode(work);
    result.barcode = bc.barcode;
    work = bc.text;

    RE_DATES.forEach(re => { work = blank(work, re); });
    work = blank(work, RE_SHELF_NOISE);

    const up = takeUnitPrice(work);
    result.unitPrice = up.unitPrice;
    result.unit = up.unit;
    work = up.text;

    RE_DISCOUNTS.forEach(re => { work = blank(work, re); });
    work = blank(blank(work, RE_PERCENT), RE_MULTIBUY);
    work = blank(work, RE_CODE);

    const nameText = work;
    const priceText = blank(blank(work, RE_MULTIPACK), RE_SIZE);
    const cands = findCandidates(priceText);
    result.price = pickPrice(cands, priceText, original);

    let forName = nameText;
    cands.forEach(c => {
      forName = forName.slice(0, c.start) + ' '.repeat(c.end - c.start) + forName.slice(c.end);
    });
    result.name = extractName(forName);
    return result;
  }

  /* ---------- Interfaccia (solo nel browser) ---------- */

  function setupUi() {
    const scan = document.getElementById('scan');
    if (!scan || typeof productForm === 'undefined' || document.getElementById('shelf-photo')) return;

    const OFFLINE = 'Serve Internet per la prima lettura della foto. Puoi scrivere il prezzo a mano.';
    const NO_PRICE = 'Prezzo non trovato. Riprova avvicinandoti al cartellino o scrivilo a mano.';
    const DONE = 'Controlla i dati e premi Salva prezzo.';

    const style = document.createElement('style');
    style.textContent =
      '#shelf-photo{min-height:52px;box-shadow:inset 0 0 0 1.5px var(--green)}' +
      '#shelf-photo:disabled{opacity:.6;cursor:default}' +
      '#shelf-box{display:grid;gap:12px}' +
      '#shelf-status{padding:12px 16px;border-left:4px solid var(--green);background:var(--paper);color:var(--ink);overflow-wrap:anywhere}' +
      '#shelf-box[data-state=busy] #shelf-status{color:var(--muted);border-left-color:var(--line)}' +
      '#shelf-box[data-state=error] #shelf-status{border-left-color:#8c3b2d}' +
      '#shelf-bar{height:4px;border-radius:2px;background:var(--line);overflow:hidden}' +
      '#shelf-bar i{display:block;height:100%;background:var(--green);transform-origin:left;transform:scaleX(0);transition:transform .2s ease-out}' +
      '#shelf-unit{min-height:48px}' +
      '@media (prefers-reduced-motion:reduce){#shelf-bar i{transition:none}}';
    document.head.append(style);

    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'shelf-photo';
    button.className = 'secondary';
    button.textContent = 'Fotografa cartellino';

    const input = document.createElement('input');
    input.type = 'file';
    input.id = 'shelf-file';
    input.accept = 'image/*';
    input.setAttribute('capture', 'environment');
    input.hidden = true;

    const box = document.createElement('div');
    box.id = 'shelf-box';
    box.hidden = true;
    const status = document.createElement('p');
    status.id = 'shelf-status';
    status.setAttribute('role', 'status');
    const bar = document.createElement('div');
    bar.id = 'shelf-bar';
    bar.hidden = true;
    const fill = document.createElement('i');
    bar.append(fill);
    const unitButton = document.createElement('button');
    unitButton.type = 'button';
    unitButton.id = 'shelf-unit';
    unitButton.className = 'secondary';
    unitButton.hidden = true;
    box.append(status, bar, unitButton);
    scan.after(button, input, box);

    function show(text, state, progress) {
      status.textContent = text;
      box.hidden = !text && unitButton.hidden;
      box.dataset.state = state || '';
      bar.hidden = progress == null;
      fill.style.transform = 'scaleX(' + (progress || 0) + ')';
    }

    const euros = n => n.toFixed(2).replace('.', ',');

    function loadTesseract() {
      if (window.Tesseract) return Promise.resolve();
      if (navigator.onLine === false) return Promise.reject(new Error('offline'));
      return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
        script.onload = resolve;
        script.onerror = () => { script.remove(); reject(new Error('load')); };
        document.head.append(script);
      });
    }

    function setValue(field, value) {
      field.value = value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function apply(read) {
      const f = productForm;
      // Prima il codice: per un codice sconosciuto il gestore svuota il nome, che va scritto dopo.
      if (read.barcode && !f.barcode.value.trim()) {
        f.barcode.value = read.barcode;
        try { if (typeof f.barcode.onchange === 'function') f.barcode.onchange(); } catch (e) { /* prodotto non ancora noto */ }
      }
      if (read.name && !f.name.value.trim()) {
        f.name.value = read.name;
        if (typeof compareProduct === 'function') compareProduct();
      }
      unitButton.hidden = true;
      if (read.price !== null) {
        f.unit.value = 'pz';
        setValue(f.amount, read.price.toFixed(2));
        if (read.unitPrice !== null) {
          const label = read.unit === 'kg' ? 'kg' : 'litro';
          unitButton.textContent = 'Usa prezzo al ' + label + ': ' + euros(read.unitPrice) + ' €';
          unitButton.onclick = () => {
            f.unit.value = read.unit;
            setValue(f.amount, read.unitPrice.toFixed(2));
            unitButton.hidden = true;
            show('Prezzo al ' + label + ' impostato. ' + DONE, '');
          };
          unitButton.hidden = false;
        }
        show(DONE, '');
      } else if (read.unitPrice !== null) {
        f.unit.value = read.unit;
        setValue(f.amount, read.unitPrice.toFixed(2));
        show('Letto solo il prezzo al ' + (read.unit === 'kg' ? 'kg' : 'litro') + '. ' + DONE, '');
      } else {
        show(NO_PRICE, 'error');
      }
    }

    // Lettura del server (ai-scan.js). Compila il modulo dal risultato; lancia se qualcosa non va.
    function applyAi(scan) {
      const f = productForm;
      const products = typeof state !== 'undefined' && state && state.products ? state.products : [];
      const plan = window.AiScan.labelPlan(scan, products);
      let price = plan.price, unit = plan.unit, reference = plan.reference;
      if (price === null && reference) { price = reference.value; unit = reference.unit; reference = null; }
      if (price === null && !plan.barcode && !plan.name) throw new Error(NO_PRICE);
      // Prima il codice: per un codice sconosciuto il gestore svuota il nome, che va scritto dopo.
      const typed = f.name.value;
      if (plan.barcode && !f.barcode.value.trim()) {
        f.barcode.value = plan.barcode;
        try { if (typeof f.barcode.onchange === 'function') f.barcode.onchange(); } catch (e) { /* prodotto non ancora noto */ }
        if (!f.name.value.trim() && typed.trim()) f.name.value = typed;
      }
      if (plan.name && (plan.matched || !f.name.value.trim())) f.name.value = plan.name;
      if (typeof compareProduct === 'function') compareProduct();
      unitButton.hidden = true;
      if (price === null) { show(NO_PRICE, 'error'); return; }
      f.unit.value = unit;
      setValue(f.amount, price.toFixed(2));
      if (reference) {
        const label = reference.unit === 'kg' ? 'kg' : 'litro';
        unitButton.textContent = 'Usa prezzo al ' + label + ': ' + euros(reference.value) + ' €';
        unitButton.onclick = () => {
          f.unit.value = reference.unit;
          setValue(f.amount, reference.value.toFixed(2));
          unitButton.hidden = true;
          show('Prezzo al ' + label + ' impostato. ' + DONE, '');
        };
        unitButton.hidden = false;
      }
      show((plan.note ? plan.note + ' ' : '') + DONE, plan.note ? 'error' : '');
    }

    // Tenta prima la lettura del server; se fallisce restituisce il messaggio, e si passa al telefono.
    async function readWithAi(file) {
      if (typeof window.aiScan !== 'function' || !window.AiScan) return '';
      const start = Date.now();
      const tick = () => { const p = window.AiScan.progressAt(Date.now() - start); show('Lettura del cartellino…', 'busy', p.fraction); };
      tick();
      const timer = setInterval(tick, 500);
      try {
        applyAi(await window.aiScan('label', file));
        return null;
      } catch (e) {
        return (e && e.message) || 'Lettura automatica non riuscita.';
      } finally { clearInterval(timer); }
    }

    async function readPhoto(file) {
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      unitButton.hidden = true;
      const failed = await readWithAi(file);
      if (failed === null) {
        button.disabled = false;
        button.removeAttribute('aria-busy');
        input.value = '';
        return;
      }
      show(failed ? failed + ' Provo a leggerla sul telefono (meno preciso)…' : 'Preparazione della lettura…', 'busy', 0);
      let worker = null;
      let text = null;
      try {
        await loadTesseract();
        worker = await Tesseract.createWorker('ita', 1, {
          logger: m => {
            if (m.status === 'recognizing text') {
              const pct = Math.round(m.progress * 100);
              show('Lettura del cartellino · ' + pct + '%', 'busy', m.progress);
            }
          }
        });
        const result = await worker.recognize(file);
        text = result.data.text;
      } catch (e) {
        show(window.Tesseract && navigator.onLine !== false ? 'Foto non leggibile. Riprova con più luce, più vicino al cartellino, o scrivi il prezzo a mano.' : OFFLINE, 'error');
      } finally {
        if (worker) { try { await worker.terminate(); } catch (e) { /* già chiuso */ } }
        button.disabled = false;
        button.removeAttribute('aria-busy');
        input.value = '';
      }
      if (text !== null) apply(parseShelfLabel(text));
    }

    button.onclick = () => input.click();
    input.onchange = () => { if (input.files && input.files[0]) readPhoto(input.files[0]); };
    // Dopo "Salva prezzo" il modulo si svuota: via anche il riquadro del cartellino.
    if (scan.form) scan.form.addEventListener('reset', () => { if (!button.disabled) { unitButton.hidden = true; show('', ''); } });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setupUi);
    else setupUi();
  }

  if (typeof module === 'object' && module.exports) module.exports = { parseShelfLabel };
})();
