// Confronto dei prezzi tra i punti vendita: ultimo prezzo di ogni prodotto in ogni luogo, verdetto
// "qui è il migliore / altrove costa meno" e prodotti registrati in un luogo. Solo funzioni pure,
// provate con Node (tests/prices.test.mjs). Nel browser stanno in window.Prices.
// state.prices: righe [nome, luogo, centesimi, data in secondi] in ordine di data (la data può mancare nei dati vecchi).
(function () {
  'use strict';

  const euros = cents => (Math.round(cents) / 100).toFixed(2).replace('.', ',') + ' €';

  // Map nome -> Map luogo -> {cents, stamp}: vince l'ultima riga (le righe arrivano in ordine di data).
  function latestPrices(s) {
    const out = new Map();
    for (const p of (s && s.prices) || []) {
      if (!p || !p[0] || !p[1] || !(p[2] > 0)) continue;
      if (!out.has(p[0])) out.set(p[0], new Map());
      out.get(p[0]).set(String(p[1]), {cents: p[2], stamp: typeof p[3] === 'number' ? p[3] : null});
    }
    return out;
  }

  // Verdetto per un prodotto in un luogo. cents (facoltativo) è il prezzo che si sta scrivendo adesso.
  // state: 'best' qui costa meno di tutti, 'tie' come il più basso, 'worse' altrove costa meno,
  // 'only' solo qui, 'missing' qui manca ma altrove c'è, 'new' nessun prezzo.
  function compare(s, name, shopId, cents, latest) {
    const byShop = (latest || latestPrices(s)).get(name) || new Map();
    const saved = byShop.get(String(shopId)) || null;
    const here = cents > 0 ? {cents, stamp: saved ? saved.stamp : null, typed: !saved || saved.cents !== cents} : saved;
    const others = [...byShop].filter(([id]) => id !== String(shopId)).map(([shop, p]) => ({shop, cents: p.cents, stamp: p.stamp}))
      .sort((a, b) => a.cents - b.cents || String(a.shop).localeCompare(String(b.shop)));
    const best = others[0] || null;
    let state;
    if (!here) state = best ? 'missing' : 'new';
    else if (!best) state = 'only';
    else if (here.cents < best.cents) state = 'best';
    else if (here.cents === best.cents) state = 'tie';
    else state = 'worse';
    return {state, here, saved, others, best, diff: here && best ? here.cents - best.cents : null};
  }

  // Frase del verdetto. nameOf(id) dà il nome del luogo.
  function verdictText(v, nameOf) {
    const n = id => (nameOf ? nameOf(id) : id) || id;
    switch (v && v.state) {
      case 'best': return 'Prezzo migliore: ' + euros(-v.diff) + ' in meno che da ' + n(v.best.shop);
      case 'tie': return 'Stesso prezzo più basso, come da ' + n(v.best.shop);
      case 'worse': return 'Da ' + n(v.best.shop) + ' costa ' + euros(v.diff) + ' in meno (' + euros(v.best.cents) + ')';
      case 'only': return 'Nessun altro luogo ha questo prezzo: non c’è ancora un confronto';
      case 'missing': return 'Qui manca il prezzo. Da ' + n(v.best.shop) + ' costa ' + euros(v.best.cents);
      default: return 'Primo prezzo per questo prodotto';
    }
  }

  // Prodotti con un prezzo in questo luogo, per nome. products: state.products ([nome, categoria, codice, unità]).
  function shopProducts(s, shopId) {
    const latest = latestPrices(s), units = new Map(((s && s.products) || []).map(p => [p[0], p[3]]));
    const out = [];
    for (const [name, byShop] of latest) {
      if (!byShop.has(String(shopId))) continue;
      const v = compare(s, name, shopId, undefined, latest);
      out.push({name, unit: units.get(name) || 'pz', cents: v.here.cents, stamp: v.here.stamp, state: v.state, best: v.best, diff: v.diff});
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, 'it', {sensitivity: 'base'}));
  }

  // Quanti prodotti hanno un prezzo in ogni luogo: Map luogo -> numero.
  function productCounts(s) {
    const out = new Map();
    for (const byShop of latestPrices(s).values()) for (const id of byShop.keys()) out.set(id, (out.get(id) || 0) + 1);
    return out;
  }

  // Data di un prezzo in parole: "oggi", "ieri", "3 giorni fa", "12 nov 2026". Vuoto se manca.
  const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
  function agoText(stamp, now) {
    if (typeof stamp !== 'number' || !Number.isFinite(stamp)) return '';
    const day = t => { const d = new Date(t * 1000); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5; };
    const ref = typeof now === 'number' ? now : Date.now() / 1000;
    const days = Math.round(day(ref) - day(stamp));
    if (days <= 0) return 'oggi';
    if (days === 1) return 'ieri';
    if (days < 14) return days + ' giorni fa';
    const d = new Date(stamp * 1000);
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  }

  const H = {euros, latestPrices, compare, verdictText, shopProducts, productCounts, agoText};
  if (typeof module === 'object' && module.exports) module.exports = H;
  if (typeof window !== 'undefined') window.Prices = H;
})();
