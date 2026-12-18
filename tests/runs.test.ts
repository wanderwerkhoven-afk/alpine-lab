import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RunDetector} from '../src/analytics/runs.ts';
import {analyzeSession} from '../src/analytics/session.ts';
import type {Position,Sample,Session} from '../src/sensors/types.ts';

const fix=(sec:number,alt:number,dist:number,speed:number|null=8,other:Partial<Position>={}):Position=>({kind:'gps',sessionId:'test',timestampMs:1000+sec*1000,elapsedMs:sec*1000,fixTimestampMs:1000+sec*1000,latitude:47+dist/111195,longitude:10,accuracyM:3,altitudeM:alt,altitudeAccuracyM:5,speedMps:speed,headingDeg:null,quality:'accepted',...other});
function section(start:number,length:number,alt:number,rate:number,dist:number,speed:number):Position[]{
 return Array.from({length:length+1},(_,i)=>fix(start+i,alt+rate*i,dist+speed*i,speed));
}
const feed=(d:RunDetector,p:Position[])=>p.forEach(x=>d.update(x));
test('counts one run per substantial lift-like rise and the final run on a normal stop',()=>{
 const d=new RunDetector();feed(d,section(0,60,2200,-2,0,8));
 assert.equal(d.count,0);
 feed(d,section(61,65,2080,2,480,4));assert.equal(d.count,1);
 feed(d,section(127,60,2210,-2,740,8));assert.equal(d.count,1);
 d.finish(187000);assert.equal(d.count,2);assert.equal(d.result().runs[0].endReason,'ascent');assert.equal(d.result().runs[1].endReason,'session_end');
 assert.ok(d.result().runs.every(x=>x.distanceM>=150&&x.dropM>=40));
 d.finish(187000);assert.equal(d.count,2);
});
test('flat pause and minor uphill stretch do not split a descent',()=>{
 const d=new RunDetector();feed(d,section(0,35,2200,-2,0,8));
 feed(d,section(36,30,2130,0,280,0));assert.equal(d.count,0);
 feed(d,section(67,15,2130,1,280,4));assert.equal(d.count,0);
 feed(d,section(83,45,2145,-2,340,8));d.finish(128000);
 assert.equal(d.count,1);
});
test('rejects walking, altitude drift, short drops and missing height',()=>{
 for(const [rate,speed,length] of [[-2,1.3,70],[-.2,8,90],[-3,8,15]]){
  const d=new RunDetector();feed(d,section(0,length,2200,rate,0,speed));d.finish(length*1000);assert.ok(d.count===0||d.count===null);
 }
 const missing=new RunDetector();feed(missing,section(0,70,2200,-2,0,8).map(p=>({...p,altitudeAccuracyM:null})));missing.finish(70000);assert.equal(missing.count,null);
});
test('long gaps and interrupted sessions cannot complete an unconfirmed run',()=>{
 const d=new RunDetector();feed(d,section(0,60,2200,-2,0,8));
 feed(d,section(180,60,2080,2,480,4));d.finish(240000);
 assert.equal(d.count,0);assert.equal(d.result().incomplete,true);
 const session:Session={id:'test',startedAt:1000,endedAt:null,status:'interrupted',motionEnabled:true,gpsEnabled:true};
 const rows:Sample[]=section(0,60,2200,-2,0,8);
 assert.equal(analyzeSession(session,rows).runAnalysis.count,0);
 assert.equal(analyzeSession({...session,status:'stopped',endedAt:61000},rows).runAnalysis.count,1);
});
test('isolated inaccurate or duplicate positions cannot create a lift transition',()=>{
 const d=new RunDetector();feed(d,section(0,60,2200,-2,0,8));
 d.update(fix(60,2300,480,8,{quality:'duplicate'}));d.update(fix(61,2500,480,8,{altitudeAccuracyM:80}));
 feed(d,section(62,40,2080,0,480,0));assert.equal(d.count,0);
 d.finish(102000);assert.equal(d.count,1);
});

test('qualified descent survives short GPS outage near valley, then independently observed ascent',()=>{
 const d=new RunDetector();feed(d,section(0,60,2200,-2,0,8));
 feed(d,section(90,60,2080,2,480,4));d.finish(150000);
 assert.equal(d.count,1);assert.equal(d.result().runs[0].endReason,'ascent');assert.ok(d.result().incomplete);
 assert.ok(d.result().runs[0].distanceM<490);
});
test('pause then stop retains final descent but does not include pause time',()=>{
 const d=new RunDetector();feed(d,section(0,60,2200,-2,0,8));d.pause(61000);d.finish(360000);
 assert.equal(d.count,1);assert.ok(d.result().runs[0].endMs<=60000);
});
test('pause and resume at same altitude with further descending does not split a run',()=>{
 const d=new RunDetector();feed(d,section(0,60,2200,-2,0,8));d.pause(61000);d.resume();feed(d,section(360,60,2080,-2,480,8));d.finish(420000);
 assert.equal(d.count,1);assert.ok(d.result().runs[0].dropM>200);
});
test('paused preview includes provisional descent without mutating detector',()=>{
 const d=new RunDetector();feed(d,section(0,60,2200,-2,0,8));d.pause(61000);
 const p=d.preview(300000);assert.equal(p.count,1);assert.equal(p.runs[0].endReason,'preview');assert.equal(d.count,0);
 d.resume();feed(d,section(360,60,2080,-2,480,8));d.finish(420000);
 assert.equal(d.count,1);assert.equal(d.result().runs[0].endReason,'session_end');
});
test('paused session analysis ends at recorded pause marker and includes provisional descent',()=>{
 const session:Session={id:'test',startedAt:1000,endedAt:null,status:'paused',motionEnabled:true,gpsEnabled:true};
 const rows:Sample[]=[...section(0,60,2200,-2,0,8),{kind:'marker',sessionId:'test',elapsedMs:61000,timestampMs:62000,label:'pause'}];
 const a=analyzeSession(session,rows);assert.equal(a.elapsedMs,61000);assert.equal(a.runAnalysis.count,1);assert.equal(a.runAnalysis.runs[0].endReason,'preview');assert.equal(a.pausedMs,0);
});
