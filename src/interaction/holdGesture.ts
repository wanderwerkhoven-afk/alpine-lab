export const POCKET_UNLOCK_MS=2000;
export const POCKET_CONFIRM_MS=1000;
export const POCKET_CONFIRM_WINDOW_MS=6000;
export const POCKET_RELOCK_MS=20000;
export const HOLD_MOVE_LIMIT_PX=12;

// Actual elapsed time and release are required; a timer or click alone
// cannot unlock. A cancelled gesture must begin again from scratch.
export class HoldGesture{
 private start:{id:number;t:number;x:number;y:number}|null=null;
 begin(id:number,t:number,x=0,y=0){
  if(this.start){this.cancel();return false;}
  this.start={id,t,x,y};return true;
 }
 move(id:number,x:number,y:number){
  const s=this.start;
  if(!s)return false;
  if(id!==s.id||Math.hypot(x-s.x,y-s.y)>HOLD_MOVE_LIMIT_PX){this.cancel();return false;}
  return true;
 }
 release(id:number,t:number,duration:number,x=0,y=0){
  const valid=this.move(id,x,y);
  const s=this.start;this.cancel();
  return !!(valid&&s&&Number.isFinite(t)&&t-s.t>=duration);
 }
 cancel(){this.start=null;}
}
