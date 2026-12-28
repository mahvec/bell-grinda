import { describe, expect, it } from "vitest";
import { createSession, type GeneratedWorkout, type PainEvent, type ProgressionDecision, type ReadinessInputSubmission, type UserProfile, type WorkoutSession } from "@bellgrinda/domain";
import { getOwnedLoadsForExercise } from "./exercise-mapping";
import { generateProgramWorkout } from "./programs";
import { applyProgressionDecisions, createReintroductionDecision, evaluateProgression } from "./progression";
import { classifyReadiness } from "./readiness";
import { increaseTarget, readTarget, scaleTarget } from "./targets";

const now = "2026-10-01T00:00:00.000Z";
const item = (equipmentType: "kettlebell" | "dumbbell", weightKg: number) => ({ id: `${equipmentType}-${weightKg}`, equipmentType, weightKg, quantity: 1, active: true, createdAt: now, updatedAt: now });
const makeProfile = (overrides: Partial<UserProfile> = {}): UserProfile => ({ id: "cycle", name: "Ada", trainingLevel: "novice", phase: 1, equipment: ["kettlebell_12"], equipmentItems: [item("kettlebell", 8), item("kettlebell", 12)], defaultKettlebellKg: 12, createdAt: now, ...overrides });
const ready: ReadinessInputSubmission = { energy: "high", sleep: "good", soreness: "none", pain: "none", football: "none" };
const monday = (week: number) => new Date(Date.UTC(2026, 10, 2 + week * 7, 12));

/** Drives the engine the way the app does, one Monday at a time. */
class Cycle {
  sessions: WorkoutSession[] = [];
  pains: PainEvent[] = [];
  decisions: ProgressionDecision[] = [];
  week = 0;
  constructor(public profile = makeProfile()) {}
  next(input = ready, date = monday(this.week)): GeneratedWorkout {
    return applyProgressionDecisions(generateProgramWorkout(date, classifyReadiness(input), this.profile), this.decisions, (id) => getOwnedLoadsForExercise(this.profile, id));
  }
  train({ rpe = 5, input = ready, pain, edit }: { rpe?: number; input?: ReadinessInputSubmission; pain?: string; edit?: (session: WorkoutSession) => void } = {}) {
    const date = monday(this.week);
    const workout = this.next(input);
    const session = createSession(workout, date);
    Object.assign(session, { status: "completed", rpe, completedAt: date.toISOString() });
    if (pain) this.pains.push({ id: `pain-${this.week}`, sessionId: session.id, exerciseId: pain, bodyLocation: "knee", severity: "moderate", source: "workout", round: 1, notes: "", occurredAt: date.toISOString() });
    edit?.(session);
    session.setLogs = session.workout.exercises.flatMap((exercise) => Array.from({ length: workout.rounds }, (_, round) => ({ exerciseId: exercise.id, exerciseName: exercise.name, round: round + 1, status: "completed" as const, plannedTarget: exercise.target, actualTarget: exercise.target, actualReps: readTarget(exercise.target).low, plannedLoadKg: exercise.loadKg, actualLoadKg: exercise.loadKg, recordedAt: date.toISOString() })));
    this.sessions.push(session);
    const made = evaluateProgression({ currentSession: session, recentSessions: this.sessions, painEvents: this.pains, availableLoadsKg: [8, 12], loadsForExercise: (id) => getOwnedLoadsForExercise(this.profile, id), decisionHistory: this.decisions });
    this.decisions.push(...made);
    this.week += 1;
    return { workout, decisions: made };
  }
  retry(exerciseId: string) {
    const restriction = [...this.decisions].reverse().find((decision) => decision.exerciseId === exerciseId && decision.decision === "restrict")!;
    this.decisions.push(createReintroductionDecision(restriction, [8, 12], new Date(monday(this.week).getTime() - 86_400_000)));
  }
}
const find = (workout: GeneratedWorkout, id: string) => workout.exercises.find((exercise) => exercise.id === id);

describe("targets", () => {
  it("moves and scales both ends of a range without inverting it", () => {
    expect(increaseTarget("10–12 reps", 1, 15)).toBe("11–13 reps");
    expect(increaseTarget("14–15 reps", 1, 15)).toBe("15 reps");
    expect(scaleTarget("10–12 per arm", .8)).toBe("8–10 per arm");
    expect(scaleTarget("Up to 20 clean reps", .8)).toBe("Up to 16 clean reps");
    expect(scaleTarget("3 per arm", .8, 3)).toBe("3 per arm");
  });
});

