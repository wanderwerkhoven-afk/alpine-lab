/** Visual-only interpolation: the original statistical series remains intact. */
export type CurvePoint={t:number;y:number;breakBefore?:boolean};
export type CurveSegment={from:CurvePoint;to:CurvePoint;c1:CurvePoint;c2:CurvePoint};
export type CurveRun={first:CurvePoint;segments:CurveSegment[]};

export function smoothCurve(points:readonly CurvePoint[]):CurveRun[]{
 const runs:CurvePoint[][]=[];
 let run:CurvePoint[]=[];
 for(const point of points){
  if(!Number.isFinite(point.t)||!Number.isFinite(point.y)){run=[];continue;}
  if(!run.length||point.breakBefore||point.t<=run.at(-1)!.t){run=[];runs.push(run);}
  run.push(point);
 }
 return runs.map(run=>{
  const first=run[0],segments:CurveSegment[]=[];
  if(run.length===1)return {first,segments};
  const h=run.slice(1).map((p,i)=>p.t-run[i].t);
  const d=run.slice(1).map((p,i)=>(p.y-run[i].y)/h[i]);
  // Use one tangent at each knot; flatten local extrema. Limit the tangents
  // so each Bezier control polygon stays monotone even with irregular sampling.
  const m=run.map((_,i)=>{
   if(i===0)return d[0];
   if(i===run.length-1)return d.at(-1)!;
   const a=d[i-1],b=d[i];
   if(a===0||b===0||Math.sign(a)!==Math.sign(b))return 0;
   const w1=2*h[i]+h[i-1],w2=h[i]+2*h[i-1];
   const harmonic=(w1+w2)/(w1/a+w2/b);
   return Math.sign(a)*Math.min(Math.abs(harmonic),1.5*Math.min(Math.abs(a),Math.abs(b)));
  });
  for(let i=0;i<run.length-1;i++){
   const from=run[i],to=run[i+1],step=h[i]/3;
   segments.push({from,to,c1:{t:from.t+step,y:from.y+m[i]*step},c2:{t:to.t-step,y:to.y-m[i+1]*step}});
  }
  return {first,segments};
 });
}
