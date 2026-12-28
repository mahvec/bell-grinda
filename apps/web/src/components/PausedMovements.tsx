import { useEffect, useState } from "react";
import type { ProgressionDecision } from "@bellgrinda/domain";
import { createReintroductionDecision, getOwnedLoadsForExercise } from "@bellgrinda/training-engine";
import { progressionDecisionRepository } from "../persistence/database";
import { useAppDispatch, useAppSelector } from "../state/hooks";
import { setPreparedWorkout } from "../state/store";

export function PausedMovements() {
  const profile = useAppSelector((state) => state.app.profile)!;
  const dispatch = useAppDispatch();
  const [paused, setPaused] = useState<ProgressionDecision[]>([]);
  const [message, setMessage] = useState("");
  const load = async () => setPaused((await progressionDecisionRepository.listLatestApplicable()).filter((item) => item.decision === "restrict"));
  useEffect(() => { void load(); }, []);
  const retry = async (restriction: ProgressionDecision) => {
    try {
      await progressionDecisionRepository.saveMany([createReintroductionDecision(restriction, getOwnedLoadsForExercise(profile, restriction.exerciseId!))]);
      dispatch(setPreparedWorkout(null));
      setMessage(`${restriction.exerciseName} will return with reduced work the next time your program includes it.`);
      await load();
    } catch {
      setMessage("That movement could not be brought back. Please try again.");
    }
  };
  if (!paused.length && !message) return null;
  return <section className="profile-section" id="paused-movements">
    <h2>Paused movements</h2>
    {paused.length ? <p>These were paused after you reported discomfort. Bring one back only if the discomfort is gone or clearly better. It returns with fewer reps, and with a lighter weight if you own one.</p> : null}
    {paused.map((item) => <div className="paused-movement" key={item.id}><strong>{item.exerciseName}</strong><button className="button secondary" type="button" aria-label={`Try ${item.exerciseName} again`} onClick={() => void retry(item)}>Try again</button></div>)}
    {message ? <p role="status">{message}</p> : null}
  </section>;
}