describe("training cycle", () => {
  it("rotates progression and keeps earned targets through holds", () => {
    const cycle = new Cycle();
    const progressed: string[] = [];
    let previous = new Map<string, number>();
    for (let week = 0; week < 8; week++) {
      const { workout, decisions } = cycle.train();
      const current = new Map(workout.exercises.map((exercise) => [exercise.id, readTarget(exercise.target).low]));
      for (const [id, reps] of current) expect(reps).toBeGreaterThanOrEqual(previous.get(id) ?? 0);
      previous = current;
      progressed.push(...decisions.filter((decision) => decision.decision === "progress_reps").map((decision) => decision.exerciseId!));
    }
    expect(new Set(progressed.slice(0, 5)).size).toBe(5);
  });

  it("never produces an inverted range for intermediate users", () => {
    const cycle = new Cycle(makeProfile({ trainingLevel: "intermediate" }));
    for (let week = 0; week < 40; week++) for (const exercise of cycle.train().workout.exercises) {
      const match = exercise.target.match(/(\d+)\s*[–-]\s*(\d+)/);
      if (match) expect(Number(match[2])).toBeGreaterThan(Number(match[1]));
    }
  });

  it("pauses a painful movement until the user retries it, then returns it below the previous workload", () => {
    const cycle = new Cycle();
    cycle.train({ pain: "goblet-squat" });
    for (let week = 0; week < 3; week++) expect(find(cycle.train().workout, "goblet-squat")).toBeUndefined();
    cycle.retry("goblet-squat");
    expect(find(cycle.next(), "goblet-squat")).toMatchObject({ target: "6 reps", loadKg: 8 });
    cycle.train();
    expect(find(cycle.next(), "goblet-squat")).toMatchObject({ target: "6 reps", loadKg: 8 });
    for (let week = 0; week < 6; week++) cycle.train();
    expect(readTarget(find(cycle.next(), "goblet-squat")!.target).low).toBeGreaterThan(6);
  });

  it("pauses a movement again if pain returns after reintroduction", () => {
    const cycle = new Cycle();
    cycle.train({ pain: "goblet-squat" });
    cycle.retry("goblet-squat");
    cycle.train({ pain: "goblet-squat" });
    expect(find(cycle.next(), "goblet-squat")).toBeUndefined();
  });

  it("restricts the original movement when it was substituted mid-session", () => {
    const cycle = new Cycle();
    cycle.train({ pain: "goblet-squat", edit: (session) => {
      const original = session.workout.exercises[0]!;
      session.substitutions = [{ exerciseId: original.id, substituteName: "Glute bridge", originalExercise: original, reason: "pain", round: 1, occurredAt: session.startedAt }];
      session.workout = { ...session.workout, exercises: [{ ...original, id: "goblet-squat-substitute", name: "Glute bridge", target: "8 controlled reps", loadKg: null }, ...session.workout.exercises.slice(1)] };
    } });
    expect(cycle.decisions.find((decision) => decision.decision === "restrict")).toMatchObject({ exerciseId: "goblet-squat", exerciseName: "Goblet squat", previousPrescription: { target: "10 reps", loadKg: 12 } });
    expect(find(cycle.next(), "goblet-squat")).toBeUndefined();
  });

  it("keeps pain restrictions during a deload", () => {
    const cycle = new Cycle();
    const tired = { ...ready, sleep: "poor" as const };
    cycle.train({ rpe: 9, input: tired });
    const { decisions } = cycle.train({ rpe: 9, input: tired, pain: "goblet-squat" });
    expect(decisions.map((decision) => decision.decision)).toEqual(["deload", "restrict"]);
    const workout = cycle.next(ready, new Date(monday(1).getTime() + 3 * 86_400_000));
    expect(workout.reasonCodes).toContain("DELOAD_ACTIVE");
    expect(find(cycle.next(), "goblet-squat")).toBeUndefined();
  });

  it("does not let a recovery session overwrite an earned target", () => {
    const cycle = new Cycle();
    for (let week = 0; week < 6; week++) cycle.train();
    const before = find(cycle.next(), "dead-bug")!.target;
    expect(readTarget(before).low).toBeGreaterThan(8);
    cycle.train({ input: { ...ready, soreness: "severe" } });
    expect(find(cycle.next(), "dead-bug")!.target).toBe(before);
  });

  it("respects a working load the user changes later", () => {
    const cycle = new Cycle();
    for (let week = 0; week < 3; week++) cycle.train();
    cycle.profile = { ...cycle.profile, exerciseWorkingLoadsKg: { "goblet-squat": 8 } };
    expect(find(cycle.next(), "goblet-squat")?.loadKg).toBe(8);
  });

  it("keeps the approved dumbbell load for dumbbell-only movements", () => {
    const profile = makeProfile({ trainingLevel: "advanced_novice", phase: 2, equipmentItems: [item("dumbbell", 10)], exerciseWorkingLoadsKg: { "zottman-curl": 10, "kb-biceps-curl": 10 } });
    const workout = generateProgramWorkout(new Date("2026-12-02T12:00:00.000Z"), classifyReadiness(ready), profile);
    expect(find(workout, "zottman-curl")?.loadKg).toBe(10);
  });
});

