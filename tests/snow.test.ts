import test from 'node:test';
import assert from 'node:assert/strict';
import {AREAS,weatherUrl} from '../src/weather/weather.ts';
import {snowLevel,forecastSnow24h,makeSnowModel,parseReport,snapshotFor,mergeSnowSnapshot} from '../src/weather/snow.ts';
const now=Date.parse('2026-12-19T10:30:00+01:00'),hour=Math.floor(now/3600000)*3600000;
const time=Array.from({length:48},(_,i)=>(hour+(i-23)*3600000)/1000);
const model={hourly:{time,temperature_2m:time.map(()=>-4),snow_depth:time.map(()=>.42),snowfall:time.map(()=>.25)}};
test('snow depth conversions and complete previous/next 24 hours',()=>{
 assert.deepEqual(snowLevel(model,now),{depthCm:42,fresh24hCm:6,depthTime:hour});
 assert.equal(forecastSnow24h(model,now),6);
});
test('missing hours are not treated as zero snowfall',()=>{
 const partial={hourly:{...model.hourly,snowfall:time.map((_,i)=>i===0?null:.25)}};
 assert.equal(snowLevel(partial,now).fresh24hCm,null);assert.equal(snowLevel(model,now+4*3600000).depthCm,42);
 assert.equal(snowLevel(model,now-30*3600000).depthCm,null);assert.equal(snowLevel({...model,hourly:{...model.hourly,snowfall:time.map(()=>0)}},now).fresh24hCm,0);
});
test('historical requests include antecedent snow data; forecast includes preceding day',()=>{
 const request={area:AREAS[0],start:now,end:now+3600000};
 const q=new URL(weatherUrl(request,now+7200000)).searchParams;
 assert.equal(q.get('start_date'),'2026-12-18');assert.match(q.get('hourly')??'',/snow_depth/);
 assert.equal(new URL(weatherUrl({area:AREAS[0]},now)).searchParams.get('past_days'),'1');
});
test('snapshot persists first model, accepts only matching reports, distinguishes unknown from zero',()=>{
 const a=AREAS[0],m=makeSnowModel({data:{valley:model,mountain:model},fetchedAt:now},now)!;
 const report=parseReport('2026-12-19',{valleyCm:'0',quality:'hard',openLifts:'3',totalLifts:'10'},now);
 assert.equal(report.valleyCm,0);assert.equal(report.mountainCm,null);
 assert.equal(snapshotFor(a,now,undefined,{...report,date:'2026-12-18'}),undefined);
 const first=snapshotFor(a,now,m)!;const changed=snapshotFor(a,now,{...m,fetchedAt:now+1},report)!;
 assert.equal(mergeSnowSnapshot(first,changed).model?.fetchedAt,now);
 assert.equal(mergeSnowSnapshot(first,changed).report?.quality,'hard');
 assert.throws(()=>parseReport('2026-12-19',{openLifts:'11',totalLifts:'10'},now));
});
