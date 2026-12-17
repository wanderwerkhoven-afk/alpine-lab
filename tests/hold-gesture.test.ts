import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HoldGesture,POCKET_UNLOCK_MS,POCKET_CONFIRM_MS} from '../src/interaction/holdGesture.ts';
test('taps and timers without a gesture never unlock',()=>{
 const g=new HoldGesture();assert.equal(g.release(1,3000,POCKET_UNLOCK_MS),false);
 g.begin(1,0,10,10);assert.equal(g.release(1,1999,POCKET_UNLOCK_MS,10,10),false);
 g.begin(1,2000,10,10);assert.equal(g.release(1,4000,POCKET_UNLOCK_MS,10,10),true);
 assert.equal(g.release(1,5000,POCKET_UNLOCK_MS,10,10),false);
});
test('swiping or cancellation cannot unlock even after long duration',()=>{
 const g=new HoldGesture();g.begin(1,0,20,20);assert.equal(g.move(1,40,20),false);
 assert.equal(g.release(1,2500,POCKET_UNLOCK_MS,20,20),false);
 g.begin(1,3000);g.cancel();assert.equal(g.release(1,6000,POCKET_UNLOCK_MS),false);
});
test('additional fingers invalidate hold; confirmation requires separate hold',()=>{
 const g=new HoldGesture();g.begin(1,0);assert.equal(g.begin(2,100),false);
 assert.equal(g.release(1,2500,POCKET_UNLOCK_MS),false);
 g.begin(1,3000);assert.equal(g.release(1,3500,POCKET_CONFIRM_MS),false);
 g.begin(1,4000);assert.equal(g.release(1,5000,POCKET_CONFIRM_MS),true);
});
