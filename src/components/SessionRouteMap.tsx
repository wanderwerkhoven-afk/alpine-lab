import 'leaflet/dist/leaflet.css';
import {routeColors} from '../visualization/routeActivity.ts';
import {liftDisplayPaths,type LiftWay} from '../visualization/liftMatching.ts';
import {loadOsmLifts} from '../visualization/osmLifts.ts';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import type {LatLngTuple,Map as LeafletMap} from 'leaflet';
import type {RoutePoint} from '../analytics/session.ts';

export function SessionRouteMap({points,fallback}:{points:RoutePoint[];fallback:ReactNode}){
 const container=useRef<HTMLDivElement>(null);
 const viewport=useRef<HTMLDialogElement>(null);
 const [expanded,setExpanded]=useState(false);
 const [view,setView]=useState<'grid'|'map'|'winter'>('grid');
 const [liftStatus,setLiftStatus]=useState<'idle'|'loading'|'matched'|'unmatched'|'failed'>('idle');
 const [status,setStatus]=useState<'loading'|'ready'|'failed'>('loading');

 const failed=view!=='grid'&&status==='failed';
 const showMap=view!=='grid'&&!failed;
 const nextView=!showMap?'map':view==='map'?'winter':'grid';
 const nextLabel={map:'Gewone kaart tonen',winter:'Winterkaart tonen',grid:'Raster tonen'}[nextView];

 useEffect(()=>{
  if(!showMap||!points.length)return;
  const host=container.current;
  if(!host)return;
  let disposed=false;
  setLiftStatus('idle');
  let map:LeafletMap|undefined;
  const timer=window.setTimeout(()=>setStatus('failed'),15000);
  const observer=new ResizeObserver(()=>map?.invalidateSize());
  void import('leaflet').then(L=>{
   if(disposed)return;
   map=L.map(host,{scrollWheelZoom:false,attributionControl:true});
   map.zoomControl.setPosition('bottomleft');
   const coordinates=points.map(({lat,lon}):LatLngTuple=>[lat,lon]);
   const routes=L.layerGroup().addTo(map);
   const lineOptions={lineCap:'round' as const,lineJoin:'round' as const,interactive:false};
   const draw=(ways:readonly LiftWay[])=>{
    const paths=liftDisplayPaths(points,ways);
    const segments=paths.map(path=>path.points.map(({lat,lon}):LatLngTuple=>[lat,lon]));
    routes.clearLayers();
    L.polyline(segments,{...lineOptions,color:'#fff',weight:8}).addTo(routes);
    paths.forEach(({kind},i)=>{
     const segment=segments[i],color=routeColors[kind];
     if(segment.length===1)L.circleMarker(segment[0],{radius:3,color:'#fff',weight:1,fillColor:color,fillOpacity:1,interactive:false}).addTo(routes);
     else L.polyline(segment,{...lineOptions,color,weight:5}).addTo(routes);
    });
    return paths.some(p=>p.matched);
   };
   draw([]);
   // Fetch only after opening the map; the existing GPS display is immediate.
   if(points.some(p=>p.activity==='lift')){
    setLiftStatus('loading');
    void loadOsmLifts(points).then(ways=>{
     if(!disposed)setLiftStatus(ways.length&&draw(ways)?'matched':'unmatched');
    }).catch(()=>{if(!disposed)setLiftStatus('failed');});
   }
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
   {showMap?<div ref={container} className={view==='winter'?'session-route-map session-route-map-winter':'session-route-map'}
    role="region" aria-label="Zoombare GPS-route op OpenStreetMap"/>:fallback}
   {points.length>0&&<div className="session-route-layer-controls">
    <button type="button" aria-label={nextLabel} title={nextLabel} onClick={()=>{
     if(!showMap&&nextView==='map')setStatus('loading');
     setView(nextView);
    }}><span className="route-layer-icon" aria-hidden="true"/></button>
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
  {showMap&&status==='ready'&&liftStatus!=='idle'&&<p className="hint" role="status">{liftStatus==='matched'?'Liftlijnen uit OpenStreetMap · geschatte kaartweergave':liftStatus==='loading'?'Liftlijnen controleren…':liftStatus==='failed'?'Liftkaartgegevens niet beschikbaar · GPS-route getoond':'Geen zekere liftmatch · GPS-route getoond'}</p>}
 </>;
}
