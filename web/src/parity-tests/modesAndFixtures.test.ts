import {describe,expect,it,vi} from 'vitest';
import {QueryClient} from '@tanstack/react-query';
import {installFixturePersistence} from '@/lib/fixturePersistence';
import {resolveDataMode} from '@/lib/dataMode';
describe('explicit data mode and durable fixture state',()=>{
  it('requires production to declare an API or an explicit demo',()=>{
    expect(()=>resolveDataMode(undefined,undefined,'production')).toThrow('Production requires');
    expect(resolveDataMode('fixture',undefined,'production')).toBe('fixture');
    expect(resolveDataMode(undefined,'https://api.test','production')).toBe('live');
  });
  it('restores pools together with their funding pocket after reload without persisting live data',async()=>{
    const rows=new Map<string,string>();vi.stubGlobal('window',{localStorage:{getItem:(k:string)=>rows.get(k)??null,setItem:(k:string,v:string)=>{rows.set(k,v);},removeItem:(k:string)=>{rows.delete(k);}},dispatchEvent:vi.fn()});
    const first=new QueryClient(),stop=installFixturePersistence(first);
    first.setQueryData(['syndicates'],[{id:'pool',committedGbp:20}]);first.setQueryData(['wallet','me'],{ize:{available:80}});
    first.setQueryData(['support','private'],{private:'never persist'});
    await Promise.resolve();stop();
    const second=new QueryClient(),finish=installFixturePersistence(second);
    expect(second.getQueryData(['syndicates'])).toEqual([{id:'pool',committedGbp:20}]);
    expect(second.getQueryData(['wallet','me'])).toEqual({ize:{available:80}});
    expect(second.getQueryData(['support','private'])).toBeUndefined();finish();first.clear();second.clear();
  });
  it('handles blocked storage without crashing the app',()=>{
    vi.stubGlobal('window',{localStorage:{getItem:()=>{throw Error('blocked');},removeItem:()=>{throw Error('blocked');}},dispatchEvent:vi.fn()});
    const client=new QueryClient();expect(()=>installFixturePersistence(client)()).not.toThrow();client.clear();
  });
});
