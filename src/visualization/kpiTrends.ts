import type {PlotPoint} from '../analytics/session.ts';

// Equal-duration bins. Null means no observed sample, not zero.
export function trendBars(points:readonly PlotPoint[],duration:number,count=12,mode:'max'|'sum'='max'):(number|null)[]{
 const bins:(number|null)[]=Array(count).fill(null),span=Math.max(1,duration);
 for(const p of points){
  if(!Number.isFinite(p.t)||!Number.isFinite(p.y)||p.t<0||p.t>span||p.y<0)continue;
  const i=Math.min(count-1,Math.floor(p.t/span*count));
  bins[i]=mode==='sum'?(bins[i]??0)+p.y:Math.max(bins[i]??0,p.y);
 }
 return bins;
}

// Preserve time gaps and extrema while reducing redundant points in a thumbnail.
export function compactTrend(points:readonly PlotPoint[],duration:number,buckets=80):PlotPoint[]{
 const result:PlotPoint[]=[];let group:PlotPoint[]=[];let bin=-1,breakBefore=true,lastTime=-Infinity;
 const flush=()=>{
  if(group.length){
   let lo=0,hi=0;
   for(let i=1;i<group.length;i++){if(group[i].y<group[lo].y)lo=i;if(group[i].y>group[hi].y)hi=i;}
   const keep=[...new Set([0,lo,hi,group.length-1])].sort((a,b)=>a-b);
   keep.forEach((i,j)=>result.push({...group[i],breakBefore:j===0&&breakBefore}));
   group=[];breakBefore=false;
  }
 };
 for(const point of points){
  if(!Number.isFinite(point.t)||!Number.isFinite(point.y)){flush();breakBefore=true;bin=-1;continue;}
  const next=Math.floor(point.t/Math.max(1,duration)*buckets);
  if(point.breakBefore||point.t<=lastTime){flush();breakBefore=true;bin=-1;}
  if(next!==bin)flush();
  group.push(point);bin=next;lastTime=point.t;
 }
 flush();return result;
}
