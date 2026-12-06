// Ricerca online del nome per un codice a barre nuovo (Open Food Facts).
// Le funzioni pure sono esportate per i test in Node; il resto gira solo nel browser.

const OFF_FIELDS = 'product_name,product_name_it,generic_name_it,brands,quantity,categories_tags';
const OFF_TIMEOUT_MS = 6000;
const OFF_NOT_FOUND_DAYS = 7;

const CATEGORY_RULES = [
  ['Surgelati', /frozen|ice-cream|sorbet|gelat/],
  ['Casa e igiene', /cleaning|household|hygiene|detergent|laundry|dishwash|soap|shampoo|toothpaste|toilet-paper|paper-towel|deodorant|cosmetic|personal-care|body-care|diaper/],
  ['Bevande', /beverage|drink|water|juice|soda|cola|wine|beer|spirit|liquor|coffee|tea$|teas|infusion|plant-based-milk|oat-milk|soy-milk|almond-milk/],
  ['Latticini', /(^|-)eggs?($|-)/],
  ['Carne e pesce', /meat|beef|pork|poultry|chicken|turkey|sausage|ham$|hams|salami|charcuterie|cold-cuts|fish|seafood|tuna|salmon|shrimp|crustacean|mollus/],
  ['Latticini', /dairy|dairies|milk|cheese|yogurt|yoghurt|butter|cream|(^|-)eggs?($|-)/],
  ['Dispensa', /jam|spread|pasta|rice|cereal|flour|bread|biscuit|cookie|cake|snack|chocolate|confection|sugar|sweet|sauce|condiment|oil|vinegar|spice|salt|legume|canned|preserved|pulse|soup|honey|nut|pizza|dessert|breakfast/],
  ['Ortofrutta', /fruit|vegetable|salad|potato|tomato|fresh-plant/],
];

function categoryFromTags(tags) {
  if (!Array.isArray(tags)) return '';
  // I tag di Open Food Facts vanno dal generale allo specifico: si parte dall'ultimo.
  for (let i = tags.length - 1; i >= 0; i--) {
    const tag = String(tags[i]).replace(/^[a-z]{2}:/, '').toLowerCase();
    for (const [category, pattern] of CATEGORY_RULES) {
      if (pattern.test(tag)) return category;
    }
  }
  return '';
}

function productFromOff(json) {
  if (!json || json.status !== 1 || !json.product) return null;
  const p = json.product;
  const clean = value => (typeof value === 'string' ? value.replace(/_/g, '').replace(/\s+/g, ' ').trim() : '');
  let name = clean(p.product_name_it) || clean(p.product_name) || clean(p.generic_name_it);
  if (!name) return null;
  const brand = clean(String(p.brands || '').split(',')[0]);
  if (brand && !name.toLowerCase().includes(brand.toLowerCase())) name = brand + ' ' + name;
  const quantity = clean(p.quantity);
  const squash = text => text.toLowerCase().replace(/\s+/g, '');
  if (quantity && !squash(name).includes(squash(quantity))) name += ' ' + quantity;
  return { name: name.slice(0, 200).trim(), category: categoryFromTags(p.categories_tags) };
}

if (typeof module === 'object' && module.exports) module.exports = { productFromOff, categoryFromTags };

if (typeof document !== 'undefined' && typeof productForm !== 'undefined' && productForm.barcode) (() => {
  const field = productForm.barcode;
  const cacheKey = code => 'easycartOff:' + code;
  let current = '';
  let controller = null;

  const style = document.createElement('style');
  style.textContent = '#barcode-status{margin:-8px 0 0;font-size:14px;line-height:1.4;color:var(--muted)}#barcode-status:empty{display:none}#barcode-status[data-state=found]{color:var(--ink);border-left:3px solid var(--green);padding-left:12px}';
  document.head.appendChild(style);

  const status = document.createElement('p');
  status.id = 'barcode-status';
  status.setAttribute('role', 'status');
  const label = field.closest('label') || field;
  label.insertAdjacentElement('afterend', status);

  function show(text, state) {
    status.textContent = text;
    if (state) status.dataset.state = state; else delete status.dataset.state;
  }

  function reset() {
    current = '';
    if (controller) controller.abort();
    controller = null;
    show('');
  }

  function readCache(code) {
    try {
      const entry = JSON.parse(localStorage.getItem(cacheKey(code)));
      if (!entry) return null;
      if (!entry.found && Date.now() - entry.at > OFF_NOT_FOUND_DAYS * 864e5) return null;
      return entry;
    } catch (e) { return null; }
  }

  function writeCache(code, product) {
    try {
      localStorage.setItem(cacheKey(code), JSON.stringify(product ? { found: true, at: Date.now(), ...product } : { found: false, at: Date.now() }));
    } catch (e) {}
  }

  function apply(product) {
    if (!productForm.name.value.trim()) productForm.name.value = product.name;
    if (!productForm.category.value.trim() && product.category) productForm.category.value = product.category;
    suggest();
    if (typeof compareProduct === 'function') compareProduct();
    show('Nome trovato su Open Food Facts. Controllalo prima di salvare.', 'found');
  }

  async function lookup() {
    const code = field.value.trim();
    if (!code) return reset();
    if (!/^(\d{8}|\d{12}|\d{13})$/.test(code)) return reset();
    if (typeof state !== 'undefined' && state && (state.products || []).some(p => p[2] === code)) return reset();
    if (controller) controller.abort();
    controller = null;
    current = code;
    if (typeof notice === 'function') notice('');

    const cached = readCache(code);
    if (cached) {
      if (cached.found) apply(cached); else show('Codice nuovo: scrivi il nome del prodotto.');
      return;
    }
    if (navigator.onLine === false) return show('Senza rete non posso cercare il nome. Scrivilo a mano.');

    show('Cerco il prodotto…');
    const mine = controller = new AbortController();
    const timer = setTimeout(() => mine.abort(), OFF_TIMEOUT_MS);
    try {
      const res = await fetch('https://world.openfoodfacts.org/api/v2/product/' + code + '.json?fields=' + OFF_FIELDS, { signal: mine.signal });
      if (!res.ok && res.status !== 404) throw new Error('http ' + res.status);
      const json = await res.json().catch(() => null);
      if (controller !== mine || current !== code || field.value.trim() !== code) return;
      const product = productFromOff(json);
      writeCache(code, product);
      if (product) apply(product); else show('Codice nuovo: scrivi il nome del prodotto.');
    } catch (e) {
      if (controller !== mine || current !== code || field.value.trim() !== code) return;
      show('Senza rete non posso cercare il nome. Scrivilo a mano.');
    } finally {
      clearTimeout(timer);
    }
  }

  const original = field.onchange;
  field.onchange = e => {
    if (original) original.call(field, e);
    lookup();
  };
  field.addEventListener('input', () => { if (!field.value.trim() || field.value.trim() !== current) reset(); });
  if (field.form) field.form.addEventListener('reset', reset);
})();
