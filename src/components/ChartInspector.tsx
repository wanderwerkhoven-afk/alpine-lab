import {useState,useRef,useEffect,type ReactNode,type PointerEvent,type KeyboardEvent} from 'react';
import {timeAtPosition} from '../visualization/chartSelection.ts';

export type ChartReading={t:number;value:number|null;note?:string;end?:number;markerTime?:number;vertical?:number};
type Insets={left:number;right:number;top:number;bottom:number};
export const chartTime=(ms:number)=>{
 const tenths=Math.round(Math.abs(ms)/100),s=Math.floor(tenths/10),h=Math.floor(s/3600),m=Math.floor(s/60)%60;
 return (ms<0?'−':'')+(h?h+'u ':'')+(m||h?m+'m ':'')+(s%60)+(tenths%10?','+tenths%10:'')+'s';
};
type Props={children:ReactNode;label:string;unit:string;start:number;end:number;insets:Insets;relative?:boolean;mini?:boolean;color?:string;decimals?:number;empty?:boolean;resolve:(t:number,tolerance:number)=>ChartReading};
export function ChartInspector({children,label,unit,start,end,insets,relative=false,mini=false,color='--chart-primary',decimals=1,empty=false,resolve}:Props){
 const [selected,setSelected]=useState<number|null>(null);
 const dragging=useRef<number|null>(null);
 const surface=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const clear=(e:globalThis.PointerEvent)=>{if(!surface.current?.contains(e.target as Node))setSelected(null)};
  document.addEventListener('pointerdown',clear);return()=>document.removeEventListener('pointerdown',clear);
 },[]);
 const tolerance=(end-start)*.012;
 const reading=selected===null||empty||selected<start||selected>end?null:resolve(selected,tolerance);
 const fraction=reading?Math.max(0,Math.min(1,((reading.markerTime??reading.t)-start)/Math.max(1,end-start))):0;
 const position=(f:number,a:number,b:number)=>relative?(a+(1-a-b)*f)*100+'%':`calc(${100*f}% + ${a*(1-f)-b*f}px)`;
 const inset=(v:number)=>relative?v*100+'%':v+'px';
 const pick=(e:PointerEvent<HTMLDivElement>)=>{
  if(empty)return;
  const rect=e.currentTarget.getBoundingClientRect();
  setSelected(timeAtPosition(e.clientX-rect.left,rect.width,relative?insets.left*rect.width:insets.left,relative?insets.right*rect.width:insets.right,start,end));
 };
 const keys=(e:KeyboardEvent<HTMLDivElement>)=>{
  if(e.key==='Escape'){setSelected(null);return;}
  if(empty||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
  e.preventDefault();
  const t=selected??start,step=(end-start)/100;
  setSelected(e.key==='Home'?start:e.key==='End'?end:Math.max(start,Math.min(end,t+(e.key==='ArrowRight'?step:-step))));
 };
 const value=reading?.value==null?'Geen meting':reading.value.toLocaleString('nl-NL',{maximumFractionDigits:decimals,minimumFractionDigits:decimals})+(unit?' '+unit:'');
 return <div className={'chart-inspector'+(mini?' chart-inspector-mini':'')}>
  <div ref={surface} className="chart-touch" tabIndex={empty?-1:0} role="group" aria-label={label+'; tik of sleep voor waarden, gebruik de pijltjestoetsen om de tijd te kiezen'}
   onKeyDown={keys} onPointerDown={e=>{if(empty||!e.isPrimary||e.button!==0)return;dragging.current=e.pointerId;e.currentTarget.setPointerCapture(e.pointerId);pick(e)}}
   onPointerMove={e=>{if(e.isPrimary&&(e.pointerType==='mouse'||dragging.current===e.pointerId))pick(e)}}
   onPointerLeave={e=>{if(e.pointerType==='mouse'&&dragging.current===null)setSelected(null)}} onPointerUp={()=>{dragging.current=null}} onPointerCancel={()=>{dragging.current=null}} onLostPointerCapture={()=>{dragging.current=null}}>
   {children}
   {reading&&<div className="chart-selection" aria-hidden="true" style={{left:position(fraction,insets.left,insets.right),top:inset(insets.top),bottom:inset(insets.bottom),color:'var('+color+')'}}>
    {reading.vertical!==undefined&&reading.value!==null&&<i style={{top:Math.max(0,Math.min(1,reading.vertical))*100+'%'}}/>}
   </div>}
  </div>
  {!empty&&<div className={'chart-readout'+(reading?' chart-readout-active':'')} role="status" aria-live="polite">
   {reading?<><span>{chartTime(reading.t)}{reading.end!==undefined?' – '+chartTime(reading.end):''}</span><strong>{value}</strong>{reading.note&&<small>{reading.note}</small>}</>:!mini&&<span>Tik of sleep over de grafiek voor details</span>}
  </div>}
 </div>;
}
