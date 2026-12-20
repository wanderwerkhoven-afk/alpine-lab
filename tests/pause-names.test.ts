import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hidePause,pauseName,updatePauseNames,preservePauseNames,MAX_PAUSE_NAME_LENGTH} from '../src/storage/pauseNames.ts';
import {cacheRecord,matchesCache} from '../src/storage/analysisCache.ts';
import type {Session} from '../src/sensors/types.ts';
const session:Session={id:'test',startedAt:100,endedAt:300,status:'stopped',gpsEnabled:true,motionEnabled:true};
test('name overrides retain other pause names and match the exact pause start',()=>{
 const first=updatePauseNames(session,10.5,' Koffie ');
 const second=updatePauseNames({...session,pauseNames:first},20,'Lunch');
 assert.equal(pauseName(second,10.5,'Oude naam'),'Koffie');
 assert.equal(pauseName(second,20,undefined),'Lunch');
 assert.equal(pauseName(second,21,'Origineel'),'Origineel');
 assert.deepEqual(first,{'10.5':'Koffie'});
 assert.equal(session.pauseNames,undefined);
 const clear=updatePauseNames({...session,pauseNames:second},10.5,' ');
 assert.equal(pauseName(clear,10.5,'Oude naam'),'');
});
test('editing a pause is metadata-only: raw/cache identity is unchanged',()=>{
 const names=updatePauseNames(session,20,'x'.repeat(100));assert.equal(names['20'].length,MAX_PAUSE_NAME_LENGTH);
 const updated={...session,pauseNames:names};
 assert.equal(matchesCache(cacheRecord(session,100,{}),updated),true);
 assert.deepEqual(preservePauseNames({...session,status:'recording'},updated).pauseNames,names);
 assert.throws(()=>updatePauseNames({...session,status:'recording'},20,'new'));
 assert.throws(()=>updatePauseNames(session,NaN,'new'));
});
test('removing a pause from the overview survives session saves without changing analysis identity',()=>{
 const updated={...session,hiddenPauseStarts:hidePause(session,10.5)};
 assert.deepEqual(hidePause(updated,10.5),[10.5]);
 assert.deepEqual(hidePause(updated,20),[10.5,20]);
 assert.deepEqual(preservePauseNames({...session,status:'recording'},updated).hiddenPauseStarts,[10.5]);
 assert.equal(matchesCache(cacheRecord(session,100,{}),updated),true);
 assert.throws(()=>hidePause({...session,status:'recording'},20));
});
