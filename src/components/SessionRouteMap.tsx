import 'leaflet/dist/leaflet.css';
import 'maplibre-gl/dist/maplibre-gl.css';
import {routeColors} from '../visualization/routeActivity.ts';
import {liftDisplayPaths,type LiftWay} from '../visualization/liftMatching.ts';
import {loadOsmLifts} from '../visualization/osmLifts.ts';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import type {GeoJSONSource,Map as RouteMap} from 'maplibre-gl';
import type {FeatureCollection,Geometry} from 'geojson';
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
 const mapRef=useRef<RouteMap|null>(null);
 const winterRef=useRef(false);
 useEffect(()=>{
  winterRef.current=view==='winter';
  const map=mapRef.current;
  if(map?.getLayer('basemap'))map.setPaintProperty('basemap','raster-saturation',winterRef.current?-1:0);
 },[view]);

 useEffect(()=>{
  if(!showMap||!points.length)return;
  const host=container.current;
  if(!host)return;
  let disposed=false;
  setLiftStatus('idle');
  let map:RouteMap|undefined;
  const timer=window.setTimeout(()=>setStatus('failed'),15000);
  const observer=new ResizeObserver(()=>map?.resize());
  void import('maplibre-gl').then(M=>{
   if(disposed)return;
   const coordinates=points.map(({lat,lon}):[number,number]=>[lon,lat]);
   const bounds=new M.LngLatBounds(coordinates[0],coordinates[0]);
   for(const coordinate of coordinates)bounds.extend(coordinate);
   const routes=(ways:readonly LiftWay[])=>{
    const paths=liftDisplayPaths(points,ways);
    const data:FeatureCollection<Geometry,{color:string}>={type:'FeatureCollection',features:paths.flatMap(path=>{
     const coords=path.points.map(({lat,lon})=>[lon,lat]);
     if(!coords.length)return [];
     const geometry:Geometry=coords.length===1?{type:'Point',coordinates:coords[0]}:{type:'LineString',coordinates:coords};
     return [{type:'Feature',geometry,properties:{color:routeColors[path.kind]}}];
    })};
    return {data,matched:paths.some(path=>path.matched)};
   };
   map=new M.Map({
    container:host,bounds,fitBoundsOptions:{padding:24,maxZoom:16},
    scrollZoom:false,dragRotate:false,touchZoomRotate:true,touchPitch:false,
    pitchWithRotate:false,renderWorldCopies:false,attributionControl:{compact:false},
    style:{version:8,sources:{
     osm:{type:'raster',tiles:['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],tileSize:256,maxzoom:19,
      attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'},
     route:{type:'geojson',data:routes([]).data},
    },layers:[
     {id:'basemap',type:'raster',source:'osm',paint:{'raster-saturation':winterRef.current?-1:0}},
     {id:'route-outline',type:'line',source:'route',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#fff','line-width':8}},
     {id:'route-color',type:'line',source:'route',layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':['get','color'],'line-width':5}},
     {id:'route-points',type:'circle',source:'route',paint:{'circle-color':['get','color'],'circle-radius':3,'circle-stroke-width':1,'circle-stroke-color':'#fff'}},
    ]},
   });
   mapRef.current=map;
   map.addControl(new M.NavigationControl({visualizePitch:false}),'bottom-left');
   map.on('sourcedata',event=>{
    if(!disposed&&event.sourceId==='osm'&&event.tile?.state==='loaded'){
     window.clearTimeout(timer);setStatus('ready');
    }
   });
   map.once('load',()=>{
    if(disposed||!map)return;
    map.setPaintProperty('basemap','raster-saturation',winterRef.current?-1:0);
    if(!points.some(point=>point.activity==='lift'))return;
    setLiftStatus('loading');
    void loadOsmLifts(points).then(ways=>{
     if(disposed)return;
     const result=routes(ways);
     map?.getSource<GeoJSONSource>('route')?.setData(result.data);
     setLiftStatus(result.matched?'matched':'unmatched');
    }).catch(()=>{if(!disposed)setLiftStatus('failed');});
   });
   observer.observe(host);
  }).catch(()=>{
   window.clearTimeout(timer);
   if(!disposed)setStatus('failed');
  });
  return()=>{
   disposed=true;
   window.clearTimeout(timer);
   observer.disconnect();
   mapRef.current=null;
   map?.remove();
  };
 },[showMap,points]);
 return <>
  <dialog ref={viewport} className="session-route-viewport" aria-label="GPS-route"
   role={expanded?'dialog':'region'} onClose={()=>setExpanded(false)}>
   {showMap?<div ref={container} className="session-route-map"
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
