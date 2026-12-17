import {test} from 'node:test';
import assert from 'node:assert/strict';
import {timeAtPosition,nearestObservation,curveValue} from '../src/visualization/chartSelection.ts';
import {smoothCurve} from '../src/visualization/smoothCurve.ts';
import {speedProfile} from '../src/visualization/speedProfile.ts';

test('pointer position uses real plot bounds and clamps outside them',()=>{
 assert.equal(timeAtPosition(48,300,48,12,1000,9000),1000);
 assert.equal(timeAtPosition(168,300,48,12,1000,9000),5000);
 assert.equal(timeAtPosition(310,300,48,12,1000,9000),9000);
 assert.equal(timeAtPosition(-5,300,48,12,1000,9000),1000);
});
test('raw chart snaps to an actual observation and preserves measurement gaps',()=>{
 const points=[{t:0,y:1},{t:100,y:2},{t:9000,y:4,breakBefore:true}];
 assert.equal(nearestObservation(points,80)?.y,2);
 assert.equal(nearestObservation(points,5000,50),null);
 assert.equal(nearestObservation(points,8990,50)?.y,4);
 assert.equal(nearestObservation(points,9000)?.y,4);
 assert.equal(nearestObservation([],100),null);
 assert.equal(nearestObservation(points,10000),null);
 assert.equal(nearestObservation([{t:0,y:2},{t:9000,y:3}],5000,10,500),null);
});
test('readout follows the exact Bezier, including endpoints, without crossing gaps',()=>{
 const runs=smoothCurve([{t:0,y:0},{t:100,y:4},{t:200,y:4},{t:1000,y:9,breakBefore:true}]);
 const s=runs[0].segments[0];
 assert.equal(curveValue(runs,50),(s.from.y+3*s.c1.y+3*s.c2.y+s.to.y)/8);
 assert.equal(curveValue(runs,100),4);
 assert.equal(curveValue(runs,500),null);
 assert.equal(curveValue(runs,1000),9);
 assert.equal(curveValue(runs,-1),null);
});
test('estimated speed is continuous through a flagged gap without extrapolation',()=>{
 const p=speedProfile([{t:100,y:2},{t:10000,y:9,breakBefore:true}]);
 assert.ok(curveValue(p.runs,5000)!>2);
 assert.ok(curveValue(p.runs,5000)!<9);
 assert.equal(p.gaps.length,1);
 assert.equal(curveValue(p.runs,0),null);
 assert.equal(curveValue(p.runs,10001),null);
});
