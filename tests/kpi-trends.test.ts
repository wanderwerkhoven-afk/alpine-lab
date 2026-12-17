import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compactTrend,trendBars} from '../src/visualization/kpiTrends.ts';

test('time buckets retain gaps, maxima, and measured zero',()=>{
 const points=[{t:0,y:0},{t:100,y:2},{t:150,y:4},{t:900,y:3}];
 assert.deepEqual(trendBars(points,1000,4),[4,null,null,3]);
 assert.deepEqual(trendBars(points,1000,4,'sum'),[6,null,null,3]);
 assert.deepEqual(trendBars([{t:0,y:0}],1000,4),[0,null,null,null]);
});
test('compact trend retains extrema and boundaries within a time bucket',()=>{
 const points=[{t:0,y:2},{t:1,y:8},{t:2,y:1},{t:3,y:3},{t:4,y:4},{t:5,y:2,breakBefore:true},{t:6,y:3}];
 const result=compactTrend(points,100,1);
 assert.deepEqual(result.map(p=>p.t),[0,1,2,4,5,6]);
 assert.equal(result[4].breakBefore,true);
});
