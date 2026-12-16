import {test} from 'node:test';
import assert from 'node:assert/strict';
import {G0,gLoad,haversine,sampleRate,segmentDistance} from '../src/physics/metrics.ts';
import {toCSV} from '../src/storage/export.ts';
test('stationary phone is 1 g independent of axis',()=>{assert.equal(gLoad({x:0,y:G0,z:0}),1);assert.equal(gLoad({x:G0,y:0,z:0}),1);});
test('vector norm and missing values',()=>{assert.ok(Math.abs(gLoad({x:G0,y:G0,z:0})!-Math.SQRT2)<1e-12);assert.equal(gLoad({x:0,y:null,z:0}),null);assert.equal(gLoad({x:0,y:NaN,z:0}),null);});
test('sampling rate excludes gaps and invalid intervals',()=>{assert.equal(sampleRate([20,20,2000,0]),50);assert.equal(sampleRate([]),null);});
test('GPS distance and quality gates',()=>{assert.equal(haversine({latitude:0,longitude:0},{latitude:0,longitude:0}),0);assert.ok(Math.abs(haversine({latitude:0,longitude:0},{latitude:0,longitude:1})-111195)<2);assert.equal(segmentDistance(null,{} as never),null);});
test('CSV preserves markers and empty values',()=>{const csv=toCSV([{kind:'marker',sessionId:'abc',elapsedMs:1,timestampMs:0,label:'page_hidden'}]);assert.match(csv,/page_hidden/);assert.match(csv,/1970-01-01T00:00:00.000Z/);});
