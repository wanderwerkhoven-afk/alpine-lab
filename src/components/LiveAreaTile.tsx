import type {Position} from '../sensors/types.ts';
import {useEffect,useRef,useState} from 'react';
import type {LatLngTuple,Map as LeafletMap} from 'leaflet';
import {liveSkiArea} from '../weather/liveSkiArea.ts';
import type {WeatherArea} from '../weather/weather.ts';

export function LiveAreaTile({area,allowLocation,recordingFix}:{area:WeatherArea;allowLocation:boolean;recordingFix?:Position|null}){
 const host=useRef<HTMLDivElement>(null);
 const mapRef=useRef<LeafletMap|null>(null);
 const latest=useRef<LatLngTuple|null>(null);
 const [position,setPosition]=useState<LatLngTuple|null>(null);
 const [nearbyArea,setNearbyArea]=useState<string>();
 const [tilesReady,setTilesReady]=useState(false);
 const [notice,setNotice]=useState('');
 const hasPosition=(allowLocation||recordingFix!==undefined)&&position!==null;

 useEffect(()=>{
  if(!allowLocation)return;
  if(!navigator.geolocation){setNotice('Locatie is niet beschikbaar op dit apparaat.');return;}
  let active=true;
  const id=navigator.geolocation.watchPosition(({coords})=>{
   if(!active)return;
   const next:LatLngTuple=[coords.latitude,coords.longitude];
   latest.current=next;
   setPosition(next);
   setNearbyArea(liveSkiArea(coords.latitude,coords.longitude,coords.accuracy));
   setNotice('');
  },error=>{
   if(!active)return;
   setNotice(error.code===1?'Locatietoegang is geweigerd.':'GPS-positie tijdelijk niet beschikbaar.');
   if(error.code===1){latest.current=null;setPosition(null);}
  },{maximumAge:5000,timeout:15000});
  return()=>{active=false;navigator.geolocation.clearWatch(id);latest.current=null;};
 },[allowLocation]);

 useEffect(()=>{
  if(allowLocation)return;
  const next:LatLngTuple|null=recordingFix?[recordingFix.latitude,recordingFix.longitude]:null;
  latest.current=next;
  setPosition(next);
  setNearbyArea(recordingFix?liveSkiArea(recordingFix.latitude,recordingFix.longitude,recordingFix.accuracyM):undefined);
  setNotice('');
 },[allowLocation,recordingFix]);

 useEffect(()=>{
  const element=host.current;
  if(!hasPosition||!element)return;
  let active=true;
  let map:LeafletMap|undefined;
  setTilesReady(false);
  void import('leaflet').then(L=>{
   if(!active||!latest.current)return;
   map=L.map(element,{zoomControl:false,attributionControl:false,dragging:false,touchZoom:false,
    scrollWheelZoom:false,doubleClickZoom:false,boxZoom:false,keyboard:false}).setView(latest.current,15);
   mapRef.current=map;
   L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
    maxZoom:19,referrerPolicy:'strict-origin-when-cross-origin',
   }).on('tileload',()=>{if(active)setTilesReady(true);})
    .addTo(map);
  }).catch(()=>{if(active)setTilesReady(false);});
  return()=>{active=false;mapRef.current=null;map?.remove();};
 },[hasPosition]);

 useEffect(()=>{
  if(hasPosition&&position)mapRef.current?.setView(position,15,{animate:false});
 },[hasPosition,position]);

 return <>
  <div className="start-area-summary">
   <div className="start-area-terrain" aria-hidden="true">
    {hasPosition&&<><div ref={host} className={'start-area-live-map'+(tilesReady?' ready':'')}/><i className="start-area-live-dot"/></>}
   </div>
   <div>
    {hasPosition&&<p className="start-area-here"><span aria-hidden="true"/>Je bent hier</p>}
    <h2>{hasPosition||recordingFix!==undefined?nearbyArea??'Live locatie':area.name}</h2>
    <p>{!hasPosition&&recordingFix!==undefined?'Wachten op GPS van de opname':hasPosition&&!nearbyArea?'Geen skigebied herkend':nearbyArea==='Reiteralm'?'Steiermark, Oostenrijk':'Salzburg, Oostenrijk'}</p>
   </div>
  </div>
  {hasPosition&&tilesReady&&<div className="start-area-location-actions">
   <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>
  </div>}
  {allowLocation&&<p className="hint start-area-location-status" role="status">{notice||
   (!hasPosition?'GPS-locatie ophalen…':hasPosition&&!tilesReady?'Kaartachtergrond nog niet beschikbaar.':'')}</p>}
 </>;
}
