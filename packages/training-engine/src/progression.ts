import {
  getSessionCompletionPercentage,
  progressionDecisionSchema,
  trainingLevelSchema,
  type ExercisePrescription,
  type GeneratedWorkout,
  type PainEvent,
  type ProgressionDecision,
  type ProgressionDecisionType,
  type TrainingLevel,
  type WorkoutSession
} from "@bellgrinda/domain";
import { increaseTarget, readTarget, scaleTarget, sessionFloor, workingTarget, writeTarget } from "./targets";

export const progressionEngineVersion = "1.1.0";

type ProgressionInput = {
  currentSession: WorkoutSession;
  recentSessions: WorkoutSession[];
  painEvents: PainEvent[];
  availableLoadsKg: number[];
  /** Overrides availableLoadsKg for exercises that use other equipment. */
  loadsForExercise?: (exerciseId: string) => number[];
  /** Earlier decisions, used to rotate progression and to scope evidence after a reintroduction. */
  decisionHistory?: ProgressionDecision[];
};

const repCeilings: Record<string, number> = {
  "goblet-squat": 15, "one-arm-row": 12, "push-up": 20, "kb-deadlift": 15,
  skipping: 80, "reverse-lunge": 10, "kb-swing": 15, "kb-clean": 8,
  "overhead-press": 8, "dead-bug": 12, "clean-press": 6, "glute-bridge": 15,
  "mini-complex": 5
};

const average = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
const baseExerciseId = (id: string) => id.replace(/-substitute$/, "");
const carriedCode = "ADJUSTMENT_CARRIED";
const workoutLevel = (workout: GeneratedWorkout) => trainingLevelSchema.options.find((level) => workout.reasonCodes.includes(`LEVEL_${level.toUpperCase()}`));
// Recovery, activation and trial sessions use their own targets, so they are not progression evidence.
const isOutsideProgression = (workout: GeneratedWorkout) => Boolean(workout.levelTrial) || workout.readiness.status === "red" || workout.reasonCodes.includes("FOOTBALL_ACTIVATION");

/** Pain substitutions replace the planned exercise mid-session; decisions belong to the original. */
function plannedExercise(exercise: ExercisePrescription, session: WorkoutSession, history: WorkoutSession[]): ExercisePrescription {
  const id = baseExerciseId(exercise.id);
  if (id === exercise.id) return exercise;
  return session.substitutions.find((item) => item.exerciseId === id)?.originalExercise
    ?? history.flatMap((item) => item.workout.exercises).find((item) => item.id === id)
    ?? { ...exercise, id };
}

