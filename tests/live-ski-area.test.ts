import {test} from 'node:test';
import assert from 'node:assert/strict';
import {liveSkiArea} from '../src/weather/liveSkiArea.ts';

test('live location distinguishes the two Flachauwinkl valley stations',()=>{
 assert.equal(liveSkiArea(47.29443,13.39909,20),'Zauchensee-Flachauwinkl');
 assert.equal(liveSkiArea(47.29691,13.39209,20),'Shuttleberg Flachauwinkl–Kleinarl');
 assert.equal(liveSkiArea(47.28681,13.44176,30),'Zauchensee-Flachauwinkl');
});
test('ambiguous and remote fixes do not get a resort label',()=>{
 assert.equal(liveSkiArea(47.29567,13.39559,20),undefined);
 assert.equal(liveSkiArea(47.29443,13.39909,500),undefined);
 assert.equal(liveSkiArea(52.37,4.90,20),undefined);
});
test('the Preunegg Jet entrance is recognized as Reiteralm',()=>{
 assert.equal(liveSkiArea(47.374722,13.613561,25),'Reiteralm');
});
