import type {Sample,Session} from './types.ts';

// A new browser process has a new monotonic clock. Anchor it to the last
// committed observation plus the wall-clock interruption estimate.
export function recoveryElapsed(session:Session,last:Pick<Sample,'elapsedMs'|'timestampMs'>|null,now:number){
 const elapsed=last&&Number.isFinite(last.elapsedMs)?Math.max(0,last.elapsedMs):0;
 const wall=last?.timestampMs??session.startedAt;
 return elapsed+Math.max(1,Number.isFinite(now-wall)?now-wall:1);
}
export function recoverable(session:Session){return session.status==='recording'||session.status==='paused';}
