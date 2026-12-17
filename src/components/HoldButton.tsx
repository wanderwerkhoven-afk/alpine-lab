import {useEffect,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {HoldGesture} from '../interaction/holdGesture.ts';

export function HoldButton({duration,children,onComplete,className=''}:{duration:number;children:ReactNode;onComplete:()=>void;className?:string}){
 const detector=useRef(new HoldGesture());
 const [holding,setHolding]=useState(false);
 const cancel=()=>{detector.current.cancel();setHolding(false);};
 useEffect(()=>{
  const reset=()=>{detector.current.cancel();setHolding(false);};
  const multi=(e:PointerEvent)=>{if(!e.isPrimary)reset();};
  window.addEventListener('blur',reset);document.addEventListener('visibilitychange',reset);
  window.addEventListener('pointerdown',multi,true);
  return()=>{window.removeEventListener('blur',reset);document.removeEventListener('visibilitychange',reset);window.removeEventListener('pointerdown',multi,true);detector.current.cancel();};
 },[]);
 return <button type="button" className={'hold-button '+className+(holding?' holding':'')} style={{'--hold-duration':duration+'ms'} as CSSProperties}
  onPointerDown={e=>{if(!e.isPrimary||e.button!==0){cancel();return;}e.preventDefault();if(!detector.current.begin(e.pointerId,performance.now(),e.clientX,e.clientY)){cancel();return;}try{e.currentTarget.setPointerCapture(e.pointerId);}catch{cancel();return;}setHolding(true);}}
  onPointerMove={e=>{if(!detector.current.move(e.pointerId,e.clientX,e.clientY))setHolding(false);}}
  onPointerUp={e=>{e.preventDefault();const valid=detector.current.release(e.pointerId,performance.now(),duration,e.clientX,e.clientY);setHolding(false);if(valid)onComplete();}}
  onPointerCancel={cancel} onLostPointerCapture={cancel} onBlur={cancel}
  onContextMenu={e=>{e.preventDefault();}}
  onClick={e=>{e.preventDefault();e.stopPropagation();}}
  onKeyDown={e=>{if(e.key!==' '&&e.key!=='Enter')return;e.preventDefault();if(e.repeat)return;setHolding(detector.current.begin(-1,performance.now()));}}
  onKeyUp={e=>{if(e.key!==' '&&e.key!=='Enter')return;e.preventDefault();const valid=detector.current.release(-1,performance.now(),duration);setHolding(false);if(valid)onComplete();}}
 ><span>{children}</span></button>;
}
