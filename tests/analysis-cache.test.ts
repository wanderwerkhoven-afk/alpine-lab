import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cacheable,cacheRecord,matchesCache,summarizeAnalysis,thumbnailRoute,ANALYSIS_CACHE_VERSION} from '../src/storage/analysisCache.ts';
import {analyzeSession} from '../src/analytics/session.ts';
import type {Session} from '../src/sensors/types.ts';
const session:Session={id:'synthetic',startedAt:0,endedAt:1000,status:'stopped',motionEnabled:true,gpsEnabled:true,pocket:true};
test('finished cache stays valid when renamed, but not after reopening or algorithm change',()=>{
 const record=cacheRecord(session,0,{});
 assert.equal(matchesCache(record,session),true);
 assert.equal(matchesCache(record,{...session,name:'New name'}),true);
 assert.equal(matchesCache(record,{...session,endedAt:2000}),false);
 assert.equal(matchesCache(record,{...session,status:'recording'}),false);
 assert.equal(cacheable({...session,status:'paused'}),false);
 assert.equal(matchesCache({...record,version:ANALYSIS_CACHE_VERSION-1},session),false);
 assert.equal(matchesCache(record,{...session,pocket:false}),false);
});
test('thumbnail preserves actual points, endpoints, and route gaps',()=>{
 const points=Array.from({length:10000},(_,i)=>({lat:47+Math.sin(i/15)/100,lon:10+i/100000,breakBefore:i===5000||i===0}));
 const preview=thumbnailRoute(points);
 assert.ok(preview.length<=600);
 assert.deepEqual(preview[0],points[0]);assert.deepEqual(preview.at(-1),points.at(-1));
 assert.equal(preview.filter(p=>p.breakBefore).length,2);
 assert.ok(preview.some(p=>p.lat===points[5000].lat&&p.breakBefore));
});
test('summary reproduces measured KPIs and represents missing values as unavailable',()=>{
 const a=analyzeSession(session,[]);
 const summary=summarizeAnalysis(a);
 assert.equal(summary.distanceM,null);assert.equal(summary.speedMax,null);
 assert.equal(summary.turnCount,null);assert.deepEqual(summary.route,[]);
});
