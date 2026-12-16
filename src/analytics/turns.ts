import type { Position } from '../sensors/types.ts';
import { segmentDistance } from '../physics/metrics.ts';

export type GpsTurn = {
  direction: 'left' | 'right';
  startMs: number;
  endMs: number;
  courseChangeDeg: number;
};

type Leg = { startMs: number; endMs: number; course: number };

const MAX_FIX_GAP_MS = 3500;
const MIN_SPEED_MPS = 3;
const MIN_STEP_DEG = 12;
const MIN_TURN_DEG = 30;

function legBetween(from: Position, to: Position): Leg | null {
  const dt = to.fixTimestampMs - from.fixTimestampMs;
  const distance = segmentDistance(from, to);
  if (!Number.isFinite(dt) || dt <= 0 || dt > MAX_FIX_GAP_MS ||
      to.elapsedMs <= from.elapsedMs || to.elapsedMs - from.elapsedMs > MAX_FIX_GAP_MS ||
      distance === null || !Number.isFinite(distance) ||
      ![from.accuracyM, to.accuracyM].every(a => Number.isFinite(a) && a >= 0 && a <= 12) ||
      distance < Math.max(5, Math.hypot(from.accuracyM, to.accuracyM)) ||
      distance / (dt / 1000) < MIN_SPEED_MPS) return null;

  const rad = Math.PI / 180;
  const north = to.latitude - from.latitude;
  const east = (((to.longitude - from.longitude + 540) % 360) - 180) *
    Math.cos((from.latitude + to.latitude) / 2 * rad);
  return { startMs: from.elapsedMs, endMs: to.elapsedMs, course: Math.atan2(east, north) / rad };
}

// Null entries delimit uninterrupted GPS stretches. An empty result with
// zero comparisons means there was insufficient GPS coverage to estimate turns.
export function detectGpsTurns(fixes: readonly (Position | null)[]) {
  const turns: GpsTurn[] = [];
  let comparisons = 0;
  let previousFix: Position | null = null;
  let previousLeg: Leg | null = null;
  const state: { active: GpsTurn | null } = { active: null };

  function finishTurn() {
    if (state.active && state.active.courseChangeDeg >= MIN_TURN_DEG) turns.push(state.active);
    state.active = null;
  }

  for (const fix of fixes) {
    const leg = previousFix && fix ? legBetween(previousFix, fix) : null;
    previousFix = fix;
    if (leg && previousLeg) {
      comparisons++;
      const delta = ((leg.course - previousLeg.course + 540) % 360) - 180;
      if (Math.abs(delta) < MIN_STEP_DEG || Math.abs(delta) >= 160) {
        finishTurn();
      } else {
        const direction = delta > 0 ? 'right' : 'left';
        const startMs = (previousLeg.startMs + previousLeg.endMs) / 2;
        const endMs = (leg.startMs + leg.endMs) / 2;
        if (state.active?.direction === direction) {
          state.active.endMs = endMs;
          state.active.courseChangeDeg += Math.abs(delta);
        } else {
          finishTurn();
          state.active = { direction, startMs, endMs, courseChangeDeg: Math.abs(delta) };
        }
      }
    } else {
      finishTurn();
    }
    previousLeg = leg;
  }
  finishTurn();
  return { turns, comparisons };
}
