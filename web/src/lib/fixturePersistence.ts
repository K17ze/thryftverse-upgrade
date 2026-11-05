import type {QueryClient} from '@tanstack/react-query';
const KEY='thryft.web.fixture-financial-state.v1';
const included=(key:readonly unknown[])=>key[0]==='syndicates'||key[0]==='wallet';
/** Persist the pool and wallet together: retaining only commitments across
 * reload while resetting the funding pocket would invent demo money. */
export function installFixturePersistence(client:QueryClient):()=>void{
  if(typeof window==='undefined')return ()=>{};
  try {
    const records:unknown=JSON.parse(window.localStorage.getItem(KEY)??'[]');
    if(Array.isArray(records))for(const row of records){
      if(row&&Array.isArray(row.key)&&included(row.key)&&row.data!==undefined)client.setQueryData(row.key,row.data);
    }
  }catch{try{window.localStorage.removeItem(KEY);}catch{/* unavailable storage keeps this explicit demo session ephemeral */}}
  let scheduled=false,disposed=false;
  const unsubscribe=client.getQueryCache().subscribe(event=>{
    if(disposed||!included(event.query.queryKey)||scheduled)return;
    scheduled=true;
    queueMicrotask(()=>{
      scheduled=false;if(disposed)return;
      const records=client.getQueryCache().getAll().filter(query=>included(query.queryKey)&&query.state.data!==undefined).map(query=>({key:query.queryKey,data:query.state.data}));
      try{window.localStorage.setItem(KEY,JSON.stringify(records));}
      catch{window.dispatchEvent(new CustomEvent('thryft.fixture-persistence-unavailable'));}
    });
  });
  return ()=>{disposed=true;unsubscribe();};
}
