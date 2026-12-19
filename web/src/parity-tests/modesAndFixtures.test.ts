import {describe,expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {QueryClient} from '@tanstack/react-query';
import {installFixturePersistence} from '@/lib/fixturePersistence';
import {resolveDataMode,isFixtureDemoDeployment} from '@/lib/dataMode';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf-8');

describe('explicit data mode and durable fixture state',()=>{
  it('requires production to declare an API or an explicit demo',()=>{
    expect(()=>resolveDataMode(undefined,undefined,'production')).toThrow('Production requires');
    expect(resolveDataMode('fixture',undefined,'production')).toBe('fixture');
    expect(resolveDataMode(undefined,'https://api.test','production')).toBe('live');
  });
  it('marks only the explicit fixture production deployment — dev and live stay quiet',()=>{
    expect(isFixtureDemoDeployment('fixture','production')).toBe(true);
    expect(isFixtureDemoDeployment('fixture','development')).toBe(false);
    expect(isFixtureDemoDeployment('fixture','test')).toBe(false);
    expect(isFixtureDemoDeployment('live','production')).toBe(false);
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

describe('fixture demo deployment is loud, never a silent default',()=>{
  // The fail-closed resolver above is the first line; this is the second. A
  // forgotten deployment cannot reach the dataset, but the explicit
  // NEXT_PUBLIC_DATA_MODE=fixture production choice must not render the
  // bundled dataset while looking fully functional — the marker ships with
  // the posture (source-scan wiring lock; the node suite has no DOM).
  it('the banner gates on the resolved mode plus the production environment',()=>{
    const src = read('../components/ui/FixtureModeBanner.tsx');
    expect(src).toContain('isFixtureDemoDeployment(DATA_MODE)');
    expect(src).toContain("from '@/lib/api/client'");
    // The reserve mirror — globals.css keys the body padding off this attr.
    expect(src).toContain('dataset.fixtureDemo');
  });
  it('PlatformRuntime mounts the marker once, beside the offline strip',()=>{
    const src = read('../components/flagship/PlatformRuntime.tsx');
    expect(src).toContain('<FixtureModeBanner />');
  });
  it('the strip reserves body height and stacks an offline strip below it',()=>{
    const css = read('../app/globals.css');
    expect(css).toContain('html[data-fixture-demo] body');
    expect(css).toContain('html[data-fixture-demo] .offline-strip');
    expect(css).toContain('html[data-fixture-demo][data-offline] body');
  });
});
