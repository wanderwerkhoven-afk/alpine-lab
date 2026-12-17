import {useId} from 'react';
import type {PlotPoint} from '../analytics/session.ts';
import {speedProfile} from '../visualization/speedProfile.ts';
import {smoothCurve} from '../visualization/smoothCurve.ts';
import {compactTrend,trendBars} from '../visualization/kpiTrends.ts';

type Props={points:PlotPoint[];duration:number;label:string;mode?:'line'|'max'|'sum';accent?:'primary'|'secondary';emptyText?:string;continuousSpeed?:boolean};
const W=164,H=32,LEFT=3,RIGHT=161,TOP=3,BOTTOM=29;
export function KpiTrend({points,duration,label,mode='line',accent='primary',emptyText='Geen profiel',continuousSpeed=false}:Props){
 const gradientId=useId();
 const entries=points.filter(p=>Number.isFinite(p.t)&&Number.isFinite(p.y));
 if(!entries.length)return <div className="kpi-trend kpi-trend-empty" aria-label={label+': geen geldige gegevens'}><span>{emptyText}</span></div>;
 const span=Math.max(1,duration,entries.at(-1)!.t);
 const px=(t:number)=>LEFT+(RIGHT-LEFT)*t/span;
 if(mode!=='line'){
  const bars=trendBars(entries,span,12,mode);
  const max=Math.max(0,...bars.map(v=>v??0));
  const bw=(RIGHT-LEFT)/bars.length,gap=3;
  return <svg className={'kpi-trend kpi-trend-'+accent} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label}>
   <line x1={LEFT} x2={RIGHT} y1={BOTTOM} y2={BOTTOM} className="kpi-trend-baseline"/>
   {bars.map((v,i)=>{if(v===null)return null;const h=max>0?Math.max(1,(BOTTOM-TOP)*v/max):1;return <rect key={i} x={LEFT+i*bw+gap/2} y={BOTTOM-h} width={bw-gap} height={h} rx="1.5" fill="currentColor" opacity={v===max&&max>0?1:.52}/>;})}
  </svg>;
 }
 let max=0;for(const p of entries)max=Math.max(max,p.y);
 const py=(y:number)=>BOTTOM-(BOTTOM-TOP)*y/Math.max(max,1e-9);
 const runs=continuousSpeed?speedProfile(entries).runs:smoothCurve(compactTrend(points,span));
 return <svg className={'kpi-trend kpi-trend-'+accent} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label+(continuousSpeed?"; vloeiende geïnterpoleerde weergave":"")}>
  <defs><linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity=".23"/><stop offset="100%" stopColor="currentColor" stopOpacity="0"/></linearGradient></defs>
  <line x1={LEFT} x2={RIGHT} y1={BOTTOM} y2={BOTTOM} className="kpi-trend-baseline"/>
  {runs.map(({first,segments},i)=>{
   const path=`M ${px(first.t)} ${py(first.y)}`+segments.map(({c1,c2,to})=>` C ${px(c1.t)} ${py(c1.y)} ${px(c2.t)} ${py(c2.y)} ${px(to.t)} ${py(to.y)}`).join('');
   const last=segments.at(-1)?.to??first;
   return <g key={i}>
    {segments.length>0&&<><path d={path+` L ${px(last.t)} ${BOTTOM} L ${px(first.t)} ${BOTTOM} Z`} fill={`url(#${gradientId})`}/><path d={path} fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/></>}
    {(i===runs.length-1||!segments.length)&&<circle cx={px(last.t)} cy={py(last.y)} r="2" fill="currentColor"/>}
   </g>;
  })}
 </svg>;
}
