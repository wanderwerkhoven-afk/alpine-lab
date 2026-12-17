import {useEffect,useRef} from 'react';
import {ChartInspector} from './ChartInspector.tsx';
import {nearestObservation} from '../visualization/chartSelection.ts';
import {canvasColor,watchCanvasTheme} from '../theme/canvas.ts';
export type Point={t:number;y:number};
export function Trace({points}:{points:Point[]}){
 const ref=useRef<HTMLCanvasElement>(null);
 const end=points.at(-1)?.t??30000,start=end-30000;
 const high=Math.max(2,Math.ceil(Math.max(0,...points.map(p=>p.y))));
 useEffect(()=>{
  const canvas=ref.current;if(!canvas)return;
  function paint(){
   const c=canvas!;const w=c.clientWidth,h=c.clientHeight;if(!w||!h)return;
   const dpr=window.devicePixelRatio||1;c.width=w*dpr;c.height=h*dpr;const ctx=c.getContext('2d');if(!ctx)return;ctx.scale(dpr,dpr);
   const left=34,right=w-12,top=12,bottom=h-28;
   ctx.font='11px system-ui';ctx.textBaseline='middle';ctx.fillStyle=canvasColor('--chart-text');
   for(let i=0;i<=4;i++){const value=high*i/4,y=bottom-(bottom-top)*i/4;ctx.strokeStyle=value===1?canvasColor('--chart-reference'):canvasColor('--chart-grid');ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(right,y);ctx.stroke();ctx.fillText(value.toFixed(1),0,y);}
   ctx.textBaseline='alphabetic';ctx.fillText('-30 s',left,h-7);ctx.fillText('nu',right-14,h-7);
   ctx.strokeStyle=canvasColor('--chart-primary');ctx.lineWidth=2;ctx.beginPath();let last:Point|null=null;
   for(const p of points){const x=left+(p.t-start)/30000*(right-left),y=bottom-p.y/high*(bottom-top);if(!last||p.t-last.t>500)ctx.moveTo(x,y);else ctx.lineTo(x,y);last=p;}ctx.stroke();
   if(!points.length){ctx.fillStyle=canvasColor('--chart-text');ctx.textAlign='center';ctx.fillText('Start een meting om de grafiek te vullen',w/2,h/2);}
  }
  paint();const ro=new ResizeObserver(paint);ro.observe(canvas);const stopTheme=watchCanvasTheme(paint);return()=>{ro.disconnect();stopTheme()};
 },[points,high,start,end]);
 return <ChartInspector label="Live G-belasting" unit="g" decimals={2} start={start} end={end} insets={{left:34,right:12,top:12,bottom:28}} empty={!points.length} resolve={(t,tolerance)=>{
  const p=nearestObservation(points,t,Math.min(tolerance,150),500);
  return p?{t:p.t,value:p.y,vertical:1-p.y/high}:{t,value:null};
 }}><canvas role="img" aria-label="Grafiek van G-belasting over de laatste 30 seconden; onderbrekingen worden niet verbonden." ref={ref}/></ChartInspector>;
}