function uniqueRecent(current: WorkoutSession, history: WorkoutSession[]) {
  return [...new Map([current, ...history].map((session) => [session.id, session])).values()]
    .filter((session) => ["completed", "partial"].includes(session.status))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

function makeDecision(session: WorkoutSession, exercise: ExercisePrescription | null, decision: ProgressionDecisionType, details: Omit<ProgressionDecision, "id" | "sessionId" | "scope" | "exerciseId" | "exerciseName" | "decision" | "createdAt" | "engineVersion">): ProgressionDecision {
  const exerciseId = exercise?.id ?? null;
  const level = workoutLevel(session.workout);
  return progressionDecisionSchema.parse({
    id: `${session.id}:${exerciseId ?? "session"}:${progressionEngineVersion}`,
    sessionId: session.id,
    scope: exercise ? "exercise" : "session",
    exerciseId,
    exerciseName: exercise?.name ?? null,
    decision,
    ...details,
    ...(level ? { trainingLevel: level } : {}),
    ...(exercise ? { baseLoadKg: exercise.plan ? exercise.plan.baseLoadKg : exercise.loadKg } : {}),
    createdAt: session.completedAt ?? session.updatedAt,
    engineVersion: progressionEngineVersion
  });
}

export function evaluateProgression({ currentSession, recentSessions, painEvents, availableLoadsKg, loadsForExercise, decisionHistory = [] }: ProgressionInput): ProgressionDecision[] {
  const history = uniqueRecent(currentSession, recentSessions);
  const recentThree = history.slice(0, 3);
  const highRpeSessions = recentThree.filter((session) => (session.rpe ?? 0) >= 8).length;
  const lowCompletionSessions = recentThree.filter((session) => getSessionCompletionPercentage(session) < 80).length;
  const yellowSessions = recentThree.filter((session) => session.workout.readiness.status === "yellow").length;
  const deload = recentThree.length >= 2 && highRpeSessions >= 2 && (lowCompletionSessions >= 1 || yellowSessions >= 2);

  const deloadDecision = deload ? makeDecision(currentSession, null, "deload", {
      previousPrescription: null, nextPrescription: null,
      metrics: { relevantExposures: recentThree.length, successfulExposures: 0, completionPercentage: Math.round(average(recentThree.map(getSessionCompletionPercentage)) ?? 0), averageRpe: average(recentThree.flatMap((session) => session.rpe === null ? [] : [session.rpe])), averageActualReps: null, mildPainEvents: 0, moderatePainEvents: 0, severePainEvents: 0 },
      plateauType: "recovery", reasonCodes: ["DELOAD_TRIGGERED", "RPE_TREND_HIGH", ...(lowCompletionSessions ? ["COMPLETION_DECLINING"] : ["YELLOW_READINESS_REPEATED"])],
      explanation: "Repeated high-effort sessions plus reduced completion or recovery signals triggered a one-week volume deload.", painOverride: false
    }) : null;
  const pastDecisions = decisionHistory.filter((item) => item.sessionId !== currentSession.id || item.decision === "reintroduce");
  const latestFor = (exerciseId: string, types: ProgressionDecisionType[]) => pastDecisions.filter((item) => item.exerciseId && baseExerciseId(item.exerciseId) === exerciseId && types.includes(item.decision)).map((item) => item.createdAt).sort().at(-1) ?? "";

  const decisions = currentSession.workout.exercises.map((performed) => {
    const exercise = plannedExercise(performed, currentSession, history);
    const reintroducedAt = latestFor(exercise.id, ["reintroduce"]);
    const allExposures = history.filter((session) => (session.id === currentSession.id || session.startedAt >= reintroducedAt) && session.workout.exercises.some((item) => baseExerciseId(item.id) === exercise.id));
    const exposures = allExposures.filter((session) => session.id === currentSession.id || (!isOutsideProgression(session.workout) && workoutLevel(session.workout) === workoutLevel(currentSession.workout))).slice(0, 4);
    const setLogs = exposures.flatMap((session) => (session.setLogs ?? []).filter((log) => baseExerciseId(log.exerciseId) === baseExerciseId(exercise.id)));
    const completedLogs = setLogs.filter((log) => log.status === "completed");
    const actualReps = completedLogs.flatMap((log) => log.actualReps === null ? [] : [log.actualReps]);
    const rpes = exposures.flatMap((session) => session.rpe === null ? [] : [session.rpe]);
    const exposureIds = new Set(allExposures.slice(0, 4).map((session) => session.id));
    const pains = painEvents.filter((event) => exposureIds.has(event.sessionId) && event.occurredAt >= reintroducedAt && baseExerciseId(event.exerciseId) === baseExerciseId(exercise.id));
    const mild = pains.filter((event) => event.severity === "mild").length;
    const moderate = pains.filter((event) => event.severity === "moderate").length;
    const severe = pains.filter((event) => event.severity === "severe").length;
    const plannedSets = exposures.reduce((sum, session) => sum + session.workout.rounds, 0);
    const completion = plannedSets ? Math.round((completedLogs.length / plannedSets) * 100) : 0;
    const successful = exposures.filter((session) => {
      const completedForExercise = (session.setLogs ?? []).filter((log) => baseExerciseId(log.exerciseId) === baseExerciseId(exercise.id) && log.status === "completed").length;
      return completedForExercise >= session.workout.rounds && (session.rpe === null || session.rpe <= 7);
    }).length;
    const avgRpe = average(rpes);
    const avgReps = average(actualReps);
    const metrics = { relevantExposures: exposures.length, successfulExposures: successful, completionPercentage: Math.min(100, completion), averageRpe: avgRpe, averageActualReps: avgReps, mildPainEvents: mild, moderatePainEvents: moderate, severePainEvents: severe };
    const target = workingTarget(exercise);
    const previousPrescription = { target, loadKg: exercise.loadKg };
    const reducedTarget = { target: scaleTarget(target, .8), loadKg: exercise.loadKg };
    const common = { previousPrescription, metrics, plateauType: null, painOverride: false };

    if (severe || moderate) return makeDecision(currentSession, exercise, "restrict", { ...common, nextPrescription: null, painOverride: true, reasonCodes: [severe ? "PAIN_SEVERE" : "PAIN_MODERATE", "PROGRESSION_BLOCKED"], explanation: `${exercise.name} is restricted because meaningful discomfort was reported. It is paused until you choose to retry it.` });
    if (mild >= 2) return makeDecision(currentSession, exercise, "regress", { ...common, nextPrescription: reducedTarget, painOverride: true, reasonCodes: ["PAIN_REPEATED", "REPS_REDUCED"], explanation: `Repeated mild discomfort blocks progression. ${exercise.name} will return with fewer reps.` });
    if (mild === 1) return makeDecision(currentSession, exercise, "hold", { ...common, nextPrescription: previousPrescription, painOverride: true, reasonCodes: ["PAIN_MONITORED"], explanation: `An isolated mild discomfort report keeps ${exercise.name} unchanged while it is monitored.` });

    const highRpe = rpes.slice(0, 3).filter((value) => value >= 8).length;
    const failedExposures = exposures.filter((session) => {
      const count = (session.setLogs ?? []).filter((log) => baseExerciseId(log.exerciseId) === baseExerciseId(exercise.id) && log.status === "completed").length;
      return count < session.workout.rounds;
    }).length;
    if (highRpe >= 2 || failedExposures >= 2) return makeDecision(currentSession, exercise, "regress", { ...common, nextPrescription: reducedTarget, plateauType: highRpe >= 2 ? "recovery" : "consistency", reasonCodes: [highRpe >= 2 ? "RPE_TOO_HIGH" : "REPEATED_REP_FAILURE", "REPS_REDUCED"], explanation: `${exercise.name} has been repeatedly too demanding or incomplete, so the next target is reduced conservatively.` });
    if (exposures.length >= 3 && actualReps.length >= 3 && Math.max(...actualReps) - Math.min(...actualReps) <= 1 && (avgRpe ?? 0) >= 7) return makeDecision(currentSession, exercise, "hold", { ...common, nextPrescription: previousPrescription, plateauType: "rep", reasonCodes: ["PLATEAU_DETECTED", "HOLD_FOR_REVIEW"], explanation: `${exercise.name} has shown no rep improvement across three exposures while effort remains high. Hold and review recovery before progressing.` });

    if (successful >= 2 && (avgRpe === null || avgRpe <= 6)) {
      const { low: currentTarget, high: currentHigh } = readTarget(target);
      const ceiling = repCeilings[baseExerciseId(exercise.id)] ?? currentTarget + 3;
      if ((avgReps ?? currentTarget) >= ceiling && exercise.loadKg !== null) {
        const heavier = [...new Set(loadsForExercise?.(exercise.id) ?? availableLoadsKg)].sort((a, b) => a - b).find((load) => load > exercise.loadKg!);
        if (heavier) return makeDecision(currentSession, exercise, "progress_load", { ...common, nextPrescription: { target: writeTarget(target, ceiling * .75, ceiling * .75 + currentHigh - currentTarget), loadKg: heavier }, reasonCodes: ["REP_TARGET_MASTERED", "LOAD_TRIAL_ELIGIBLE"], explanation: `${exercise.name} reached its rep ceiling with controlled effort. Test ${heavier} kg at a reduced target.` });
        return makeDecision(currentSession, exercise, "hold", { ...common, nextPrescription: previousPrescription, plateauType: "equipment", reasonCodes: ["REP_TARGET_MASTERED", "EQUIPMENT_LIMIT"], explanation: `${exercise.name} reached its current ceiling, but no approved heavier load is available. Hold while a variation strategy is reviewed.` });
      }
      if (currentTarget > 0 && currentTarget < ceiling) return makeDecision(currentSession, exercise, "progress_reps", { ...common, nextPrescription: { target: increaseTarget(target, exercise.category === "conditioning" ? 2 : 1, ceiling), loadKg: exercise.loadKg }, reasonCodes: ["STABLE_SUCCESS", "RPE_CONTROLLED", "REPS_INCREASED"], explanation: `${exercise.name} was completed successfully across at least two exposures with controlled effort. Add a small rep increase.` });
    }

    return makeDecision(currentSession, exercise, "hold", { ...common, nextPrescription: previousPrescription, reasonCodes: [exposures.length < 2 ? "MORE_DATA_REQUIRED" : "PRODUCTIVE_LOAD"], explanation: `${exercise.name} stays unchanged while BellGrinda gathers stable evidence for the next adjustment.` });
  });

  const restrictions = decisions.filter((item) => item.decision === "restrict");
  if (deloadDecision) return [deloadDecision, ...restrictions];
  if (isOutsideProgression(currentSession.workout)) return restrictions;

  const progressing = decisions.filter((item) => ["progress_reps", "progress_load", "progress_variation"].includes(item.decision));
  // A load trial goes first; otherwise advance whichever ready exercise has waited longest.
  const lastProgressed = (item: ProgressionDecision) => latestFor(item.exerciseId!, ["progress_reps", "progress_load", "progress_variation"]);
  const selected = progressing.find((item) => item.decision === "progress_load") ?? [...progressing].sort((a, b) => lastProgressed(a).localeCompare(lastProgressed(b)))[0];
  const adjustedIds = new Set(currentSession.workout.exercises.filter((item) => item.plan?.adjusted).map((item) => item.id));
  return decisions.map((item) => {
    const rotated: ProgressionDecision = progressing.includes(item) && item.id !== selected?.id ? { ...item, decision: "hold", nextPrescription: item.previousPrescription, reasonCodes: ["PROGRESSION_ROTATED"], explanation: `${item.exerciseName} is ready, but progression is rotated so only one major variable advances at a time.` } : item;
    // Holding an earned target must keep it, rather than fall back to the program template.
    return rotated.decision === "hold" && adjustedIds.has(item.exerciseId!) ? { ...rotated, reasonCodes: [...rotated.reasonCodes, carriedCode] } : rotated;
  });
}

/** Records the user's choice to retry a restricted movement, starting below the previous workload. */
export function createReintroductionDecision(restriction: ProgressionDecision, ownedLoadsKg: number[], now = new Date()): ProgressionDecision {
  if (restriction.decision !== "restrict" || !restriction.exerciseId || !restriction.previousPrescription) throw new Error("Only a restricted exercise can be reintroduced.");
  const { target, loadKg } = restriction.previousPrescription;
  const lighter = loadKg === null ? null : [...ownedLoadsKg].sort((a, b) => b - a).find((load) => load < loadKg) ?? loadKg;
  const exerciseId = baseExerciseId(restriction.exerciseId);
  return progressionDecisionSchema.parse({
    ...restriction,
    id: `${restriction.sessionId}:${exerciseId}:reintroduce:${now.toISOString()}`,
    exerciseId,
    decision: "reintroduce",
    nextPrescription: { target: scaleTarget(target, .6), loadKg: lighter },
    reasonCodes: ["REINTRODUCTION_STARTED"],
    explanation: `${restriction.exerciseName ?? "This movement"} is returning below its previous workload. Stop if discomfort comes back.`,
    painOverride: true,
    createdAt: now.toISOString(),
    engineVersion: progressionEngineVersion
  });
}

type Applicable = {
  decision: ProgressionDecision;
  /** Returning after a long gap, so the saved target is reduced. */
  eased: boolean;
  /** The decision comes from another level and only its earned weight applies. */
  loadOnly: boolean;
};

const dayMs = 24 * 60 * 60 * 1000;
const longBreakMs = 28 * dayMs;
const returnScale = .8;

/** True if training stopped for more than four weeks at any point since `from`. */
function hadLongBreak(from: string, sessionTimes: number[], now: number) {
  const start = new Date(from).getTime();
  const times = [start, ...sessionTimes.filter((time) => time > start && time <= now).sort((a, b) => a - b), now];
  return times.some((time, index) => index > 0 && time - times[index - 1]! > longBreakMs);
}

/**
 * Picks what applies to one exercise at a level. Pain state is shared by every level, rep targets belong to
 * the level they were earned at, and weight earned more recently elsewhere carries over.
 */
function selectApplicable(newestFirst: ProgressionDecision[], level: TrainingLevel | undefined, all: ProgressionDecision[], now: number): Applicable | undefined {
  const newest = newestFirst[0];
  if (!newest) return undefined;
  if (newest.decision === "restrict") return { decision: newest, eased: false, loadOnly: false };

  // Work from before a pain restriction is not restored. A cautious return applies until it has been trained successfully.
  const returnIndex = newestFirst.findIndex((item) => item.decision === "reintroduce");
  const usable = returnIndex < 0 ? newestFirst : newestFirst.slice(0, returnIndex);
  const recovered = returnIndex < 0 || usable.some((item) => !item.painOverride && item.metrics.successfulExposures >= 2);
  const atLevel = (item: ProgressionDecision) => !item.trainingLevel || !level || item.trainingLevel === level;
  const own = usable.find((item) => item.decision !== "restrict" && atLevel(item));
  if (!recovered) return { decision: own ?? newestFirst[returnIndex]!, eased: false, loadOnly: false };

  const times = (items: ProgressionDecision[]) => items.map((item) => new Date(item.createdAt).getTime());
  const latest = usable[0];
  if (latest && latest !== own && !latest.painOverride) {
    const earned = latest.nextPrescription?.loadKg ?? null;
    const base = latest.baseLoadKg ?? null;
    if (earned !== null && base !== null && earned > base && earned > (own?.nextPrescription?.loadKg ?? 0) && !hadLongBreak(latest.createdAt, times(all), now)) return { decision: latest, eased: false, loadOnly: true };
  }
  return own ? { decision: own, eased: hadLongBreak(own.createdAt, times(all.filter(atLevel)), now), loadOnly: false } : undefined;
}

/** Applies the user's saved decisions to a workout. Pass the full decision history, not only the latest entries. */
export function applyProgressionDecisions(workout: GeneratedWorkout, decisions: ProgressionDecision[], loadsForExercise?: (exerciseId: string) => number[]): GeneratedWorkout {
  const now = new Date(`${workout.date}T23:59:59.999Z`).getTime();
  const newestFirst = [...decisions].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const sessionDecision = newestFirst.find((decision) => decision.scope === "session");
  const decisionAge = sessionDecision ? now - new Date(sessionDecision.createdAt).getTime() : Number.POSITIVE_INFINITY;
  const deloading = !workout.levelTrial && sessionDecision?.decision === "deload" && decisionAge >= 0 && decisionAge <= 7 * dayMs;
  const level = workoutLevel(workout);
  const outsideProgression = isOutsideProgression(workout);
  const appliedCodes = new Set<string>(deloading ? sessionDecision!.reasonCodes : []);
  let paused = false;
  let exercises = workout.exercises.flatMap((exercise): ExercisePrescription[] => {
    const applicable = selectApplicable(newestFirst.filter((item) => item.scope === "exercise" && item.exerciseId && baseExerciseId(item.exerciseId) === exercise.id), level, newestFirst, now);
    const decision = applicable?.decision;
    if (decision?.decision === "restrict") {
      paused = true;
      decision.reasonCodes.forEach((code) => appliedCodes.add(code));
      return [];
    }
    // Prefer the profile's load if the user changed it, or no longer owns the weight, since this decision.
    const savedLoad = decision?.nextPrescription?.loadKg ?? null;
    const loadUsable = savedLoad !== null && (!loadsForExercise || loadsForExercise(exercise.id).includes(savedLoad)) && (decision?.baseLoadKg === undefined || decision.baseLoadKg === exercise.loadKg);
    const adjusts = decision && (["regress", "progress_reps", "progress_load", "reintroduce"].includes(decision.decision) || (decision.decision === "hold" && decision.reasonCodes.includes(carriedCode)));
    const next = adjusts && (!applicable!.loadOnly || loadUsable) && (!outsideProgression || decision.decision === "reintroduce") ? decision.nextPrescription : null;
    const planScale = exercise.plan?.scale ?? 1;
    const scale = planScale * (deloading ? .75 : 1);
    if (!next && scale === planScale) return [exercise];

    const loadOnly = Boolean(next) && applicable!.loadOnly;
    const eased = Boolean(next) && applicable!.eased;
    const target = !next || loadOnly ? workingTarget(exercise) : eased ? scaleTarget(next.target, returnScale) : next.target;
    const todayTarget = scaleTarget(target, scale, sessionFloor);
    const note = !next || !decision ? null
      : loadOnly ? `You earned ${savedLoad} kg at another level. Start at the low end of the reps.`
        : eased ? "Your earlier target is reduced for your first session back after a long gap."
          : decision.decision === "hold" ? null : decision.explanation;
    if (next && decision && decision.decision !== "hold" && !loadOnly) decision.reasonCodes.forEach((code) => appliedCodes.add(code));
    if (loadOnly) appliedCodes.add("EARNED_LOAD_CARRIED");
    if (eased) appliedCodes.add("RETURN_EASED");
    return [{
      ...exercise,
      target: loadOnly ? writeTarget(todayTarget, readTarget(todayTarget).low) : todayTarget,
      loadKg: next && loadUsable ? savedLoad : exercise.loadKg,
      ...(note ? { note: `${exercise.note ? `${exercise.note} ` : ""}${note}` } : {}),
      plan: { target, scale, baseLoadKg: exercise.loadKg, adjusted: Boolean(next) }
    }];
  });
  if (exercises.length === 0) exercises = [{ id: "breathing", name: "Controlled breathing", category: "recovery", target: "2 minutes", loadKg: null, note: "All scheduled movements are currently restricted. Use a recovery session and reassess before returning." }];
  return {
    ...workout,
    exercises,
    rounds: deloading ? Math.max(1, workout.rounds - 2) : workout.rounds,
    estimatedMinutes: deloading ? Math.max(15, workout.estimatedMinutes - 10) : workout.estimatedMinutes,
    reasonCodes: [...workout.reasonCodes, ...appliedCodes, ...(paused ? ["MOVEMENT_PAUSED"] : []), ...(deloading ? ["DELOAD_ACTIVE"] : [])],
    engineVersion: `${workout.engineVersion}+progression-${progressionEngineVersion}`
  };
}
