// Supermercati del gruppo: elenco nella pagina Gruppo, scelta rapida dove si registrano i prezzi,
// posizione e supermercati vicini (OpenStreetMap). Le funzioni pure sono in H e si provano con Node.
// Un supermercato si mostra sempre come nome (es. "Coop") e, sotto, il suo indirizzo. L'id è opaco.
(function () {
  const BRANDS = ['Coop', 'Conad', 'Esselunga', 'Lidl', 'Eurospin', 'Aldi', 'Carrefour', 'Pam', 'Despar', 'Penny', 'MD', 'Iper', 'Tigros', 'Famila', 'Bennet'];
  const EARTH = 6371000, CACHE_MS = 10 * 60 * 1000;

  // ---------- funzioni pure ----------
  const num = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v))) ? null : Number(v);
  const isNum = v => typeof v === 'number' && Number.isFinite(v);
  const cmp = (a, b) => String(a).localeCompare(String(b), 'it', {sensitivity: 'base'});
  const byName = (a, b) => cmp(a.name, b.name) || cmp(a.address, b.address);

  function distance(a, b) {
    if (!a || !b || !isNum(a.lat) || !isNum(a.lng) || !isNum(b.lat) || !isNum(b.lng)) return null;
    const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(x)));
  }

  function formatDistance(m) {
    if (!isNum(m)) return '';
    if (m < 1000) return 'a ' + Math.max(10, Math.round(m / 10) * 10) + ' m';
    if (m < 10000) return 'a ' + (m / 1000).toFixed(1).replace('.', ',') + ' km';
    return 'a ' + Math.round(m / 1000) + ' km';
  }

  // Elenco [{id, name, address, lat, lng}] ordinato per nome e indirizzo. Unisce state.shops
  // ([id, nome, indirizzo, lat, lng]) e gli id che compaiono solo nei prezzi (id = nome, senza indirizzo).
  function shopList(s) {
    const map = new Map();
    for (const r of (s && s.shops) || []) {
      if (r && r[0] !== undefined && r[0] !== null && r[0] !== '') map.set(String(r[0]), {id: String(r[0]), name: String(r[1] || r[0]), address: r[2] || '', lat: num(r[3]), lng: num(r[4])});
    }
    for (const p of (s && s.prices) || []) {
      if (p && p[1] && !map.has(String(p[1]))) map.set(String(p[1]), {id: String(p[1]), name: String(p[1]), address: '', lat: null, lng: null});
    }
    return [...map.values()].sort(byName);
  }

  const shopDistance = (shop, pos) => distance(pos, shop);

  // Più vicini per primi; senza posizione in fondo, in ordine alfabetico.
  function sortByDistance(shops, pos) {
    return shops.map(s => ({s, d: shopDistance(s, pos)})).sort((a, b) =>
      (a.d === null) - (b.d === null) || (a.d === null ? byName(a.s, b.s) : a.d - b.d || byName(a.s, b.s))).map(x => x.s);
  }

  function nearest(shops, pos) {
    const first = sortByDistance(shops, pos)[0];
    return first && shopDistance(first, pos) !== null ? first : null;
  }

  const norm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const hasWords = (hay, needle) => needle !== '' && (' ' + hay + ' ').includes(' ' + needle + ' ');
  const startsWords = (hay, prefix) => prefix !== '' && (hay === prefix || hay.startsWith(prefix + ' '));
  const streetOf = address => norm(String(address || '').split(',')[0]).replace(/( \d+\w*)+$/, '');

  // Quali supermercati del gruppo corrispondono al nome letto sullo scontrino (si confronta con i NOMI).
  function matchChain(receiptName, shops) {
    const r = norm(receiptName);
    if (!r) return [];
    const list = shops.map(s => ({s, n: norm(s.name)})).filter(x => x.n);
    const padded = ' ' + r + ' ';
    const brand = BRANDS.map(norm).filter(c => hasWords(r, c)).sort((a, b) => padded.indexOf(' ' + a + ' ') - padded.indexOf(' ' + b + ' '))[0];
    let found = list.filter(x => x.n === r);
    if (!found.length && brand) {
      found = list.filter(x => startsWords(x.n, brand));
      if (!found.length) found = list.filter(x => hasWords(x.n, brand));
    }
    if (!found.length && !brand) found = list.filter(x => startsWords(x.n, r) || hasWords(r, x.n));
    const contained = found.filter(x => hasWords(r, x.n));
    if (contained.length) found = contained;
    const onStreet = found.filter(x => hasWords(r, streetOf(x.s.address)));
    return (onStreet.length ? onStreet : found).map(x => x.s);
  }

  // Tra più sedi: la più vicina se la posizione è nota, altrimenti l'ultima usata (id), altrimenti la prima.
  function pickReceiptShop(matches, opts) {
    const {pos = null, last = ''} = opts || {};
    if (!matches.length) return null;
    if (matches.length === 1) return matches[0];
    const near = pos && nearest(matches, pos);
    if (near) return near;
    return matches.find(m => m.id === last) || matches[0];
  }

  const overpassQuery = (lat, lng) =>
    '[out:json][timeout:10];nwr(around:800,' + Number(lat).toFixed(6) + ',' + Number(lng).toFixed(6) + ')[shop~"^(supermarket|convenience|discount)$"];out center 20;';

  // Solo marchio o nome, per esempio "Coop": la via va nell'indirizzo.
  function suggestName(tags) {
    return String((tags && (tags.brand || tags.name)) || '').trim().slice(0, 200);
  }

  function formatAddress(street, number, city) {
    return [[street, number].filter(Boolean).join(' '), city].filter(Boolean).join(', ');
  }

  function overpassToSuggestions(json, pos, limit = 10) {
    const out = [];
    for (const e of (json && json.elements) || []) {
      const t = e.tags || {}, name = suggestName(t);
      const lat = isNum(e.lat) ? e.lat : e.center && e.center.lat, lng = isNum(e.lon) ? e.lon : e.center && e.center.lon;
      if (!name || !isNum(lat) || !isNum(lng)) continue;
      const street = t['addr:street'] || '';
      const item = {
        name, street, lat, lng,
        address: formatAddress(street, t['addr:housenumber'], t['addr:city']),
        distance: distance(pos, {lat, lng})
      };
      if (!out.some(o => norm(o.name) === norm(name) && distance(o, item) < 40)) out.push(item);
    }
    out.sort((a, b) => (a.distance === null) - (b.distance === null) || a.distance - b.distance);
    return out.slice(0, limit);
  }

  function nominatimAddress(json) {
    const a = json && json.address;
    if (!a) return '';
    return formatAddress(a.road || a.pedestrian || a.footway, a.house_number, a.city || a.town || a.village || a.municipality || a.hamlet);
  }

  function geoMessage(code) {
    if (code === 1) return 'Posizione negata. Consentila per questo sito nelle impostazioni, oppure scrivi l’indirizzo.';
    if (code === 2) return 'Posizione non disponibile. Scrivi l’indirizzo.';
    if (code === 3) return 'La posizione ci mette troppo. Riprova.';
    return 'Questo dispositivo non può dare la posizione.';
  }

  // Testo di un'opzione del menu: "Coop — Via Roma 12".
  const optionLabel = s => s.address ? s.name + ' — ' + s.address : s.name;

  const H = {BRANDS, distance, formatDistance, shopList, sortByDistance, nearest, matchChain, pickReceiptShop, overpassQuery, suggestName, formatAddress, overpassToSuggestions, nominatimAddress, geoMessage, optionLabel};
  if (typeof module === 'object' && module.exports) module.exports = H;
  if (typeof document === 'undefined') return;

  // ---------- pagina ----------
  const S = () => typeof state === 'undefined' ? null : state;
  const LAST = 'easycartLastShop';
  const lastShop = () => { try { return localStorage.getItem(LAST) || ''; } catch { return ''; } };
  const setLast = v => { try { localStorage.setItem(LAST, v); } catch {} };

  function h(tag, props = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) k[0] === '@' ? e.setAttribute(k.slice(1), v) : e[k] = v;
    e.append(...kids);
    return e;
  }

  const style = h('style', {id: 'shop-style', textContent: `
.shop-pick{display:grid;gap:4px}
.shop-pickrow{display:flex;gap:8px}.shop-pickrow select{flex:1}
.shop-btn{background:transparent;color:var(--green);border:1px solid var(--green)}
.shop-pickrow .shop-btn{flex:none;padding-inline:16px}
.shop-btn:disabled,.shop-add:disabled{opacity:.6;cursor:default}
.shop-chosen{overflow-wrap:anywhere}.shop-chosen:empty{display:none}
.shop-chosen small,.shop-label small{font-size:14px}
.shop-hint{font-size:14px}.shop-hint:empty{display:none}
#shop-group{max-width:640px}
.shop-card{background:white;border:1px solid var(--line);border-radius:16px;padding:4px 20px}
.shop-item{display:flex;align-items:center;gap:12px;padding:16px 0;border-bottom:1px dashed #b5c2b8}
.shop-item:last-child{border:0}
.shop-info{flex:1;min-width:0;overflow-wrap:anywhere}
.shop-name{font-weight:500}
.shop-info small{font-size:14px}
.shop-empty{padding:16px 0}
#shop-group .shop-add{display:block;width:100%;margin-top:16px}
#shop-form{margin-top:16px;max-width:none}
#shop-form .shop-title{font-size:18px;font-weight:500}
.shop-status{font-size:14px}.shop-status:empty{display:none}
.shop-sugs{display:grid;gap:8px}.shop-sugs:empty{display:none}
.shop-sug{display:grid;text-align:left;background:white;color:var(--ink);border:1px solid var(--line);padding:8px 16px;min-height:56px;overflow-wrap:anywhere}
.shop-sug:hover{background:#eef3ee;filter:none}
.shop-sug small{font-size:14px}
.shop-note{font-size:14px}
.shop-error{color:#8a2a1f}.shop-error:empty{display:none}
.shop-actions{display:flex;gap:8px;flex-wrap:wrap}.shop-actions button{flex:1 1 30%}
.shop-danger{background:transparent;color:#8a2a1f;border:1px solid #c9a39d}
`});
  document.head.append(style);
  const brandList = h('datalist', {id: 'shop-brands'});
  brandList.append(...BRANDS.map(b => new Option(b, b)));
  document.body.append(brandList);

  // ----- negozio per id: nome + indirizzo, per mostrarlo ovunque -----
  let memo = {s: null, map: null};
  function shopsById() {
    const s = S();
    if (!memo.map || memo.s !== s) memo = {s, map: new Map(shopList(s).map(x => [x.id, x]))};
    return memo.map;
  }
  function shopInfo(id) {
    const x = shopsById().get(String(id));
    return x ? {name: x.name, address: x.address} : {name: String(id), address: ''};
  }
  // Blocco con il nome in grassetto e l'indirizzo in grigio sotto (div, non span: gli stili dei confronti colorano gli span).
  function shopLabel(id) {
    const i = shopInfo(id), box = h('div', {className: 'shop-label'}, h('strong', {textContent: i.name}));
    if (i.address) box.append(h('small', {textContent: i.address}));
    return box;
  }

  // ----- posizione (solo su richiesta, ricordata 10 minuti) -----
  let position = null;
  const currentPosition = () => position && Date.now() - position.at < CACHE_MS ? position : null;
  function locate(fresh) {
    const cached = !fresh && currentPosition();
    if (cached) return Promise.resolve(cached);
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) return reject(Error(geoMessage(0)));
      navigator.geolocation.getCurrentPosition(p => {
        position = {lat: p.coords.latitude, lng: p.coords.longitude, at: Date.now()};
        resolve(position);
      }, e => reject(Error(geoMessage(e.code))), {enableHighAccuracy: false, timeout: 10000, maximumAge: fresh ? 0 : CACHE_MS});
    });
  }
  async function permitted() {
    try { return (await navigator.permissions.query({name: 'geolocation'})).state === 'granted'; } catch { return false; }
  }
  async function getJSON(url, options) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 12000);
    try {
      const r = await fetch(url, {...options, signal: c.signal});
      if (!r.ok) throw Error('Richiesta non riuscita');
      return await r.json();
    } finally { clearTimeout(t); }
  }
  const sortedShops = () => { const list = shopList(S()), pos = currentPosition(); return pos ? sortByDistance(list, pos) : list; };

  // ----- scelta del supermercato (select + riga con nome e indirizzo) -----
  const pickers = {};
  const current = pk => {
    const o = pk.select.selectedOptions[0], isNew = !!o && o.dataset.new === '1';
    return {isNew, value: isNew ? pk.input.value.trim() : pk.select.value};
  };
  function sync(pk) {
    const {isNew, value} = current(pk);
    pk.input.hidden = !isNew; pk.input.required = isNew; pk.input.disabled = !isNew;
    pk.newOpt.value = isNew ? value : '';
    const shop = !isNew && value ? pk.shops.find(s => s.id === value) : null;
    pk.chosen.replaceChildren();
    if (shop) {
      pk.chosen.append(h('strong', {textContent: shop.name}));
      if (shop.address) pk.chosen.append(h('small', {textContent: shop.address}));
      const d = formatDistance(shopDistance(shop, currentPosition()));
      if (d) pk.chosen.append(h('small', {textContent: d}));
    }
  }
  function setValue(pk, id) {
    const o = id && [...pk.select.options].find(x => x.value === id && x.dataset.new !== '1');
    if (o) pk.select.value = id; else pk.select.selectedIndex = 0;
    sync(pk);
  }
  function setNew(pk, text) {
    pk.select.selectedIndex = pk.select.options.length - 1;
    pk.input.value = text; sync(pk);
  }
  function renderPicker(pk) {
    const before = current(pk), list = sortedShops();
    const nw = new Option('Nuovo supermercato…', ''); nw.dataset.new = '1';
    pk.shops = list;
    pk.select.replaceChildren(new Option('Scegli il supermercato', ''), ...list.map(s => new Option(optionLabel(s), s.id)), nw);
    pk.newOpt = nw;
    if (before.isNew && (pk.touched || before.value)) setNew(pk, pk.input.value);
    else if (before.value && list.some(s => s.id === before.value)) setValue(pk, before.value);
    else setValue(pk, list.some(s => s.id === lastShop()) ? lastShop() : '');
    if (!list.length && !before.isNew && !before.value) setNew(pk, pk.input.value);
  }
  function mountPicker(host, key) {
    const id = 'shop-select-' + key;
    const select = h('select', {id, name: 'shop', required: true});
    const input = h('input', {maxLength: 200, placeholder: 'Nome del supermercato, per esempio Coop', autocomplete: 'off', hidden: true, '@list': 'shop-brands', '@aria-label': 'Nome del nuovo supermercato'});
    const near = h('button', {type: 'button', className: 'shop-btn', textContent: 'Più vicino'});
    const chosen = h('div', {className: 'shop-chosen', '@aria-live': 'polite'});
    const hint = h('p', {className: 'shop-hint', '@role': 'status'});
    host.classList.add('shop-pick');
    host.replaceChildren(h('label', {htmlFor: id, textContent: 'Supermercato'}), h('div', {className: 'shop-pickrow'}, select, near), chosen, input, hint);
    const pk = pickers[key] = {key, host, select, input, near, chosen, hint, shops: [], newOpt: null, touched: false};
    renderPicker(pk);
    select.onchange = () => { pk.touched = true; hint.textContent = ''; sync(pk); if (current(pk).isNew) input.focus(); };
    input.oninput = () => sync(pk);
    near.onclick = () => pickNearest(pk, false);
    const form = host.closest('form');
    if (form) {
      form.addEventListener('submit', () => { const v = current(pk).value; if (v) setLast(v); });
      form.addEventListener('reset', () => setTimeout(() => { pk.touched = false; sync(pk); if (!current(pk).isNew && !select.value) setValue(pk, lastShop()); }, 0));
    }
  }
  async function pickNearest(pk, silent) {
    if (!silent) { pk.near.disabled = true; pk.near.textContent = 'Cerco…'; pk.hint.textContent = ''; }
    try {
      const pos = await locate(false);
      refreshAll();
      const n = nearest(shopList(S()), pos);
      if (!n) { if (!silent) pk.hint.textContent = 'Nessun supermercato ha la posizione. Aggiungila dalla pagina Gruppo.'; return; }
      setValue(pk, n.id);
      pk.hint.textContent = 'Scelto il più vicino a te.';
    } catch (e) {
      if (!silent) pk.hint.textContent = e.message;
    } finally { pk.near.disabled = false; pk.near.textContent = 'Più vicino'; }
  }

  // Valore da inviare ('record' o 'receipt'): l'id del negozio scelto, oppure il testo del nuovo supermercato.
  function shopValue(key) { const pk = pickers[key || 'record']; return pk ? current(pk).value : ''; }

  // Scontrino: sceglie la sede della catena letta (per id), oppure propone un nuovo supermercato.
  function chooseReceiptShop(name) {
    const pk = pickers.receipt;
    if (!pk) return;
    pk.touched = false; pk.hint.textContent = '';
    const list = shopList(S());
    name = String(name || '').trim();
    if (!name) { setValue(pk, lastShop()); return; }
    const matches = matchChain(name, list);
    const pick = pickReceiptShop(matches, {pos: currentPosition(), last: lastShop()});
    if (pick) { setValue(pk, pick.id); if (matches.length > 1) pk.hint.textContent = 'Più sedi trovate: controlla quella giusta.'; }
    else { setNew(pk, name); pk.hint.textContent = 'Non è nella lista del gruppo: verrà aggiunto.'; }
  }

  // ----- pagina Gruppo -----
  const group = {};
  function renderList() {
    if (!group.card) return;
    const list = shopList(S()), pos = currentPosition();
    group.card.replaceChildren();
    if (!list.length) {
      group.card.append(h('p', {className: 'shop-empty', textContent: 'Nessun supermercato. Aggiungi quello dove fai la spesa più spesso.'}));
      return;
    }
    for (const s of list) {
      const info = h('div', {className: 'shop-info'}, h('strong', {className: 'shop-name', textContent: s.name}));
      if (s.address) info.append(h('small', {textContent: s.address}));
      const d = formatDistance(shopDistance(s, pos));
      if (d) info.append(h('small', {textContent: d}));
      const edit = h('button', {type: 'button', className: 'secondary', textContent: 'Modifica', '@aria-label': 'Modifica ' + optionLabel(s)});
      edit.onclick = () => openForm(s);
      group.card.append(h('div', {className: 'shop-item'}, info, edit));
    }
  }

  const fs = {id: null, name: '', lat: null, lng: null, token: 0, deleting: 0};
  function setStatus(text) { group.status.textContent = text; }
  function setError(text) { group.error.textContent = text; }
  function closeForm() {
    fs.token++; group.form.hidden = true; group.add.hidden = false;
  }
  function openForm(shop) {
    fs.token++;
    Object.assign(fs, {id: shop ? shop.id : null, name: shop ? shop.name : '', lat: shop ? shop.lat : null, lng: shop ? shop.lng : null});
    group.title.textContent = shop ? 'Modifica supermercato' : 'Nuovo supermercato';
    group.name.value = shop ? shop.name : ''; group.address.value = shop ? shop.address : '';
    group.sugs.replaceChildren(); setError('');
    setStatus(fs.lat !== null ? 'Posizione registrata.' : '');
    group.remove.hidden = !shop; resetRemove();
    group.form.hidden = false; group.add.hidden = true;
    group.form.scrollIntoView({block: 'nearest'});
    if (!shop) group.name.focus();
  }
  function resetRemove() { clearTimeout(fs.deleting); group.remove.textContent = 'Elimina'; group.remove.dataset.sure = ''; }

  async function reverseAddress(lat, lng, token) {
    try {
      const j = await getJSON('https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=' + lat + '&lon=' + lng + '&accept-language=it');
      const a = nominatimAddress(j);
      if (token === fs.token && a && !group.address.value.trim()) group.address.value = a;
    } catch {}
  }

  async function findHere() {
    const t = ++fs.token;
    group.here.disabled = true; setError(''); group.sugs.replaceChildren(); setStatus('Cerco la tua posizione…');
    try {
      let pos;
      try { pos = await locate(true); } catch (e) { if (t === fs.token) setStatus(e.message); return; }
      if (t !== fs.token) return;
      fs.lat = pos.lat; fs.lng = pos.lng;
      refreshAll();
      setStatus('Cerco i supermercati vicini…');
      let found = [], failed = false;
      try {
        found = overpassToSuggestions(await getJSON('https://overpass-api.de/api/interpreter', {
          method: 'POST', headers: {'Content-Type': 'application/x-www-form-urlencoded'},
          body: 'data=' + encodeURIComponent(overpassQuery(pos.lat, pos.lng))
        }), pos);
      } catch { failed = true; }
      if (t !== fs.token) return;
      if (found.length) {
        setStatus('Tocca il supermercato dove sei.');
        group.sugs.replaceChildren(...found.map(sug => {
          const b = h('button', {type: 'button', className: 'shop-sug'}, h('strong', {className: 'shop-name', textContent: sug.name}));
          if (sug.address || sug.street) b.append(h('small', {textContent: sug.address || sug.street}));
          if (sug.distance !== null) b.append(h('small', {textContent: formatDistance(sug.distance)}));
          b.onclick = () => {
            group.name.value = sug.name; group.address.value = sug.address;
            fs.lat = sug.lat; fs.lng = sug.lng; group.sugs.replaceChildren();
            setStatus('Dati di OpenStreetMap: controlla nome e indirizzo.');
            if (!sug.address) reverseAddress(sug.lat, sug.lng, fs.token);
          };
          return b;
        }));
      } else {
        setStatus((failed ? 'Ricerca non riuscita.' : 'Nessun supermercato trovato qui vicino.') + ' Posizione presa: scrivi nome e indirizzo.');
        await reverseAddress(pos.lat, pos.lng, t);
      }
    } finally { group.here.disabled = false; }
  }

  async function finish(request, done) {
    setError(''); group.save.disabled = group.remove.disabled = true;
    try {
      const r = await request();
      draw(r && r.shops ? r : await api('state'));
      closeForm(); notice(done);
    } catch (e) { setError(e.message); }
    finally { group.save.disabled = group.remove.disabled = false; }
  }

  function mountGroup(host) {
    group.card = h('div', {className: 'shop-card'});
    group.add = h('button', {type: 'button', className: 'shop-add', textContent: 'Aggiungi supermercato'});
    group.title = h('strong', {className: 'shop-title'});
    group.name = h('input', {name: 'name', maxLength: 200, required: true, autocomplete: 'off', '@list': 'shop-brands'});
    group.address = h('input', {name: 'address', maxLength: 200, autocomplete: 'off'});
    group.here = h('button', {type: 'button', className: 'shop-btn', textContent: 'Usa la mia posizione'});
    group.status = h('p', {className: 'shop-status', '@role': 'status'});
    group.sugs = h('div', {className: 'shop-sugs'});
    group.error = h('p', {className: 'shop-error', '@role': 'alert'});
    group.save = h('button', {textContent: 'Salva'});
    group.cancel = h('button', {type: 'button', className: 'shop-btn', textContent: 'Annulla'});
    group.remove = h('button', {type: 'button', className: 'shop-danger', textContent: 'Elimina', hidden: true});
    group.form = h('form', {id: 'shop-form', hidden: true},
      group.title,
      h('label', {}, 'Nome', group.name, h('small', {textContent: 'Anche più sedi con lo stesso nome: le distingue l’indirizzo.'})),
      h('label', {}, 'Indirizzo o zona', group.address),
      group.here, group.status, group.sugs,
      h('small', {className: 'shop-note', textContent: 'La posizione serve solo a trovare i supermercati vicini (OpenStreetMap).'}),
      group.error,
      h('div', {className: 'shop-actions'}, group.save, group.cancel, group.remove));
    host.replaceChildren(group.card, group.add, group.form);
    group.add.onclick = () => openForm(null);
    group.cancel.onclick = closeForm;
    group.here.onclick = findHere;
    group.form.onsubmit = e => {
      e.preventDefault();
      const name = group.name.value.trim(), address = group.address.value.trim();
      if (!name) return setError('Scrivi il nome del supermercato.');
      const body = {name, address, lat: fs.lat, lng: fs.lng};
      if (fs.id !== null) body.id = fs.id;
      finish(() => api('shop', body), 'Supermercato salvato: ' + name + '.');
    };
    group.remove.onclick = () => {
      if (!group.remove.dataset.sure) {
        group.remove.dataset.sure = '1'; group.remove.textContent = 'Tocca ancora per eliminare';
        fs.deleting = setTimeout(resetRemove, 4000); return;
      }
      resetRemove();
      finish(() => api('shop-remove', {id: fs.id}), 'Supermercato eliminato: ' + fs.name + '.');
    };
    renderList();
  }

  function refreshAll() {
    for (const pk of Object.values(pickers)) renderPicker(pk);
    renderList();
  }
  window.drawShops = refreshAll;
  window.shopValue = shopValue;
  window.chooseReceiptShop = chooseReceiptShop;
  window.shopInfo = shopInfo;
  window.shopLabel = shopLabel;

  for (const host of document.querySelectorAll('[data-shop-pick]')) mountPicker(host, host.dataset.shopPick);
  const groupHost = document.getElementById('shop-group');
  if (groupHost) mountGroup(groupHost);

  const nav = document.querySelector('nav');
  if (nav) nav.addEventListener('click', async e => {
    const page = e.target.dataset && e.target.dataset.page;
    if (page !== 'price' && page !== 'group') return;
    if (!(await permitted())) return;
    if (page === 'group') { try { await locate(false); refreshAll(); } catch {} return; }
    const pk = pickers.record;
    if (pk && !pk.touched && !current(pk).isNew) pickNearest(pk, true);
  });
})();
