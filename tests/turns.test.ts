import test from 'node:test';
import assert from 'node:assert/strict';
import { detectGpsTurns } from '../src/analytics/turns.ts';
import type { Position } from '../src/sensors/types.ts';

function route(courses: number[]): Position[] {
  let latitude = 47;
  let longitude = 13;
  return [0, ...courses].map((course, index) => {
    if (index) {
      latitude += Math.cos(course * Math.PI / 180) * 0.0001;
      longitude += Math.sin(course * Math.PI / 180) * 0.0001 / Math.cos(47 * Math.PI / 180);
    }
    const t = index * 1000;
    return {
      kind: 'gps', sessionId: 'test', elapsedMs: t, timestampMs: t, fixTimestampMs: t,
      latitude, longitude, accuracyM: 3, altitudeM: null, altitudeAccuracyM: null,
      speedMps: null, headingDeg: null,
    };
  });
}

test('groups right then left course changes across north into separate turns', () => {
  const { turns } = detectGpsTurns(route([340, 0, 20, 0, 340]));
  assert.deepEqual(turns.map(turn => turn.direction), ['right', 'left']);
  assert.deepEqual(turns.map(turn => Math.round(turn.courseChangeDeg)), [40, 40]);
  assert.deepEqual(turns.map(turn => turn.endMs - turn.startMs), [2000, 2000]);
});

test('rejects straight paths and breaks detection at pauses, weak fixes and GPS gaps', () => {
  assert.deepEqual(detectGpsTurns(route([0, 0, 0])), { turns: [], comparisons: 2 });
  const [a, b, c] = route([0, 45]);
  for (const fixes of [[a, b, null, c], [a, {...b, accuracyM: 20}, c],
    [a, b, {...c, elapsedMs: 6000, fixTimestampMs: 6000}]]) {
    assert.deepEqual(detectGpsTurns(fixes), { turns: [], comparisons: 0 });
  }
});
