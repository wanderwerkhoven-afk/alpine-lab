import type {SnowSnapshot} from '../weather/snow.ts';
export type Vec = {x:number|null; y:number|null; z:number|null};
export type Base = {sessionId:string; timestampMs:number; elapsedMs:number};
export type Motion = Base & {kind:'motion'; linear:Vec; gravity:Vec; rotation:{alpha:number|null;beta:number|null;gamma:number|null}; intervalMs:number|null; reportedIntervalRaw?:number|null; reportedIntervalUnit?:'ms'|'s'|'unknown'; deltaMs:number|null; gLoad:number|null; filteredG?:number|null; verticalMps2?:number|null; horizontalMps2?:number|null; phase?:'placement'|'calibration'|'tracking'|'unvalidated'};
export type Orientation = Base & {kind:'orientation'; alpha:number|null;beta:number|null;gamma:number|null;absolute:boolean|null};
export type Position = Base & {kind:'gps';latitude:number;longitude:number;accuracyM:number;altitudeM:number|null;altitudeAccuracyM:number|null;speedMps:number|null;headingDeg:number|null;fixTimestampMs:number;quality?:'accepted'|'stale'|'duplicate'|'out_of_order'|'poor_accuracy';fixAgeMs?:number;estimatedSpeedMps?:number|null;speedSource?:'system'|'position'|null};
export type Marker = Base & {kind:'marker';label:string};
export type Sample = Motion|Orientation|Position|Marker;
export type Session = {id:string;name?:string;startedAt:number;endedAt:number|null;status:'recording'|'paused'|'stopped'|'interrupted';motionEnabled:boolean;gpsEnabled:boolean;pocket?:boolean;placement?:'right-pocket-screen-in-upright';calibration?:Calibration;pauseReason?:string;pauseElapsedMs?:number;pauseNames?:Record<string,string>;hiddenPauseStarts?:number[];snowSnapshots?:Record<string,SnowSnapshot>};
export type SensorStatus = 'idle'|'waiting'|'active'|'denied'|'unavailable'|'error';

export type Calibration = {state:'failed';reason:string;sampleCount:number;elapsedMs:number}|{state:'complete';sampleCount:number;elapsedMs:number;windowStartMs?:number;windowEndMs?:number;gravity:{x:number;y:number;z:number};linearBias:{x:number;y:number;z:number};rotationBias:{alpha:number;beta:number;gamma:number};gMean:number;gStd:number;linearRms:number;gyroRms:number};
