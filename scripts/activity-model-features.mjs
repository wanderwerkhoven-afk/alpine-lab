// Local developer tool. Input: normalized AnalysisSample JSONL (motion or
// 50-ms imu-bin records, GPS and markers), not the raw CSV format.
// Usage: node --experimental-strip-types scripts/activity-model-features.mjs in.jsonl out.json
import fs from 'node:fs';
import {analyzeSession} from '../src/analytics/session.ts';
const [input,output]=process.argv.slice(2);
if(!input||!output)throw Error('Provide input JSONL and output JSON paths');
const samples=fs.readFileSync(input,'utf8').trim().split('\n').map(JSON.parse);
const first=samples.find(s=>Number.isFinite(s.timestampMs));
if(!first)throw Error('No timestamped sample');
const startedAt=first.timestampMs-first.elapsedMs;
const status=samples.some(s=>s.kind==='marker'&&s.label==='stop')?'stopped':'interrupted';
const session={id:'offline-training',startedAt,status,pocket:true,gpsEnabled:true,motionEnabled:true,endedAt:null};
const a=analyzeSession(session,samples);
fs.writeFileSync(output,JSON.stringify({windows:a.activityModel?.windows.map(({start,end,features,baseline})=>({start,end,features,baseline}))??[],pauses:a.pauseIntervals}));
