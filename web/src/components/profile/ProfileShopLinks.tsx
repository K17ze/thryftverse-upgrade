import Link from 'next/link';
import {AppImage} from '@/components/ui/AppImage';
import {Icon} from '@/components/ui/Icon';
import {BUNDLE_MIN_ITEMS} from '@/components/bundle/bundleRules';
import {DATA_MODE} from '@/lib/api/client';
import type {User} from '@/lib/contracts/domain';

/** Shop navigation stays with seller identity on desktop and below the
 * featured shelf on smaller layouts. All counts come from the profile read. */
export function ProfileShopLinks({user,closetVisible,closetItemCount,forSaleCount,closetThumbs,showMosaic}:{
  user:User;closetVisible:boolean;closetItemCount:number;forSaleCount?:number;
  closetThumbs:string[];showMosaic:boolean;
}) {
  const bundleVisible=(forSaleCount??0)>=BUNDLE_MIN_ITEMS;
  const closetVisibleLink=closetItemCount>=10&&!showMosaic;
  if(!closetVisible||(!bundleVisible&&!closetVisibleLink))return null;
  return (
    <div className="mx-4 mt-4 divide-y divide-border-subtle border-y border-border-subtle sm:mx-6 lg:mx-0">
      {bundleVisible?<Link href={`/u/${user.username}/bundle`} className="pressable flex min-h-11 items-center justify-between gap-3 py-3">
        <span className="flex min-w-0 items-center gap-3">
          <Icon name="layers" size={18} className="shrink-0 text-text-muted"/>
          <span className="text-body text-text-secondary">Build a bundle
            <span className="text-text-muted lg:hidden"> — {DATA_MODE==='live'?'Browse this seller’s items':`${BUNDLE_MIN_ITEMS}+ items ship as one parcel`}</span>
          </span>
        </span>
        <Icon name="forward" size={16} className="shrink-0 text-text-muted"/>
      </Link>:null}
      {closetVisibleLink?<Link href={`/collection/closet-${user.id}`} className="pressable flex min-h-11 items-center justify-between gap-3 py-3">
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex shrink-0 -space-x-2">{closetThumbs.map((src,i)=><span key={i} className="relative h-7 w-7 overflow-hidden rounded-md ring-2 ring-background"><AppImage src={src} alt="" fill sizes="28px" className="h-full w-full"/></span>)}</span>
          <span className="text-body text-text-secondary">Browse the full closet <span className="tnum text-text-muted">· {closetItemCount} items</span></span>
        </span>
        <Icon name="forward" size={16} className="shrink-0 text-text-muted"/>
      </Link>:null}
    </div>
  );
}
