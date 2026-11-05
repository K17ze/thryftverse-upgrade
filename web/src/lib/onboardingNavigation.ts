/** Completion and the hydration effect may run in the same React commit.
 * Consume a saved deep link once so a second redirect cannot replace it. */
export function completeOnboardingNavigationOnce(state:{current:boolean},destination:()=>string,replace:(path:string)=>void):boolean{
  if(state.current)return false;
  state.current=true;
  replace(destination());
  return true;
}
