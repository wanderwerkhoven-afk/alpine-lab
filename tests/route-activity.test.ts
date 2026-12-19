import {test} from 'node:test';
import assert from 'node:assert/strict';
import {activityPaths} from '../src/visualization/routeActivity.ts';
import type {RoutePoint} from '../src/analytics/session.ts';

test('straight lift gaps keep their green path beyond ordinary interpolation',()=>{
 const points:RoutePoint[]=[{lat:47,lon:13},{lat:47.001,lon:13,activity:'lift'},
  {lat:47.003,lon:13,breakBefore:true,liftGapCandidate:true},{lat:47.004,lon:13,activity:'lift'}];
 const bridge=()=>activityPaths(points).find(path=>path.estimated);
 assert.deepEqual(bridge(),{kind:'lift',indices:[1,2],estimated:true});
 points[3].lat=47.002;
 assert.equal(bridge(),undefined);
 points[3].lat=47.004;
 points[2].liftGapCandidate=false;
 assert.equal(bridge(),undefined);
});
