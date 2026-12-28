import type { ExercisePrescription } from "@bellgrinda/domain";

// Matches the first count in a target, including ranges such as "10–12 reps".
const countPattern = /(\d+)(?:(\s*[–-]\s*)(\d+))?/;

export function readTarget(target: string) {
  const match = target.match(countPattern);
  const low = Number(match?.[1] ?? 0);
  return { low, high: match?.[3] ? Number(match[3]) : low };
}

export function writeTarget(target: string, low: number, high = low) {
  const nextLow = Math.max(1, Math.round(low));
  const nextHigh = Math.max(nextLow, Math.round(high));
  return target.replace(countPattern, (_match, _low, separator?: string) => nextHigh > nextLow ? `${nextLow}${separator ?? "–"}${nextHigh}` : String(nextLow));
}

/** Scales both ends of a target. Counts are never pushed below `floor` unless they already started there. */
export function scaleTarget(target: string, scale: number, floor = 1) {
  if (scale === 1) return target;
  const { low, high } = readTarget(target);
  const apply = (value: number) => Math.max(Math.min(floor, value), Math.round(value * scale));
  return writeTarget(target, apply(low), apply(high));
}

/** Moves a target up while keeping ranges ordered and closing them on the rep ceiling. */
export function increaseTarget(target: string, increment: number, ceiling: number) {
  const { low, high } = readTarget(target);
  return writeTarget(target, low + increment, Math.min(high + increment, Math.max(ceiling, high)));
}

/** The progression target, before same-day reductions are applied. */
export const workingTarget = (exercise: ExercisePrescription) => exercise.plan?.target ?? exercise.target;

export const sessionFloor = 3;
