import {expect,it,vi} from 'vitest';
import {completeOnboardingNavigationOnce} from '@/lib/onboardingNavigation';
it('completion followed by hydration keeps the stashed deep link instead of redirecting home',()=>{
  const state={current:false},read=vi.fn().mockReturnValueOnce('/sell').mockReturnValue('/'),replace=vi.fn();
  expect(completeOnboardingNavigationOnce(state,read,replace)).toBe(true);
  expect(completeOnboardingNavigationOnce(state,read,replace)).toBe(false);
  expect(read).toHaveBeenCalledTimes(1);expect(replace).toHaveBeenCalledExactlyOnceWith('/sell');
});
