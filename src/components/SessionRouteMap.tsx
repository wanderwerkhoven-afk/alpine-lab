import 'leaflet/dist/leaflet.css';
import {activityPaths,routeColors,smoothLiftPath} from '../visualization/routeActivity.ts';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import type {LatLngTuple,Map as LeafletMap} from 'leaflet';
import type {RoutePoint} from '../analytics/session.ts';

export function SessionRouteMap({points,fallback}:{points:RoutePoint[];fallback:ReactNode}){
 const container=useRef<HTMLDivElement>(null);
 const viewport=useRef<HTMLDialogElement>(null);
 const [expanded,setExpanded]=useState(false);
 const [enabled,setEnabled]=useState(false);
 const [winter,setWinter]=useState(true);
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
  void import('leaflet').then(L=>{
   if(disposed)return;
   map=L.map(host,{scrollWheelZoom:false,attributionControl:true});
   map.zoomControl.setPosition('bottomleft');
   const coordinates=points.map(({lat,lon}):LatLngTuple=>[lat,lon]);
   const paths=activityPaths(points);
   const segments=paths.map(path=>{
    const route=path.indices.map(i=>points[i]);
    return (path.kind==='lift'?smoothLiftPath(route):route).map(({lat,lon}):LatLngTuple=>[lat,lon]);
   });
   const lineOptions={lineCap:'round' as const,lineJoin:'round' as const,interactive:false};
   L.polyline(segments,{...lineOptions,color:'#fff',weight:8}).addTo(map);
   paths.forEach(({kind},i)=>{
    const segment=segments[i],color=routeColors[kind];
    if(segment.length===1)L.circleMarker(segment[0],{radius:3,color:'#fff',weight:1,fillColor:color,fillOpacity:1,interactive:false}).addTo(map!);
    else L.polyline(segment,{...lineOptions,color,weight:5}).addTo(map!);
   });
   map.fitBounds(L.latLngBounds(coordinates),{padding:[24,24],maxZoom:16});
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
  <dialog ref={viewport} className="session-route-viewport" aria-label="GPS-route"
   role={expanded?'dialog':'region'} onClose={()=>setExpanded(false)}>
   {showMap?<div ref={container} className={winter?'session-route-map session-route-map-winter':'session-route-map'}
    role="region" aria-label="Zoombare GPS-route op OpenStreetMap"/>:fallback}
   {points.length>0&&<div className="session-route-layer-controls">
    <button type="button" aria-pressed={showMap} aria-label={showMap?'Raster tonen':'Online kaart tonen'}
     title={showMap?'Raster tonen':'Online kaart tonen'} onClick={()=>{
      setStatus('loading');
      setEnabled(!showMap);
     }}><span className="route-layer-icon" aria-hidden="true"/></button>
    {showMap&&<button type="button" aria-pressed={winter} className={winter?'chosen':''}
     aria-label="Winterstijl" title="Winterstijl" onClick={()=>setWinter(value=>!value)}>
     <span aria-hidden="true">❄</span>
    </button>}
   </div>}
   {points.length>0&&<button type="button" className="session-route-expand"
    aria-label={expanded?'Kaart verkleinen':'Kaart schermvullend openen'} title={expanded?'Verkleinen':'Vergroten'}
    onClick={()=>{
     const dialog=viewport.current;
     if(!dialog)return;
     if(dialog.open)dialog.close();
     else{dialog.showModal();setExpanded(true);}
    }}>
    <span aria-hidden="true">{expanded?'×':'⤢'}</span>
   </button>}
  </dialog>
  {showMap&&status==='loading'&&<p className="hint" role="status">Kaart laden…</p>}
  {failed&&<p className="hint" role="status">Kaartachtergrond niet beschikbaar. Je GPS-route staat op het raster.</p>}
  {points.length>0&&<div className="session-route-legend" aria-label="Routekleuren">
   {([['lift','Lift'],['ski','Skiën'],['unknown','Niet ingedeeld']] as const).map(([kind,label])=><span key={kind}><i style={{background:routeColors[kind]}}/>{label}</span>)}
  </div>}
 </>;
}
