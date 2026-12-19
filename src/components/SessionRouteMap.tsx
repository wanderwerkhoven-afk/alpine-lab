import {useEffect,useRef,useState,type ReactNode} from 'react';
import type {LatLngTuple,Map as LeafletMap} from 'leaflet';
import type {RoutePoint} from '../analytics/session.ts';

export function SessionRouteMap({points,fallback}:{points:RoutePoint[];fallback:ReactNode}){
 const container=useRef<HTMLDivElement>(null);
 const [enabled,setEnabled]=useState(false);
 const [status,setStatus]=useState<'loading'|'ready'|'failed'>('loading');

 const failed=enabled&&status==='failed';
 const showMap=enabled&&!failed;

 useEffect(()=>{
  if(!showMap||!points.length)return;
  const host=container.current;
  if(!host)return;
  let disposed=false;
  let map:LeafletMap|undefined;
  const timer=window.setTimeout(()=>setStatus('failed'),15000);
  const observer=new ResizeObserver(()=>map?.invalidateSize());
  void Promise.all([import('leaflet'),import('leaflet/dist/leaflet.css')]).then(([L])=>{
   if(disposed)return;
   map=L.map(host,{scrollWheelZoom:false,attributionControl:true});
   const segments:LatLngTuple[][]=[];
   for(const point of points){
    if(point.breakBefore||!segments.length)segments.push([]);
    segments.at(-1)!.push([point.lat,point.lon]);
   }
   const lineOptions={lineCap:'round' as const,lineJoin:'round' as const};
   L.polyline(segments,{...lineOptions,color:'#fff',weight:7,interactive:false}).addTo(map);
   const route=L.polyline(segments,{...lineOptions,color:'#215d8a',weight:4,interactive:false}).addTo(map);
   for(const segment of segments){
    if(segment.length===1)L.circleMarker(segment[0],{radius:4,color:'#fff',weight:2,fillColor:'#215d8a',fillOpacity:1,interactive:false}).addTo(map);
   }
   map.fitBounds(route.getBounds(),{padding:[24,24],maxZoom:16});
   let loaded=false;
   const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
    maxZoom:19,
    attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    referrerPolicy:'strict-origin-when-cross-origin',
   });
   tiles.on('tileload',()=>{
    loaded=true;
    window.clearTimeout(timer);
    if(!disposed)setStatus('ready');
   });
   tiles.on('load',()=>{
    if(!loaded&&!disposed){window.clearTimeout(timer);setStatus('failed');}
   });
   tiles.addTo(map);
   observer.observe(host);
  }).catch(()=>{
   window.clearTimeout(timer);
   if(!disposed)setStatus('failed');
  });
  return()=>{
   disposed=true;
   window.clearTimeout(timer);
   observer.disconnect();
   map?.remove();
  };
 },[showMap,points]);
 return <>
  {points.length>0&&<div className="session-route-controls">
   <button type="button" aria-pressed={showMap} onClick={()=>{
    setStatus('loading');
    setEnabled(!showMap);
   }}>{showMap?'Raster tonen':'Kaart tonen'}</button>
   <span className="muted">De kaartachtergrond wordt online opgehaald.</span>
  </div>}
  {showMap&&<div className="session-route-map-wrap">
   <div ref={container} className="session-route-map" role="region" aria-label="Zoombare GPS-route op OpenStreetMap"/>
   {status==='loading'&&<p className="hint" role="status">Kaart laden…</p>}
  </div>}
  {failed&&<p className="hint" role="status">Kaartachtergrond niet beschikbaar. Je GPS-route staat op het raster.</p>}
  {!showMap&&fallback}
 </>;
}
