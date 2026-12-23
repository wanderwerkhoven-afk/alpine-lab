import 'leaflet/dist/leaflet.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import {routeColors,smoothSkiPath} from '../visualization/routeActivity.ts';
import {liftDisplayPaths,type LiftWay} from '../visualization/liftMatching.ts';
import {loadOsmLifts,liftRegion} from '../visualization/osmLifts.ts';
import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import type {GeoJSONSource,Map as RouteMap,Popup as RoutePopup} from 'maplibre-gl';
import type {FeatureCollection,LineString,Point} from 'geojson';
import {collapseStationaryRoute,stopDuration,withoutInLiftStops} from '../visualization/stationaryRoute.ts';
import type {LiftInterval} from '../analytics/activity.ts';
import type {TurnFocus} from '../visualization/turnFocus.ts';
import type {RoutePoint} from '../analytics/session.ts';

function routeFeatures(paths:ReturnType<typeof liftDisplayPaths>){
 const data:FeatureCollection<LineString,{color:string;estimated:boolean}>={type:'FeatureCollection',features:paths.flatMap(path=>{
     const line=path.kind==='ski'?smoothSkiPath(path.points):path.points;
     const coords=line.map(({lat,lon})=>[lon,lat]);
     if(coords.length<2)return [];
     const geometry:LineString={type:'LineString',coordinates:coords};
     return [{type:'Feature',geometry,properties:{color:routeColors[path.kind],estimated:!!path.estimated}}];
    })};
 return data;
}

function livePosition(points:readonly RoutePoint[]):FeatureCollection<Point>{
 const last=points.at(-1);
 return {type:'FeatureCollection',features:last?[{type:'Feature',geometry:{type:'Point',coordinates:[last.lon,last.lat]},properties:{}}]:[]};
}

