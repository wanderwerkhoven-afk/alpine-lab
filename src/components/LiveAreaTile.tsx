import {useEffect,useRef,useState} from 'react';
import type {LatLngTuple,Map as LeafletMap} from 'leaflet';
import {liveSkiArea} from '../weather/liveSkiArea.ts';
import type {WeatherArea} from '../weather/weather.ts';

export function LiveAreaTile({area,allowLocation}:{area:WeatherArea;allowLocation:boolean}){
 const host=useRef<HTMLDivElement>(null);
 const mapRef=useRef<LeafletMap|null>(null);
 const latest=useRef<LatLngTuple|null>(null);
 const [enabled,setEnabled]=useState(false);
 const [position,setPosition]=useState<LatLngTuple|null>(null);
 const [nearbyArea,setNearbyArea]=useState<string>();
 const [tilesReady,setTilesReady]=useState(false);
 const [notice,setNotice]=useState('');
 const tracking=allowLocation&&enabled;
 const hasPosition=tracking&&position!==null;

 useEffect(()=>{
  if(!tracking)return;
  if(!navigator.geolocation){setNotice('Locatie is niet beschikbaar op dit apparaat.');setEnabled(false);return;}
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
   if(error.code===1)setEnabled(false);
  },{maximumAge:5000,timeout:15000});
  return()=>{active=false;navigator.geolocation.clearWatch(id);latest.current=null;};
 },[tracking]);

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

 const toggle=()=>{
  setNotice('');
  setPosition(null);
  setEnabled(!tracking);
 };
 return <>
  <div className="start-area-summary">
   <div className="start-area-terrain" aria-hidden="true">
    {hasPosition&&<><div ref={host} className={'start-area-live-map'+(tilesReady?' ready':'')}/><i className="start-area-live-dot"/></>}
   </div>
   <div>
    {hasPosition&&<p className="start-area-here"><span aria-hidden="true"/>Je bent hier</p>}
    <h2>{hasPosition?nearbyArea??'Live locatie':area.name}</h2>
    <p>{hasPosition&&!nearbyArea?'Geen skigebied herkend':'Salzburg, Oostenrijk'}</p>
   </div>
  </div>
  {(allowLocation||notice)&&<div className="start-area-location-actions">
   {allowLocation&&<button type="button" className="text-button" aria-pressed={tracking}
    onClick={toggle}>{tracking?'Live locatie stoppen':'Toon mijn locatie'}</button>}
   {hasPosition&&tilesReady&&<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a>}
  </div>}
  {allowLocation&&<p className="hint start-area-location-status" role="status">{notice||
   (tracking&&!hasPosition?'GPS-locatie ophalen…':hasPosition&&!tilesReady?'Kaartachtergrond nog niet beschikbaar.':'')}</p>}
 </>;
}
