import test from 'node:test';
import assert from 'node:assert/strict';
import {collapseStationaryRoute,stopDuration} from '../src/visualization/stationaryRoute.ts';
import {smoothSkiPath,activityPaths} from '../src/visualization/routeActivity.ts';
import {activityDuration,type ActivityFix} from '../src/analytics/activity.ts';
import type {RoutePoint} from '../src/analytics/session.ts';
const route:RoutePoint[]=[{lat:47,lon:13,elapsedMs:0},{lat:47.0001,lon:13,elapsedMs:1000,activity:'ski'},
 ...Array.from({length:6},(_,i)=>({lat:47.0001+(i%2?.00007:-.00003),lon:13+(i%2?.00004:-.00004),elapsedMs:2000+i*1000})),
 {lat:47.00025,lon:13,elapsedMs:8000,activity:'ski'},{lat:47.00035,lon:13,elapsedMs:9000,activity:'ski'}];
const intervals=[{start:2000,end:7000}];
test('confirmed compact rest becomes one marker and a connected route without changing source',()=>{
 const original=JSON.stringify(route);const result=collapseStationaryRoute(route,intervals);
 assert.equal(result.markers.length,1);assert.equal(result.points.length,route.length-5);
 assert.equal(result.markers[0].end-result.markers[0].start,5000);
 assert.equal(result.points[2].stationary,true);assert.equal(result.points[3].activity,'ski');
 assert.equal(JSON.stringify(route),original);
 assert.equal(stopDuration(5000),'5s');
});
test('unclassified, short, dispersed or disconnected segments stay intact',()=>{
 assert.equal(collapseStationaryRoute(route,[]).points.length,route.length);
 assert.equal(collapseStationaryRoute(route,[{start:2000,end:4000}]).markers.length,0);
 const moved=route.map(p=>p.elapsedMs===4000?{...p,lat:47.002}:p);assert.equal(collapseStationaryRoute(moved,intervals).markers.length,0);
 const gap=route.map(p=>p.elapsedMs===4000?{...p,breakBefore:true}:p);assert.deepEqual(collapseStationaryRoute(gap,intervals).points,gap);
});
test('confirmed stillness intervals retain exactly the total classified stationary time',()=>{
 const fixes:ActivityFix[]=Array.from({length:25},(_,i)=>({t:i*1000,speed:0,altitude:1300}));
 const a=activityDuration(fixes,24000,[]);assert.ok(a.stillMs>0);
 assert.equal(a.stillIntervals.reduce((sum,p)=>sum+p.end-p.start,0),a.stillMs);
});
test('ski smoothing preserves a stationary anchor',()=>{
 const pts:RoutePoint[]=[{lat:47,lon:13},{lat:47.0001,lon:13.0001,stationary:true,activity:'ski'},{lat:47.0002,lon:13,activity:'ski'}];
 assert.ok(smoothSkiPath(pts).includes(pts[1]));
 assert.ok(activityPaths(pts).some(p=>p.kind==='ski'));
});
