import {test} from 'node:test';
import assert from 'node:assert/strict';
import {collapseLiftStationZones} from '../src/visualization/liftStations.ts';
import {collapseStationaryRoute} from '../src/visualization/stationaryRoute.ts';
import {liftDisplayPaths} from '../src/visualization/liftMatching.ts';
import {activityPaths} from '../src/visualization/routeActivity.ts';
import type {RoutePoint} from '../src/analytics/session.ts';
const scale=111195*Math.cos(47*Math.PI/180);
const point=(x:number,y:number,t:number,v:number|null,activity?:'ski'|'lift'):RoutePoint=>({lat:47+y/111195,lon:13+x/scale,elapsedMs:t*1000,reportedSpeedMps:v,gpsAccuracyM:5,activity});
const station=()=>{
 const ski=[point(-50,0,0,8,'ski'),point(-20,0,4,6,'ski'),point(-6,0,8,2,'ski')];
 const queue=Array.from({length:31},(_,i)=>point(Math.sin(i)*6,Math.cos(i)*5,9+i,i%7===0?null:.2));
 const board=point(4,8,40,0);
 const lift=Array.from({length:35},(_,i)=>point(5+i*4,8,41+i,4,'lift'));
 return [...ski,...queue,board,...lift];
};
test('slow station between ski and confirmed moving lift becomes one pin with two estimated connectors',()=>{
 const raw=station(),original=JSON.stringify(raw);
 const d=collapseStationaryRoute(raw,[{start:10000,end:20000},{start:27000,end:37000}]);
 assert.equal(d.markers.length,1);assert.equal(d.markers[0].kind,'station');
 assert.equal(d.markers[0].durationMs,32000);
 assert.equal(d.points.filter(p=>p.stationConnector).length,2);
 assert.deepEqual(d.points.slice(0,3),raw.slice(0,3));
 assert.deepEqual(d.points.slice(-35),raw.slice(-35));
 assert.equal(activityPaths(d.points).filter(p=>p.estimated).length,2);
 assert.equal(JSON.stringify(raw),original);
 const fallback=liftDisplayPaths(d.points,[]);
 assert.equal(fallback.filter(p=>p.estimated).length,2);
 assert.ok(fallback.some(p=>p.kind==='lift'&&!p.matched));
});
test('a confirmed mapped cable joins the station connector; ambiguous parallel lift stays unsnapped',()=>{
 const d=collapseLiftStationZones(station());
 const cable={id:1,points:[point(4,11,0,0),point(180,11,1,0)]};
 const paths=liftDisplayPaths(d.points,[cable]),lift=paths.find(p=>p.matched);
 assert.ok(lift);
 const connectors=paths.filter(p=>p.estimated);
 assert.deepEqual(connectors.at(-1)?.points.at(-1),lift.points[0]);
 const parallel={id:2,points:[point(4,5,0,0),point(180,5,1,0)]};
 assert.ok(!liftDisplayPaths(d.points,[cable,parallel]).some(p=>p.matched));
});
test('station detection never bridges hard breaks or removes fast skiing, lifts, or dispersed points',()=>{
 const raw=station();
 for(const patch of [{breakBefore:true},{reportedSpeedMps:7},{activity:'lift' as const},{lon:13.003}]){
  const p=raw.map((q,i)=>i===15?{...q,...patch}:q);
  const a=collapseLiftStationZones(p);
  assert.equal(a.markers.length,0);assert.deepEqual(a.points,p);
 }
 const noLift=raw.map(p=>p.activity==='lift'?{...p,activity:undefined}:p);
 assert.equal(collapseLiftStationZones(noLift).markers.length,0);
 const parked=raw.map(p=>p.activity==='lift'?{...p,reportedSpeedMps:0}:p);
 assert.equal(collapseLiftStationZones(parked).markers.length,0);
});
