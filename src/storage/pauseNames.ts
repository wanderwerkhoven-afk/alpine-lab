import type {Session} from '../sensors/types.ts';
export const MAX_PAUSE_NAME_LENGTH=80;

// Edited names are display metadata, not rewrites of original sensor markers.
export function pauseName(names:Readonly<Record<string,string>>,start:number,original:string|undefined){
 return (names[String(start)]??original??'').trim();
}
function assertEditablePause(session:Session,start:number){
 if(session.status!=='stopped'&&session.status!=='interrupted')throw Error('Rond de sessie eerst af.');
 if(!Number.isFinite(start)||start<0)throw Error('Ongeldige pauze.');
}
export function updatePauseNames(session:Session,start:number,name:string):Record<string,string>{
 assertEditablePause(session,start);
 // An empty override explicitly removes a previous label.
 return {...session.pauseNames,[String(start)]:name.trim().slice(0,MAX_PAUSE_NAME_LENGTH)};
}
export function hidePause(session:Session,start:number):number[]{
 assertEditablePause(session,start);
 return [...new Set([...(session.hiddenPauseStarts??[]),start])];
}
export function preservePauseNames(session:Session,stored:Session|undefined):Session{
 return {...session,pauseNames:stored?.pauseNames??session.pauseNames,
  hiddenPauseStarts:stored?.hiddenPauseStarts??session.hiddenPauseStarts};
}
