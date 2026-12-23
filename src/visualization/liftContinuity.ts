import type {RoutePoint} from '../analytics/session.ts';
export type LiftJoin={start:number;end:number};
const time=(p:RoutePoint)=>p.elapsedMs??NaN;
const valid=(p:RoutePoint)=>Number.isFinite(time(p))&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Number.isFinite(p.gpsAccuracyM)&&p.gpsAccuracyM!>=0&&p.gpsAccuracyM!<=30;
const moving=(p:RoutePoint)=>p.activity==='lift'&&!p.breakBefore&&valid(p);

// Map-only evidence of a single ride around a held/stationary GPS block.
// A position jump in one second is not a real speed: the preceding held
// position may have lasted many seconds. Use the complete interval instead.
export function confirmedLiftJoins(points:readonly RoutePoint[]):LiftJoin[]{
 const joins:LiftJoin[]=[];
 for(let i=1;i<points.length-1;i++){
  if(!moving(points[i-1])||points[i].activity)continue;
  let j=i;
  while(j<points.length&&!points[j].activity&&time(points[j])-time(points[i-1])<=180000)j++;
  if(j>=points.length||!moving(points[j]))continue;
  const a=points[i-1],b=points[j],start=time(a),end=time(b);
  if(end-start<5000||end-start>180000)continue;
  const block=points.slice(i,j+1);
  // Only an explicitly eligible GPS-only break can be repaired here.
  // Never cross manual pause, app lifecycle or recovery in this helper.
  if(block.some((p,k)=>!valid(p)||p.stationConnector||time(p)<=time(points[i+k-1])||
    (p.breakBefore&&(p.mapLiftGapFromMs===undefined||p.mapLiftGapFromMs!==time(points[i+k-1])))))continue;
  let lo=i-1,hi=j;
  while(lo>0&&moving(points[lo])&&valid(points[lo-1])&&start-time(points[lo-1])<=60000&&time(points[lo])-time(points[lo-1])<=5000)lo--;
  while(hi+1<points.length&&moving(points[hi+1])&&time(points[hi+1])-end<=60000&&time(points[hi+1])-time(points[hi])<=5000)hi++;
  if(i-1-lo<3||hi-j<2)continue;
  const scale=111195*Math.cos(a.lat*Math.PI/180);
  const xy=(p:RoutePoint)=>[(p.lon-a.lon)*scale,(p.lat-a.lat)*111195];
  const [lx,ly]=xy(points[lo]),[rx,ry]=xy(points[hi]),[bx,by]=xy(b);
  const dx=rx-lx,dy=ry-ly,len=Math.hypot(dx,dy);
  if(len<50)continue;
  const aligned=(x:number,y:number)=>Math.hypot(x,y)>=10&&(x*dx+y*dy)/(Math.hypot(x,y)*len)>=.85;
  if(!aligned(-lx,-ly)||!aligned(rx-bx,ry-by))continue;
  const progress=(x:number,y:number)=>(x*dx+y*dy)/len;
  const offset=(x:number,y:number)=>Math.abs(x*dy-y*dx)/len;
  const span=progress(bx,by);
  if(span< -8||span>Math.max(20,(end-start)/1000*12)||offset(bx,by)>35)continue;
  if(block.some(p=>{const [x,y]=xy(p);return offset(x,y)>35||progress(x,y)<-25||progress(x,y)>span+25}))continue;
  // A hard GPS jump needs evidence that the earlier position was held:
  // multiple nearby fixes, not merely two distant endpoints.
  if(block.some(p=>p.breakBefore)){
   let held=false;
   for(let k=i;k<j;k++){
    const p=points[k],q=points[k-1],gap=time(p)-time(q);
    if(p.breakBefore||gap>2500)continue;
    let before=k-1;
    while(before>i-1&&time(p)-time(points[before-1])<=180000&&!points[before].breakBefore&&Math.hypot((p.lon-points[before-1].lon)*scale,(p.lat-points[before-1].lat)*111195)<=6)before--;
    if(time(p)-time(points[before])>=5000){held=true;break;}
   }
   if(!held)continue;
  }
  joins.push({start,end});i=j-1;
 }
 return joins;
}
