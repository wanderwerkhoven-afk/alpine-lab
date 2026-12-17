import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PocketCalibration} from '../src/physics/pocketCalibration.ts';
import {analyzeSession} from '../src/analytics/session.ts';
import {G0} from '../src/physics/metrics.ts';
import type {Motion,Sample,Session} from '../src/sensors/types.ts';
const still=(t:number,overrides:Partial<Motion>={}):Motion=>({sessionId:'test',timestampMs:100000+t,elapsedMs:t,kind:'motion',gravity:{x:0,y:-G0,z:0},linear:{x:0,y:0,z:0},rotation:{alpha:0,beta:0,gamma:0},intervalMs:20,deltaMs:20,gLoad:1,...overrides});
const moving=(t:number)=>still(t,{linear:{x:3,y:0,z:0},rotation:{alpha:40,beta:0,gamma:0}});
function feed(c:PocketCalibration,from:number,to:number,make=still){
 let p=c.update(from);
 for(let t=from;t<=to;t+=20)p=c.update(t,make(t));
 return p;
}
test('placement grace cannot complete early even if held still; requires settle and full five-second window',()=>{
 const c=new PocketCalibration(0);
 assert.equal(feed(c,0,9980).phase,'placement');
 assert.equal(feed(c,10000,10980).phase,'waiting');
 assert.equal(feed(c,11000,15000).phase,'calibration');
 const result=feed(c,15020,16100).result;
 assert.equal(result?.state,'complete');if(result?.state==='complete'){assert.ok(result.windowEndMs!-result.windowStartMs!>=5000);assert.ok(result.windowStartMs!>=11000);}
});
test('late pocket insertion automatically waits and restarts without manual interaction',()=>{
 const c=new PocketCalibration(0);assert.equal(feed(c,0,22000,moving).phase,'waiting');
 assert.equal(feed(c,22020,25000).phase,'calibration');
 const reset=c.update(25020,moving(25020));assert.equal(reset.phase,'waiting');assert.ok(reset.resetReason);
 const p=feed(c,25040,32000);assert.equal(p.result?.state,'complete');
 if(p.result?.state==='complete')assert.ok(p.result.windowStartMs!>25020);
});
test('slow orientation drift and horizontal placement are not accepted',()=>{
 const c=new PocketCalibration(0);
 const horizontal=(t:number)=>still(t,{gravity:{x:G0,y:0,z:0}});
 assert.equal(feed(c,10000,14000,horizontal).phase,'waiting');
 feed(c,14020,16000);
 const drift=still(16020,{gravity:{x:G0*Math.sin(.25),y:-G0*Math.cos(.25),z:0}});
 assert.equal(c.update(16020,drift).phase,'waiting');
 assert.equal(feed(c,16040,22300).result?.state,'complete');
});
test('a screen-like gap or missing sensor prevents premature calibration; timer alone never completes',()=>{
 const c=new PocketCalibration(0);feed(c,10000,13000);
 assert.equal(c.update(17000).phase,'waiting');
 assert.equal(feed(c,17020,20000).phase,'calibration');
 const noGyro=still(20020,{rotation:{alpha:null,beta:null,gamma:null}});
 assert.equal(c.update(20020,noGyro).phase,'waiting');
 assert.equal(c.update(90000).result?.state,'failed');
 const noEvents=new PocketCalibration(0);
 assert.equal(noEvents.update(16000).phase,'waiting');assert.equal(noEvents.update(90000).result?.state,'failed');
});
test('noise comparable with observed pocket rest still passes; repeated timestamps cannot manufacture data',()=>{
 const c=new PocketCalibration(0);
 const noisy=(t:number)=>still(t,{linear:{x:.22*Math.sin(t),y:.18,z:0},rotation:{alpha:4*Math.sin(t),beta:3,gamma:0},gLoad:1});
 assert.equal(feed(c,10000,16200,noisy).result?.state,'complete');
 const duplicate=new PocketCalibration(0);for(let i=0;i<1000;i++)duplicate.update(10000,still(10000));
 assert.equal(duplicate.update(10000).phase,'waiting');
});
test('pocket session peak excludes placement, failed and interrupted intervals',()=>{
 const session:Session={id:'test',startedAt:100000,endedAt:120000,status:'stopped',motionEnabled:true,gpsEnabled:false,pocket:true};
 const marker=(t:number,label:string):Sample=>({kind:'marker',sessionId:'test',elapsedMs:t,timestampMs:100000+t,label});
 const data:Sample[]=[still(0,{phase:'placement',gLoad:7}),marker(1000,'calibration_complete'),still(1100,{phase:'tracking',gLoad:2}),marker(2000,'page_hidden'),still(2100,{phase:'tracking',gLoad:9}),still(2200,{phase:'unvalidated',gLoad:8}),marker(3000,'calibration_complete'),still(3100,{phase:'tracking',gLoad:3})];
 const a=analyzeSession(session,data);assert.equal(a.gMax,3);assert.equal(a.load.length,2);assert.equal(a.load[1].breakBefore,true);
});
