import {useQuery} from '@tanstack/react-query';
import {hydrateOrderedMembers, orderedMembers} from '../../../packages/domain/collectionOrder';
import {fetchListingDetailResult} from '../platform/product/useListingQueries';
import {useStore} from '../store/useStore';
import type {Listing} from '../domain';
import {isDisplayReadyListing} from '../services/listingMapper';

export function useCollectionMembers(itemIds: string[], resident: Listing[]) {
  const owner=useStore(state=>state.currentUser?.id??'guest');
  const query=useQuery({
    queryKey:['collection-members',owner,itemIds.join('\0')],
    queryFn:({signal})=>hydrateOrderedMembers<Listing>(itemIds,resident,async id=>{
      const {listing}=await fetchListingDetailResult(id);
      return isDisplayReadyListing(listing)?listing:null;
    },6,signal),
    enabled:itemIds.length>0,
    staleTime:60_000,
  });
  return {
    items:itemIds.length ? (query.data?.items??orderedMembers(itemIds,resident)) : [],
    unavailableIds:query.data?.unavailableIds??[],
    loading:itemIds.length>0&&query.isLoading,
    refresh:query.refetch,
  };
}