export function SessionRouteMap({points:rawPoints,stillIntervals,pauseIntervals,fallback,focus,onFocusClose,live=false}:{points:RoutePoint[];stillIntervals:LiftInterval[];pauseIntervals?: (LiftInterval&{open?:boolean})[];fallback:ReactNode;focus?:TurnFocus|null;onFocusClose?:()=>void;live?:boolean}){
 const {points,markers}=useMemo(()=>collapseStationaryRoute(rawPoints,stillIntervals,pauseIntervals),[rawPoints,stillIntervals,pauseIntervals]);
 const container=useRef<HTMLDivElement>(null);
 const viewport=useRef<HTMLDialogElement>(null);
 const [expanded,setExpanded]=useState(false);
 const [view,setView]=useState<'grid'|'map'|'winter'>('grid');
 const [liftStatus,setLiftStatus]=useState<'idle'|'loading'|'matched'|'unmatched'|'failed'>('idle');
 const [inferredLiftMs,setInferredLiftMs]=useState(0);
 const [status,setStatus]=useState<'loading'|'ready'|'failed'>('loading');
 const priorView=useRef<'grid'|'map'|'winter'>('grid');
 useEffect(()=>{
  if(!focus)return;
  const dialog=viewport.current;if(!dialog)return;
  if(!dialog.open){priorView.current=view;dialog.showModal();setExpanded(true);}
  if(view==='grid')setView('map');
  setStatus('loading');
 },[focus]);

 const failed=view!=='grid'&&status==='failed';
 const showMap=view!=='grid'&&!failed;
 const nextView=!showMap?'map':view==='map'?'winter':'grid';
 const nextLabel={map:'Gewone kaart tonen',winter:'Winterkaart tonen',grid:'Raster tonen'}[nextView];
 const mapRef=useRef<RouteMap|null>(null);
 const latest=useRef({points,markers,rawPoints});
 const hasPoints=points.length>0;
 const stablePoints=live?null:points,stableMarkers=live?null:markers,stableRawPoints=live?null:rawPoints;
 useEffect(()=>{
  latest.current={points,markers,rawPoints};
  if(live)mapRef.current?.getSource<GeoJSONSource>('live-position')?.setData(livePosition(points));
 },[live,points,markers,rawPoints]);
 const winterRef=useRef(false);
 useEffect(()=>{
  winterRef.current=view==='winter';
  const map=mapRef.current;
  if(map?.getLayer('basemap'))map.setPaintProperty('basemap','raster-saturation',winterRef.current?-1:0);
 },[view]);

 useEffect(()=>{
  if(!showMap||!hasPoints)return;
  const host=container.current;
  if(!host)return;
  let disposed=false;
  setLiftStatus('idle');setInferredLiftMs(0);
  let map:RouteMap|undefined;
  let stopPopup:RoutePopup|undefined;
  let liveTimer:number|undefined;
  const timer=window.setTimeout(()=>setStatus('failed'),15000);
  const observer=new ResizeObserver(()=>map?.resize());
  void import('maplibre-gl').then(M=>{
   if(disposed)return;
   const startingPoints=live?latest.current.points:points;
   const coordinates=startingPoints.map(({lat,lon}):[number,number]=>[lon,lat]);
   const bounds=new M.LngLatBounds(coordinates[0],coordinates[0]);
   for(const coordinate of coordinates)bounds.extend(coordinate);
   const focusBounds=focus?new M.LngLatBounds([focus.center.lon,focus.center.lat],[focus.center.lon,focus.center.lat]):null;
   if(focusBounds&&focus)for(const p of focus.path)focusBounds.extend([p.lon,p.lat]);
   const turnLine:FeatureCollection<LineString>={type:'FeatureCollection',features:focus&&focus.path.length>1?[{type:'Feature',geometry:{type:'LineString',coordinates:focus.path.map(p=>[p.lon,p.lat])},properties:{}}]:[]};
   const turnMark:FeatureCollection<Point>={type:'FeatureCollection',features:focus?[{type:'Feature',geometry:{type:'Point',coordinates:[focus.center.lon,focus.center.lat]},properties:{}}]:[]};
   const stops=(shown:typeof markers):FeatureCollection<Point,{duration:string;label:string}>=>({type:'FeatureCollection',features:shown.map(p=>({type:'Feature',geometry:{type:'Point',coordinates:[p.lon,p.lat]},properties:{duration:(p.kind==='station'?'≈ ':'')+stopDuration(p.durationMs??p.end-p.start),label:p.kind==='pause'?'Pauze':p.kind==='station'?'Liftstation':'Stilstand'}}))});
   const routes=(ways:readonly LiftWay[])=>{
    const current=live?latest.current:{points,markers,rawPoints};
    const paths=liftDisplayPaths(current.points,ways,current.rawPoints);
    const data=routeFeatures(paths);
    return {data,stops:stops(withoutInLiftStops(current.markers,current.rawPoints,paths.filter(p=>p.rideStart!==undefined&&p.rideEnd!==undefined))),matched:paths.some(path=>path.matched),inferredMs:paths.reduce((sum,p)=>sum+(p.inferredMs??0),0)};
   };
   const initialRoutes=routes([]);
   map=new M.Map({
    container:host,bounds:focusBounds??bounds,fitBoundsOptions:{padding:focus?65:24,maxZoom:focus?18:16},
    scrollZoom:false,dragRotate:false,touchZoomRotate:true,touchPitch:false,
    pitchWithRotate:false,renderWorldCopies:false,attributionControl:{compact:false},
    style:{version:8,sources:{
     osm:{type:'raster',tiles:['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],tileSize:256,maxzoom:19,
      attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'},
     route:{type:'geojson',data:initialRoutes.data,tolerance:.12},
     'live-position':{type:'geojson',data:livePosition(live?startingPoints:[])},
     stops:{type:'geojson',data:initialRoutes.stops},
     'turn-line':{type:'geojson',data:turnLine},'turn-marker':{type:'geojson',data:turnMark},
    },layers:[
     {id:'basemap',type:'raster',source:'osm',paint:{'raster-saturation':winterRef.current?-1:0}},
     {id:'route-outline',type:'line',source:'route',filter:['==',['get','estimated'],false],layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#fff','line-width':8}},
     {id:'route-color',type:'line',source:'route',filter:['==',['get','estimated'],false],layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':['get','color'],'line-width':5}},
     {id:'station-route-outline',type:'line',source:'route',filter:['==',['get','estimated'],true],layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#fff','line-width':6,'line-dasharray':[1.5,1.5]}},
     {id:'station-route-color',type:'line',source:'route',filter:['==',['get','estimated'],true],layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':['get','color'],'line-width':3.5,'line-dasharray':[2,2]}},
     {id:'stop-hit',type:'circle',source:'stops',paint:{'circle-radius':14,'circle-opacity':0}},
     {id:'stop-markers',type:'circle',source:'stops',paint:{'circle-radius':4.5,'circle-color':'#7d8b99','circle-stroke-width':1.5,'circle-stroke-color':'#fff'}},
     {id:'live-position',type:'circle',source:'live-position',paint:{'circle-radius':6,'circle-color':'#2580c3','circle-stroke-width':2,'circle-stroke-color':'#fff'}},
     {id:'turn-line-outline',type:'line',source:'turn-line',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#18252c','line-width':12}},
     {id:'turn-line-color',type:'line',source:'turn-line',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#ffae42','line-width':7}},
     {id:'turn-marker',type:'circle',source:'turn-marker',paint:{'circle-radius':8,'circle-color':'#ffae42','circle-stroke-color':'#18252c','circle-stroke-width':2.5}},
    ]},
   });
   mapRef.current=map;
   map.on('click','stop-hit',event=>{
    const f=event.features?.[0];if(!map||!f||f.geometry.type!=='Point')return;
    const [lon,lat]=f.geometry.coordinates;
    stopPopup?.remove();
    const card=document.createElement('div');card.className='route-stop-card';card.setAttribute('role','status');
    const icon=document.createElement('span');icon.className='route-stop-icon';icon.setAttribute('aria-hidden','true');
    const content=document.createElement('div');content.className='route-stop-copy';
    const label=document.createElement('span');label.className='route-stop-label';label.textContent=String(f.properties?.label??'Stilstand');
    const duration=document.createElement('strong');duration.className='route-stop-value';duration.textContent=String(f.properties?.duration??'').replace(/(\d)([ums])/g,'$1 $2');
    content.append(label,duration);
    const close=document.createElement('button');close.type='button';close.className='route-stop-close';close.setAttribute('aria-label','Notitie sluiten');
    const popup=new M.Popup({offset:12,closeButton:false,closeOnClick:true,focusAfterOpen:false,className:'alpine-stop-popup',maxWidth:'none'});
    close.addEventListener('click',event=>{event.stopPropagation();popup.remove();});
    card.append(icon,content,close);
    stopPopup=popup.setLngLat([lon,lat]).setDOMContent(card).addTo(map);
   });
   map.on('mouseenter','stop-hit',()=>{if(map)map.getCanvas().style.cursor='pointer'});
   map.on('mouseleave','stop-hit',()=>{if(map)map.getCanvas().style.cursor=''});
   map.addControl(new M.NavigationControl({visualizePitch:false}),'bottom-left');
   map.on('sourcedata',event=>{
    if(!disposed&&event.sourceId==='osm'&&event.tile?.state==='loaded'){
     window.clearTimeout(timer);setStatus('ready');
    }
   });
   map.once('load',()=>{
    if(disposed||!map)return;
    map.setPaintProperty('basemap','raster-saturation',winterRef.current?-1:0);

    let ways:LiftWay[]=[],region:string|null=null,requestedAt=0,pending=false;
    const apply=()=>{
     if(disposed||!map)return;
     const result=routes(ways);
     map.getSource<GeoJSONSource>('route')?.setData(result.data);
     map.getSource<GeoJSONSource>('stops')?.setData(result.stops);
     setInferredLiftMs(result.inferredMs);
     return result;
    };
    const refresh=()=>{
     if(disposed)return;
     const current=live?latest.current.rawPoints:rawPoints;
     const result=apply();
     if(ways.length)setLiftStatus(result?.matched?'matched':'unmatched');
     if(!current.some(p=>p.activity==='lift'||p.backgroundLiftFromMs!==undefined))return;
     const key=liftRegion(current);
     if(!key||pending||(region===key&&Date.now()-requestedAt<60000))return;
     // Keep the map and its camera mounted while live GPS points arrive.
     // Request only when the regional coverage changes or a retry is due.
     if(region===key&&ways.length)return;
     region=key;requestedAt=Date.now();pending=true;
     setLiftStatus('loading');
     void loadOsmLifts(current).then(found=>{
      if(disposed)return;
      ways=found;const corrected=apply();
      setLiftStatus(corrected?.matched?'matched':'unmatched');
     }).catch(()=>{if(!disposed)setLiftStatus('failed');}).finally(()=>{pending=false;});
     if(result?.matched)setLiftStatus('matched');
    };
    refresh();
    if(live)liveTimer=window.setInterval(refresh,5000);

   });
   observer.observe(host);
  }).catch(()=>{
   window.clearTimeout(timer);
   if(!disposed)setStatus('failed');
  });
  return()=>{
   disposed=true;
   window.clearTimeout(timer);
   if(liveTimer!==undefined)window.clearInterval(liveTimer);
   observer.disconnect();
   mapRef.current=null;
   stopPopup?.remove();
   map?.remove();
  };
 },[showMap,hasPoints,stablePoints,stableMarkers,stableRawPoints,focus,live]);
 return <>
  <dialog ref={viewport} className="session-route-viewport" aria-label={focus?'Bocht '+focus.number+' op de kaart':'GPS-route'}
   role={expanded?'dialog':'region'} onClose={()=>{setExpanded(false);if(focus){setView(priorView.current);setStatus('loading');onFocusClose?.();}}}>
   {showMap?<div ref={container} className="session-route-map"
    role="region" aria-label="Zoombare GPS-route op OpenStreetMap"/>:fallback}
   {focus&&<div className="route-turn-focus" role="status"><strong>Bocht {focus.number} · {focus.direction==='left'?'Links':'Rechts'}</strong><small>{failed?'Lokaal GPS-raster · geschatte locatie':'Geschatte GPS-locatie'}</small></div>}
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
   {markers.length>0&&<span><i className="route-stop-legend"/>{['Stilstand',...(markers.some(p=>p.kind==='pause')?['pauze']:[]),...(markers.some(p=>p.kind==='station')?['liftstation']:[])].join(' / ')}</span>}
  </div>}
  {showMap&&status==='ready'&&liftStatus!=='idle'&&<p className="hint" role="status">{liftStatus==='matched'?(inferredLiftMs>0?'Liftlijnen uit OpenStreetMap · '+stopDuration(inferredLiftMs)+' kaarttraject geschat (geen sensormeting)':'Liftlijnen uit OpenStreetMap · geschatte kaartweergave'):liftStatus==='loading'?'Liftlijnen controleren…':liftStatus==='failed'?'Liftkaartgegevens niet beschikbaar · GPS-route getoond'+(inferredLiftMs?' · '+stopDuration(inferredLiftMs)+' kaarttraject geschat':''):'Geen zekere liftmatch · GPS-route getoond'+(inferredLiftMs?' · '+stopDuration(inferredLiftMs)+' kaarttraject geschat':'')}</p>}
 </>;
}
