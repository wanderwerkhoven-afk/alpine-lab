import type {Session} from '../sensors/types.ts';
export const MAX_PAUSE_NAME_LENGTH=80;

// Edited names are display metadata, not rewrites of original sensor markers.
export function pauseName(names:Readonly<Record<string,string>>,start:number,original:string|undefined){
 return (names[String(start)]??original??'').trim();
}
export function updatePauseNames(session:Session,start:number,name:string):Record<string,string>{
 if(session.status!=='stopped'&&session.status!=='interrupted')throw Error('Rond de sessie eerst af.');
 if(!Number.isFinite(start)||start<0)throw Error('Ongeldige pauze.');
 // An empty override explicitly removes a previous label.
 return {...session.pauseNames,[String(start)]:name.trim().slice(0,MAX_PAUSE_NAME_LENGTH)};
}
export function preservePauseNames(session:Session,stored:Session|undefined):Session{
 return stored?.pauseNames===undefined?session:{...session,pauseNames:stored.pauseNames};
}
