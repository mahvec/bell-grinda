import { describe, expect, it } from "vitest";
import {
  DEFAULT_GOAL_PRIORITIES,
  changeTrainingLevel,
  createSession,
  getTrainingLevelUnlockDate,
  getGoalPriorities,
  getSessionCompletedSets,
  getSessionCompletionPercentage,
  getSessionSkippedSets,
  generatedWorkoutSchema,
  readinessInputSchema,
  userProfileSchema,
  userEquipmentSchema,
  workoutSessionSchema,
  type GeneratedWorkout,
  type UserProfile
} from "./index";

const workout: GeneratedWorkout = generatedWorkoutSchema.parse({
  id: "2026-10-19-novice",
  date: "2026-10-19",
  title: "Foundation strength",
  focus: "Hinge and carry",
  rounds: 3,
  estimatedMinutes: 28,
  readiness: {
    score: 82,
    status: "green",
    reasonCodes: ["ready"],
    guidance: "Train as planned."
  },
  exercises: [
    {
      id: "deadlift",
      name: "Kettlebell deadlift",
      category: "strength",
      target: "8 reps",
      loadKg: 12
    }
  ],
  reasonCodes: ["monday_template"],
  engineVersion: "novice-v1"
});

describe("domain contracts", () => {
  it("applies the body-recomposition priorities to legacy profiles without deleting profile data", () => {
    const legacyProfile: UserProfile = { id: "legacy", name: "Ada", trainingLevel: "novice", phase: 1, equipment: ["kettlebell_12"], createdAt: "2026-10-01" };
    expect(getGoalPriorities(legacyProfile)).toEqual(DEFAULT_GOAL_PRIORITIES);
    expect(legacyProfile).not.toHaveProperty("goalPriorities");
  });

  it("stores multiple kettlebell weights and quantities", () => {
    const items = [{ id: "12", equipmentType: "kettlebell", weightKg: 12, quantity: 2, active: true, createdAt: "2026-10-01", updatedAt: "2026-10-01" }, { id: "16", equipmentType: "kettlebell", weightKg: 16, quantity: 1, active: true, createdAt: "2026-10-01", updatedAt: "2026-10-01" }, { id: "20", equipmentType: "kettlebell", weightKg: 20, quantity: 1, active: true, createdAt: "2026-10-01", updatedAt: "2026-10-01" }];
    expect(items.map((item) => userEquipmentSchema.parse(item))).toHaveLength(3);
    expect(userEquipmentSchema.parse(items[0]).quantity).toBe(2);
  });
  it("supports future dumbbell and barbell equipment without changing existing profile fields", () => {
    const profile = userProfileSchema.parse({ id: "mixed-equipment", name: "Ada", trainingLevel: "novice", phase: 1, equipment: ["kettlebell_12", "dumbbell", "barbell"], equipmentItems: [{ id: "db-10", equipmentType: "dumbbell", weightKg: 10, quantity: 2, active: true, createdAt: "2026-10-01", updatedAt: "2026-10-01" }, { id: "bb-20", equipmentType: "barbell", weightKg: 20, quantity: 1, active: true, createdAt: "2026-10-01", updatedAt: "2026-10-01" }], defaultDumbbellKg: 10, defaultBarbellKg: 20, createdAt: "2026-10-01" });
    expect(profile.equipment).toEqual(expect.arrayContaining(["dumbbell", "barbell"]));
    expect(profile.defaultBarbellKg).toBe(20);
  });
  it("rejects incomplete readiness input", () => {
    expect(
      readinessInputSchema.safeParse({
        energy: "normal",
        sleep: "good",
        soreness: "none",
        pain: "none"
      }).success
    ).toBe(false);
  });

  it("creates a valid resumable workout session", () => {
    const session = createSession(workout, new Date("2026-10-19T06:00:00.000Z"));

    expect(workoutSessionSchema.safeParse(session).success).toBe(true);
    expect(session.status).toBe("active");
    expect(session.sessionSchemaVersion).toBe(2);
    expect(session.setLogs).toEqual([]);
    expect(session.exerciseLogs).toEqual([
      {
        exerciseId: "deadlift",
        completedRounds: 0,
        skipped: false,
        actualTarget: null
      }
    ]);
  });

  it("calculates completion from actual set records", () => {
    const session = createSession({ ...workout, rounds: 2 }, new Date("2026-10-19T06:00:00.000Z"));
    session.setLogs = [
      {
        exerciseId: "deadlift",
        exerciseName: "Kettlebell deadlift",
        round: 1,
        status: "completed",
        plannedTarget: "8 reps",
        actualTarget: "6 reps",
        actualReps: 6,
        plannedLoadKg: 12,
        actualLoadKg: 10,
        recordedAt: "2026-10-19T06:03:00.000Z"
      },
      {
        exerciseId: "deadlift",
        exerciseName: "Kettlebell deadlift",
        round: 2,
        status: "skipped",
        plannedTarget: "8 reps",
        actualTarget: null,
        actualReps: null,
        plannedLoadKg: 12,
        actualLoadKg: null,
        recordedAt: "2026-10-19T06:05:00.000Z"
      }
    ];

    expect(getSessionCompletedSets(session)).toBe(1);
    expect(getSessionSkippedSets(session)).toBe(1);
    expect(getSessionCompletionPercentage(session)).toBe(50);
  });
});

describe("training level selection", () => {
  const base: UserProfile = { id: "d", name: "Ada", trainingLevel: "novice", phase: 3, equipment: ["kettlebell_12"], createdAt: "2026-10-01T00:00:00.000Z" };
  const start = new Date("2026-12-01T10:00:00.000Z");

  it("allows the first change immediately, to any level, starting at phase 1", () => {
    expect(getTrainingLevelUnlockDate(base, start)).toBeNull();
    expect(userProfileSchema.parse(changeTrainingLevel(base, "advanced", start))).toMatchObject({ trainingLevel: "advanced", phase: 1, trainingLevelUpdatedAt: start.toISOString() });
  });

  it("locks for exactly seven days after a change", () => {
    const changed = changeTrainingLevel(base, "intermediate", start);
    expect(() => changeTrainingLevel(changed, "novice", new Date("2026-12-08T09:59:59.999Z"))).toThrow(/7 days/);
    expect(changeTrainingLevel(changed, "novice", new Date("2026-12-08T10:00:00.000Z")).trainingLevel).toBe("novice");
  });

  it("does not reset the phase or lock when the same level is saved", () => {
    expect(changeTrainingLevel(base, "novice", start)).toBe(base);
  });
});
