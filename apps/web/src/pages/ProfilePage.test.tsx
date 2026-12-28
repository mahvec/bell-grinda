import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import type { ProgressionDecision, UserProfile } from "@bellgrinda/domain";
import { db, progressionDecisionRepository } from "../persistence/database";
import { setProfile, store } from "../state/store";
import { ProfilePage } from "./ProfilePage";

const profile: UserProfile = { id: "profile-user", name: "Ada", trainingLevel: "novice", phase: 1, equipment: ["kettlebell_12"], createdAt: "2026-10-01T00:00:00.000Z" };
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const open = async (value: UserProfile) => {
  await db.profiles.put(value);
  store.dispatch(setProfile(value));
  render(<Provider store={store}><MemoryRouter><ProfilePage /></MemoryRouter></Provider>);
};

describe("profile training controls", () => {
  beforeEach(async () => { await db.delete(); await db.open(); });

  it("offers every level, saves the choice, and then locks it", async () => {
    await open(profile);
    for (const name of ["Novice", "Advanced Novice", "Intermediate", "Advanced", "Grandmaster"]) expect(screen.getByRole("radio", { name })).toBeEnabled();
    fireEvent.click(screen.getByRole("radio", { name: "Advanced Novice" }));
    fireEvent.click(screen.getByRole("button", { name: "Save training level" }));
    expect(await screen.findByText(/you can change this again on/i)).toBeInTheDocument();
    expect(await db.profiles.get(profile.id)).toMatchObject({ trainingLevel: "advanced_novice", phase: 1, trainingLevelUpdatedAt: expect.any(String) });
    expect(await db.levelHistory.toArray()).toEqual([expect.objectContaining({ previousLevel: "novice", newLevel: "advanced_novice", progressionType: "manual" })]);
    expect(screen.getByRole("radio", { name: "Novice" })).toBeDisabled();
  });

  it("asks for confirmation before skipping a level", async () => {
    await open(profile);
    fireEvent.click(screen.getByRole("radio", { name: "Intermediate" }));
    fireEvent.click(screen.getByRole("button", { name: "Save training level" }));
    expect(screen.getByRole("dialog", { name: "Move from Novice to Intermediate?" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Keep Novice" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await db.profiles.get(profile.id)).toMatchObject({ trainingLevel: "novice" });
    fireEvent.click(screen.getByRole("button", { name: "Save training level" }));
    fireEvent.click(screen.getByRole("button", { name: "Move to Intermediate" }));
    expect(await screen.findByText(/you can change this again on/i)).toBeInTheDocument();
    expect(await db.profiles.get(profile.id)).toMatchObject({ trainingLevel: "intermediate" });
  });

  it("moves down several levels without a confirmation", async () => {
    await open({ ...profile, trainingLevel: "grandmaster" });
    fireEvent.click(screen.getByRole("radio", { name: "Novice" }));
    fireEvent.click(screen.getByRole("button", { name: "Save training level" }));
    expect(await screen.findByText(/you can change this again on/i)).toBeInTheDocument();
    expect(await db.profiles.get(profile.id)).toMatchObject({ trainingLevel: "novice" });
  });

  it("unlocks after a week", async () => {
    await open({ ...profile, trainingLevel: "advanced", trainingLevelUpdatedAt: daysAgo(8) });
    expect(screen.getByRole("radio", { name: "Advanced" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Novice" })).toBeEnabled();
  });

  it("lets the user bring back a paused movement", async () => {
    const restriction: ProgressionDecision = { id: "restriction", sessionId: "s", scope: "exercise", exerciseId: "goblet-squat", exerciseName: "Goblet squat", decision: "restrict", previousPrescription: { target: "10 reps", loadKg: 12 }, nextPrescription: null, metrics: { relevantExposures: 1, successfulExposures: 0, completionPercentage: 50, averageRpe: null, averageActualReps: null, mildPainEvents: 0, moderatePainEvents: 1, severePainEvents: 0 }, plateauType: null, reasonCodes: ["PAIN_MODERATE"], explanation: "Paused.", painOverride: true, createdAt: daysAgo(3), engineVersion: "1.0.0" };
    await progressionDecisionRepository.saveMany([restriction]);
    await open(profile);
    fireEvent.click(await screen.findByRole("button", { name: "Try Goblet squat again" }));
    expect(await screen.findByText(/will return with reduced work/i)).toBeInTheDocument();
    await waitFor(async () => expect((await progressionDecisionRepository.listLatestApplicable())[0]).toMatchObject({ decision: "reintroduce", nextPrescription: { target: "6 reps", loadKg: 12 } }));
  });
});
