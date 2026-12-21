import {test} from 'node:test';
import assert from 'node:assert/strict';
import {turnMapFocus} from '../src/visualization/turnFocus.ts';
import type {RoutePoint} from '../src/analytics/session.ts';
const point=(i:number):RoutePoint=>({lat:47+i*.0001,lon:13+i*.00005,elapsedMs:i*1000,gpsAccuracyM:8,activity:'ski'});
const route=Array.from({length:31},(_,i)=>point(i));
test('focus selects the correct time and clips the highlighted route to the selected turn',()=>{
 const f=turnMapFocus(route,{startMs:2250,endMs:4750,direction:'left'},18)!;
 assert.equal(f.number,18);assert.equal(f.direction,'left');
 assert.ok(Math.abs(f.center.lat-47.00035)<1e-10);
 assert.ok(Math.abs(f.path[0].lat-47.000225)<1e-10);
 assert.ok(Math.abs(f.path.at(-1)!.lat-47.000475)<1e-10);
 assert.ok(f.context.length<route.length);
});
test('short IMU turn between regular fixes receives an estimated position',()=>{
 const f=turnMapFocus(route,{startMs:2200,endMs:2600,direction:'right'},1)!;
 assert.ok(Math.abs(f.center.lat-47.00024)<1e-10);
 assert.equal(f.path.length,2);
});
test('no lift, inaccurate position, distant fix or recording break can fabricate a turn location',()=>{
 const turn={startMs:2200,endMs:2600,direction:'right' as const};
 assert.equal(turnMapFocus(route.map(p=>({...p,activity:'lift'})),turn,1),null);
 assert.equal(turnMapFocus(route.map(p=>({...p,gpsAccuracyM:100})),turn,1),null);
 assert.equal(turnMapFocus([point(0),{...point(3),breakBefore:true}],turn,1),null);
 assert.equal(turnMapFocus([point(20)],turn,1),null);
});
test('one actual fix during a turn locates a marker but not a fabricated curve',()=>{
 const f=turnMapFocus([point(3)],{startMs:2500,endMs:3500,direction:'left'},7)!;
 assert.equal(f.center.lat,point(3).lat);assert.deepEqual(f.path,[]);
});
