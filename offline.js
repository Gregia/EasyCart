const storage = localStorage;
const keyFor = s => 'easycart:' + JSON.stringify([s.email,s.team]);
const pending = key => Object.keys(storage).filter(k => k.startsWith(key + '/')).map(k => JSON.parse(storage[k])).sort((a,b) => a.recorded-b.recorded);
let disconnected = !navigator.onLine;
function remember(s) {
  const key = keyFor(s);
  storage.setItem(key,JSON.stringify(s));
  storage.setItem('active',key);
}
function localView() {
  const key = storage.getItem('active');
  if (!key) return;
  const s = JSON.parse(storage.getItem(key));
  const queue = pending(key);
  for (const d of queue) {
    const existing = s.products.find(p => p[0]===d.name);
    const product = [d.name,d.category,d.barcode || existing?.[2] || '',d.unit];
    if (existing) Object.assign(existing,product);
    else s.products.push(product);
    s.prices.push([d.name,d.shop,d.cents]);
  }
  el('connection').textContent = [disconnected?'Offline · Prezzi sul telefono':'',queue.length ? 'Da sincronizzare: '+queue.length : ''].filter(Boolean).join(' · ');
  return s;
}
async function refresh() {
  try {
    const s = await network('state');
    if (!s) return;
    disconnected=false;
    remember(s);
    const key=keyFor(s);
    for (const d of pending(key)) {
      const updated=await network('price',d);
      if (!updated) return;
      remember(updated);
      storage.removeItem(key+'/'+d.request);
    }
  } catch(e) {
    if (!(e instanceof TypeError)) {draw(localView());throw e}
    disconnected=true;
    if (!storage.active) throw Error('Collegati a Internet per il primo accesso.');
  }
  return localView();
}
let syncing=Promise.resolve();
function sync() {
  syncing=syncing.catch(()=>{}).then(refresh);
  return syncing;
}
async function api(action,data={}) {
  if(action==='state') return sync();
  if(action==='price') {
    for(const k of ['name','category','shop','barcode']) data[k]=data[k].trim();
    const existing=state.products.find(p=>p[0]===data.name);
    if (!data.name || !data.category || !data.shop || data.cents>10000000 || [data.name,data.category,data.shop].some(v=>v.length>200)) throw Error('Controlla prodotto, negozio e prezzo.');
    if(existing && existing[3]!==data.unit) throw Error('Usa la stessa unità del prodotto.');
    if(data.barcode && state.products.some(p=>p[2]===data.barcode && p[0]!==data.name)) throw Error('Codice già associato.');
    Object.assign(data,{request:crypto.randomUUID(),recorded:Date.now()/1000,owner:state.email,team:state.team});
    storage.setItem(keyFor(state)+'/'+data.request,JSON.stringify(data));
    if(navigator.onLine) sync().then(draw).catch(e=>notice(e.message));
    return localView();
  }
  try {
    const result=await network(action,data);
    if(action==='item' && result){remember(result);return localView()}
    return result;
  } catch(e){if(e instanceof TypeError)throw Error('Per questa operazione serve Internet.');throw e}
}
function compareProduct() {
  const box=el('lookup');
  box.replaceChildren();
  const name=productForm.name.value;
  if(!name)return;
  const rows=new Map(state.prices.filter(p=>p[0]===name).map(p=>[p[1],p[2]]));
  const title=document.createElement('strong');
  title.textContent=rows.size ? 'Prezzi registrati · '+name : 'Primo prezzo per '+name;
  box.append(title);
  for(const [shop,cents] of [...rows].sort((a,b)=>a[1]-b[1])) {
    const row=document.createElement('article'), amount=document.createElement('span');
    row.className='comparison';row.append(typeof shopLabel==='function'?shopLabel(shop):shop);
    amount.textContent=(cents/100).toLocaleString('it-IT',{style:'currency',currency:'EUR'})+' / '+productForm.unit.value;
    row.append(amount);box.append(row);
  }
}
productForm.name.oninput=compareProduct;
productForm.barcode.onchange=()=>{
  const p=state.products.find(p=>p[2] && p[2]===productForm.barcode.value.trim());
  if(p){fill(p);el('lookup').scrollIntoView({block:'center'})}
  else if(productForm.barcode.value){productForm.name.value='';compareProduct();notice('Codice nuovo. Inserisci il nome del prodotto.')}
};
el('logout').onclick=guarded(async()=>{await api('logout');storage.removeItem('active');location.reload()});
const update=guarded(async()=>draw(await sync()));
window.addEventListener('online',update);
window.addEventListener('offline',()=>{disconnected=true;if(state)draw(localView())});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();else if(state)update()});
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>notice('Avvio offline non disponibile su questo indirizzo.'));
update();