describe("changing training level", () => {
  it("starts from the new level's targets and evidence", () => {
    const cycle = new Cycle();
    for (let week = 0; week < 6; week++) cycle.train();
    cycle.profile = { ...cycle.profile, trainingLevel: "intermediate" };
    const template = generateProgramWorkout(monday(cycle.week), classifyReadiness(ready), cycle.profile);
    const { workout, decisions } = cycle.train();
    expect(workout.exercises.map((exercise) => exercise.target)).toEqual(template.exercises.map((exercise) => exercise.target));
    expect(decisions.every((decision) => decision.decision === "hold")).toBe(true);
  });

  const at = (cycle: Cycle, trainingLevel: UserProfile["trainingLevel"]) => { cycle.profile = { ...cycle.profile, trainingLevel }; };
  const reps = (cycle: Cycle, id = "goblet-squat") => readTarget(find(cycle.next(), id)!.target).low;

  it("restores a level's rep targets after training at another level", () => {
    const cycle = new Cycle();
    for (let week = 0; week < 8; week++) cycle.train();
    const before = cycle.next().exercises.map((exercise) => exercise.target);
    at(cycle, "intermediate");
    cycle.train(); cycle.train();
    at(cycle, "novice");
    expect(cycle.next().exercises.map((exercise) => exercise.target)).toEqual(before);
  });

  it("eases restored targets once after more than four weeks away, then builds again", () => {
    const cycle = new Cycle();
    for (let week = 0; week < 8; week++) cycle.train();
    const before = reps(cycle);
    at(cycle, "intermediate");
    for (let week = 0; week < 5; week++) cycle.train();
    at(cycle, "novice");
    const eased = Math.round(before * .8);
    expect(cycle.next().reasonCodes).toContain("RETURN_EASED");
    expect(reps(cycle)).toBe(eased);
    cycle.train();
    expect(cycle.next().reasonCodes).not.toContain("RETURN_EASED");
    expect(reps(cycle)).toBeGreaterThanOrEqual(eased);
  });

  const heavier = () => {
    const cycle = new Cycle(makeProfile({ equipmentItems: [item("kettlebell", 8), item("kettlebell", 12), item("kettlebell", 16)] }));
    const workout = cycle.train().workout;
    const base = cycle.decisions.find((decision) => decision.exerciseId === "goblet-squat")!;
    cycle.decisions.push({ ...base, id: "earned", decision: "progress_load", nextPrescription: { target: "11 reps", loadKg: 16 }, reasonCodes: ["LOAD_TRIAL_ELIGIBLE"], createdAt: new Date(monday(0).getTime() + 1000).toISOString() });
    expect(find(workout, "goblet-squat")?.loadKg).toBe(12);
    return cycle;
  };

  it("carries an earned weight to the new level at the low end of its reps", () => {
    const cycle = heavier();
    at(cycle, "intermediate");
    expect(find(cycle.next(), "goblet-squat")).toMatchObject({ target: "10 reps", loadKg: 16 });
    expect(find(cycle.next(), "one-arm-row")?.loadKg).toBe(12);
    cycle.train();
    expect(find(cycle.next(), "goblet-squat")).toMatchObject({ target: "10–12 reps", loadKg: 16 });
  });

  it("does not carry a weight the user sold, replaced in Profile, or last used before a long break", () => {
    const sold = heavier();
    at(sold, "intermediate");
    sold.profile = { ...sold.profile, equipmentItems: [item("kettlebell", 8), item("kettlebell", 12)] };
    expect(find(sold.next(), "goblet-squat")).toMatchObject({ target: "10–12 reps", loadKg: 12 });
    const changed = heavier();
    at(changed, "intermediate");
    changed.profile = { ...changed.profile, exerciseWorkingLoadsKg: { "goblet-squat": 8 } };
    expect(find(changed.next(), "goblet-squat")?.loadKg).toBe(8);
    const away = heavier();
    at(away, "intermediate");
    away.week = 7;
    expect(find(away.next(), "goblet-squat")?.loadKg).toBe(12);
  });

  it("never restores or carries work from before a pain restriction", () => {
    const cycle = heavier();
    cycle.train({ pain: "goblet-squat" });
    cycle.retry("goblet-squat");
    at(cycle, "intermediate");
    const returning = find(cycle.next(), "goblet-squat")!;
    expect(returning.loadKg).toBe(12);
    expect(readTarget(returning.target).low).toBeLessThan(10);
  });

  it("keeps pain restrictions across levels", () => {
    const cycle = new Cycle();
    cycle.train({ pain: "goblet-squat" });
    cycle.profile = { ...cycle.profile, trainingLevel: "intermediate" };
    expect(find(cycle.next(), "goblet-squat")).toBeUndefined();
  });
});
