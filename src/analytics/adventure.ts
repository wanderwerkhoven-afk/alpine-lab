import type {Analysis} from './session.ts';

// Paused time is already part of the unclassified activity duration.
// Unknown pause history on legacy recordings must not be invented.
export function adventureDuration(a:Pick<Analysis,'elapsedMs'|'pausedMs'|'activity'>){
 const total=Math.max(0,a.elapsedMs);
 const paused=Math.min(total,Math.max(0,a.pausedMs??0));
 const elapsed=total-paused;
 const unknown=Math.max(0,a.activity.unknownMs-paused);
 return {elapsed,unknown};
}
