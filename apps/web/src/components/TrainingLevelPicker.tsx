import { useState } from "react";
import { TRAINING_LEVEL_LOCK_DAYS, changeTrainingLevel, getTrainingLevelUnlockDate, type TrainingLevel } from "@bellgrinda/domain";
import { levelHistoryRepository } from "../persistence/database";
import { useAppDispatch, useAppSelector } from "../state/hooks";
import { setPreparedWorkout, setProfile } from "../state/store";

const levels: { value: TrainingLevel; label: string; note: string }[] = [
  { value: "novice", label: "Novice", note: "Learn the core squat, pull, push, and hinge movements and build consistency." },
  { value: "advanced_novice", label: "Advanced Novice", note: "More volume, harder push-ups, more single-leg work, and simple complexes." },
  { value: "intermediate", label: "Intermediate", note: "Exercise-specific loads, single-side strength, complexes, and denser sessions." },
  { value: "advanced", label: "Advanced", note: "Heavy front-rack work, ballistic skill, and demanding complexes. Best with solid kettlebell technique." },
  { value: "grandmaster", label: "Grandmaster", note: "The highest level: heavy strength, power, and complex skill. Best with long training experience." }
];

export function TrainingLevelPicker() {
  const profile = useAppSelector((state) => state.app.profile)!;
  const dispatch = useAppDispatch();
  const [selected, setSelected] = useState(profile.trainingLevel);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const rank = (level: TrainingLevel) => levels.findIndex((item) => item.value === level);
  const labelFor = (level: TrainingLevel) => levels[rank(level)]!.label;
  const skipsLevels = rank(selected) - rank(profile.trainingLevel) > 1;
  const unlocksAt = getTrainingLevelUnlockDate(profile);
  const save = async () => {
    setConfirming(false);
    setSaving(true);
    setError("");
    try {
      const next = changeTrainingLevel(profile, selected);
      await levelHistoryRepository.recordChange(next, { id: crypto.randomUUID(), previousLevel: profile.trainingLevel, newLevel: selected, changedAt: next.trainingLevelUpdatedAt!, reviewId: null, recentAverageRpe: null, reason: "Chosen by the user in Profile.", progressionType: "manual" });
      dispatch(setProfile(next));
      // A workout prepared for the old level is stale, so the next check-in builds a new one.
      dispatch(setPreparedWorkout(null));
    } catch {
      setError("Your training level could not be saved. Please try again.");
    } finally {
      setSaving(false);
    }
  };
  return <section className="profile-section" id="training-level">
    <h2>Training level</h2>
    <p>Choose the program that matches your experience. Each level has its own exercises and targets. Recovery, pain, and football rules still come first.</p>
    <fieldset className="choice-group" disabled={Boolean(unlocksAt) || saving}>
      <legend className="visually-hidden">Training level</legend>
      <div className="segmented">{levels.map((level) => <label key={level.value}><input type="radio" name="training-level" value={level.value} checked={selected === level.value} onChange={() => setSelected(level.value)} /><span>{level.label}</span></label>)}</div>
    </fieldset>
    <p>{levels.find((level) => level.value === selected)!.note}</p>
    {unlocksAt
      ? <p role="status">You can change this again on {unlocksAt.toLocaleString("en", { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" })}.</p>
      : <><p>A new level starts at Phase 1 from your next check-in. After a change, your choice is fixed for {TRAINING_LEVEL_LOCK_DAYS} days.</p><button className="button secondary" type="button" disabled={saving || selected === profile.trainingLevel} onClick={() => skipsLevels ? setConfirming(true) : void save()}>{saving ? "Saving…" : "Save training level"}</button></>}
    {error ? <p className="form-error" role="alert">{error}</p> : null}
    {confirming ? <div className="modal-backdrop" role="presentation">
      <section className="safety-dialog" role="dialog" aria-modal="true" aria-labelledby="level-dialog-title" aria-describedby="level-dialog-text" onKeyDown={(event) => { if (event.key === "Escape") setConfirming(false); }}>
        <p className="kicker">Check before you jump</p>
        <h2 id="level-dialog-title">Move from {labelFor(profile.trainingLevel)} to {labelFor(selected)}?</h2>
        <p id="level-dialog-text">This skips at least one level. Higher levels use more technical lifts and more demanding sessions, so continue only if you already have the technique and experience. You will not be able to choose another level for {TRAINING_LEVEL_LOCK_DAYS} days.</p>
        <div className="safety-actions">
          <button className="button secondary" type="button" autoFocus onClick={() => setConfirming(false)}>Keep {labelFor(profile.trainingLevel)}</button>
          <button className="button primary" type="button" onClick={() => void save()}>Move to {labelFor(selected)}</button>
        </div>
      </section>
    </div> : null}
  </section>;
}
