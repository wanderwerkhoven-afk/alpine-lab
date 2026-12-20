import test from 'node:test';
import assert from 'node:assert/strict';
import {activityDuration,activityFix,type ActivityFix} from '../src/analytics/activity.ts';
import {VelocityEngine} from '../src/physics/velocity.ts';
import type {Position} from '../src/sensors/types.ts';
const run={startMs:0,endMs:60000,distanceM:420,dropM:90,endReason:'session_end' as const};
const fixes=(slope:number,speed=7):ActivityFix[]=>Array.from({length:61},(_,i)=>({t:i*1000,speed:i>=20&&i<=40?null:speed,weakSpeed:i>=20&&i<=40?speed:null,altitude:1300+i*slope}));
test('moderate GPS error in a confirmed descending run recovers ski time',()=>{
 const a=activityDuration(fixes(-1.5),60000,[run]);assert.equal(a.skiMs,60000);
});
test('weak speed does not classify level or uphill segments as ski',()=>{
 for(const slope of [0,1.5]){const a=activityDuration(fixes(slope),60000,[run]);assert.ok(a.skiMs<60000);assert.ok(a.skiIntervals.every(i=>i.end<=20000||i.start>=40000));}
});
test('fallback cannot bridge missing GPS, or accept a run without descent support',()=>{
 const a=activityDuration(fixes(-1.5).filter(p=>p.t<25000||p.t>35000),60000,[run]);assert.ok(a.unknownMs>=12000);
 const b=activityDuration(fixes(-1.5),60000,[]);assert.ok(b.unknownMs>=20000);
});
test('moderate position accuracy supplies classification-only speed, not KPI speed',()=>{
 const p={kind:'gps',sessionId:'test',timestampMs:1000,elapsedMs:1000,latitude:47,longitude:13,accuracyM:22,altitudeM:1200,altitudeAccuracyM:3,speedMps:8,headingDeg:null,fixTimestampMs:1000,quality:'accepted'} satisfies Position;
 const f=activityFix(p,null,false);assert.equal(f.speed,null);assert.equal(f.weakSpeed,8);
 assert.equal(new VelocityEngine().update(p).reading,null);
});
