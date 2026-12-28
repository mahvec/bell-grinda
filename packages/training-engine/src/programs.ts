import { getAvailableKettlebellLoads, getGoalPriorities, type ExercisePrescription, type GeneratedWorkout, type ReadinessResult, type TrainingLevel, type UserProfile } from "@bellgrinda/domain";
import { getEligibleMappedExercises } from "./exercise-mapping";
import { scaleTarget, sessionFloor } from "./targets";

const lowerBodyExercises = ["goblet-squat", "front-rack-squat", "reverse-lunge", "loaded-reverse-lunge", "front-rack-lunge", "kb-swing"];

type Day = { title: string; focus: string; exercises: ExercisePrescription[] };
type Program = { label: string; version: string; rounds: number; estimatedMinutes: number; days: Record<number, Day> };

const exercise = (id: string, name: string, category: ExercisePrescription["category"], target: string, loadKg: number | null, note?: string, substitution?: string): ExercisePrescription => ({ id, name, category, target, loadKg, ...(note ? { note } : {}), ...(substitution ? { substitution } : {}) });
const target = (phase: number, phase1: string, phase2: string, phase3: string) => [phase1, phase2, phase3][Math.max(0, Math.min(2, phase - 1))]!;

const recovery = [
  exercise("breathing", "Controlled breathing", "recovery", "2 minutes", null),
  exercise("cat-cow", "Cat-cow", "recovery", "8 slow reps", null),
  exercise("glute-bridge", "Glute bridge", "recovery", "10 reps", null),
  exercise("dead-bug", "Dead bug", "core", "6 per side", null),
  exercise("easy-walk", "Easy walk", "recovery", "10 minutes", null)
];

const activation = [
  exercise("bodyweight-squat", "Bodyweight squat", "recovery", "8 controlled reps", null),
  exercise("reverse-lunge", "Reverse lunge", "recovery", "4 per leg", null),
  exercise("glute-bridge", "Glute bridge", "recovery", "8 reps", null),
  exercise("dead-bug", "Dead bug", "core", "6 per side", null),
  exercise("breathing", "Controlled breathing", "recovery", "90 seconds", null)
];

const novice = (load: number, phase: number): Program => ({
  label: "Novice", version: "novice-1.0.0", rounds: 5, estimatedMinutes: 40,
  days: {
    1: { title: "Foundation strength", focus: "Build reliable squat, pull, push, and hinge mechanics.", exercises: [exercise("goblet-squat", "Goblet squat", "strength", target(phase, "10 reps", "12 reps", "12 reps"), load), exercise("one-arm-row", "One-arm row", "pull", target(phase, "8 per arm", "9 per arm", "10 per arm"), load), exercise("push-up", "Push-up", "push", target(phase, "10 clean reps", "12 clean reps", "15 clean reps"), null), exercise("kb-deadlift", "Kettlebell deadlift", "strength", "12 reps", load), exercise("dead-bug", "Dead bug", "core", "8 per side", null)] },
    2: { title: "Hinge and conditioning", focus: "Learn repeatable kettlebell power without chasing fatigue.", exercises: [exercise("kb-swing", "Kettlebell swing", "power", target(phase, "8 reps", "10 reps", "12 reps"), load, "Stop if lower-back discomfort appears.", "Kettlebell deadlift"), exercise("kb-clean", "Kettlebell clean", "power", target(phase, "4 per arm", "5 per arm", "6 per arm"), load), exercise("push-up", "Push-up", "push", "10 clean reps", null), exercise("reverse-lunge", "Reverse lunge", "strength", "6 per leg", null), exercise("skipping", "Skipping rope", "conditioning", target(phase, "30 skips", "40 skips", "50 skips"), null)] },
    3: { title: "Upper-body foundation", focus: "Develop pressing, pulling, and trunk control.", exercises: [exercise("overhead-press", "One-arm overhead press", "push", target(phase, "4 per arm", "5 per arm", "6 per arm"), load), exercise("one-arm-row", "One-arm row", "pull", "8 per arm", load), exercise("push-up", "Push-up", "push", "Up to 15 clean reps", null), exercise("goblet-squat", "Goblet squat", "strength", "10 reps", load), exercise("dead-bug", "Dead bug", "core", "8 per side", null)] },
    4: { title: "Whole-body skill", focus: "Connect clean technique, pressing, and controlled conditioning.", exercises: [exercise("clean-press", "Clean and press", "power", target(phase, "3 per arm", "4 per arm", "5 per arm"), load), exercise("kb-swing", "Kettlebell swing", "power", "10 reps", load, "Stop if lower-back discomfort appears.", "Glute bridge"), exercise("push-up", "Push-up", "push", "12 clean reps", null), exercise("reverse-lunge", "Reverse lunge", "strength", "6 per leg", null), exercise("mini-complex", "Deadlift, clean, press complex", "conditioning", "3 cycles per side", load)] },
    5: { title: "Foundation hybrid", focus: "Finish the week with balanced full-body practice.", exercises: [exercise("goblet-squat", "Goblet squat", "strength", "10 reps", load), exercise("one-arm-row", "One-arm row", "pull", "8 per arm", load), exercise("push-up", "Push-up", "push", "10 clean reps", null), exercise("glute-bridge", "Glute bridge", "recovery", "12 reps", null), exercise("skipping", "Skipping rope", "conditioning", "35 skips", null)] }
  }
});

const advancedNovice = (load: number, phase: number): Program => ({
  label: "Advanced Novice", version: "advanced-novice-2.0.0", rounds: 5, estimatedMinutes: 40,
  days: {
    1: { title: "Strength and unilateral development", focus: "Add controlled volume and single-leg strength.", exercises: [exercise("goblet-squat", "Goblet squat", "strength", target(phase, "12 reps", "14 reps", "15 reps"), load), exercise("one-arm-row", "One-arm row", "pull", target(phase, "10 per arm", "12 per arm", "12–14 per arm"), load), exercise("tempo-push-up", target(phase, "Push-up", "Tempo push-up", "Pause push-up"), "push", target(phase, "15–20 reps", "10–15 reps", "10–15 reps"), null), exercise("reverse-lunge", "Reverse lunge", "strength", target(phase, "8 per leg", "10 per leg", "10–12 per leg"), load), exercise("skipping", "Skipping rope", "conditioning", target(phase, "60 skips", "75 skips", "90 skips"), null)] },
    2: { title: "Conditioning and kettlebell skill", focus: "Build clean technique and repeatable hinge power.", exercises: [exercise("kb-swing", "Kettlebell swing", "power", target(phase, "12 reps", "15 reps", "15–20 reps"), load, "Keep every rep crisp; stop if the lower back takes over.", "Kettlebell deadlift"), exercise("kb-clean", "Kettlebell clean", "power", target(phase, "6 per arm", "8 per arm", "8–10 per arm"), load), exercise("tempo-push-up", target(phase, "Push-up", "Tempo push-up", "Pause push-up"), "push", target(phase, "20 reps", "12–15 reps", "12–15 reps"), null), exercise("goblet-squat", "Goblet squat", "strength", target(phase, "12 reps", "15 reps", "15 reps"), load), exercise("skipping", "Skipping rope", "conditioning", target(phase, "60 skips", "75 skips", "100 skips"), null)] },
    3: { title: "Upper-body strength and chest", focus: "Progress pressing strength while keeping pull balance.", exercises: [exercise("overhead-press", "One-arm overhead press", "push", target(phase, "6 per arm", "8 per arm", "8–10 per arm"), load), exercise("one-arm-row", "One-arm row", "pull", target(phase, "10 per arm", "12 per arm", "12–14 per arm"), load), exercise("push-up-progression", target(phase, "Push-up", "Tempo push-up", "Decline or pause push-up"), "push", target(phase, "15–20 reps", "10–15 reps", "8–15 reps"), null), exercise("goblet-squat", "Goblet squat", "strength", target(phase, "12 reps", "15 reps", "15 reps"), load), exercise("dead-bug", "Dead bug", "core", target(phase, "8 per side", "10 per side", "10–12 per side"), null)] },
    4: { title: "Power and complex introduction", focus: "Practice smooth transitions in a simple kettlebell complex.", exercises: [exercise("clean-press", "Clean and press", "power", target(phase, "5 per arm", "6 per arm", "6–8 per arm"), load), exercise("kb-swing", "Kettlebell swing", "power", target(phase, "12 reps", "15 reps", "15–20 reps"), load, "Stop if lower-back discomfort appears.", "Glute bridge"), exercise("tempo-push-up", target(phase, "Push-up", "Tempo push-up", "Harder push-up variation"), "push", target(phase, "20 reps", "12–15 reps", "10–15 reps"), null), exercise("reverse-lunge", "Reverse lunge", "strength", target(phase, "8 per leg", "10 per leg", "10–12 per leg"), load), exercise("mini-complex", "Clean, press and lunge complex", "conditioning", target(phase, "3 cleans + 3 presses per arm", "3 cleans + 3 presses + 3 lunges per arm", "4 cleans + 4 presses + 4 lunges per arm"), load)] },
    5: { title: "Athletic full-body session", focus: "Build balanced capacity while leaving room for sport and recovery.", exercises: [exercise("goblet-squat", "Goblet squat", "strength", "10–15 reps", load), exercise("one-arm-row", "One-arm row", "pull", "10–12 per arm", load), exercise("push-up-progression", "Push-up variation", "push", "10–20 reps", null), exercise("kb-deadlift", "Kettlebell deadlift", "strength", "15–20 reps", load), exercise("skipping", "Skipping rope", "conditioning", "60–90 skips", null)] }
  }
});

const intermediate = (load: number, phase: number): Program => ({
  label: "Intermediate", version: "intermediate-2.0.0", rounds: 5, estimatedMinutes: 40,
  days: {
    1: { title: "Strength and unilateral control", focus: "Use exercise-specific loading and stronger unilateral positions.", exercises: [exercise("goblet-squat", "Heavy goblet squat", "strength", target(phase, "10–12 reps", "12–14 reps", "12–15 reps"), load), exercise("one-arm-row", "Heavy one-arm row", "pull", target(phase, "8–10 per arm", "10–12 per arm", "12 per arm"), load), exercise("decline-push-up", target(phase, "Tempo or pause push-up", "Decline push-up", "Decline pause push-up"), "push", target(phase, "10–15 reps", "8–12 reps", "8–10 reps"), null), exercise("loaded-reverse-lunge", "Loaded reverse lunge", "strength", target(phase, "8 per leg", "8–10 per leg", "10 per leg"), load), exercise("suitcase-march", "Suitcase march", "core", target(phase, "20 steps per side", "30 steps per side", "40 steps per side"), load)] },
    2: { title: "Power and athletic conditioning", focus: "Repeat powerful reps while preserving speed and control.", exercises: [exercise("kb-swing", "Kettlebell swing", "power", target(phase, "15 reps", "15–20 reps", "20 reps"), load, "Power should stay fast and controlled.", "Kettlebell deadlift"), exercise("kb-clean", "Kettlebell clean", "power", target(phase, "6–8 per arm", "8 per arm", "8–10 per arm"), load), exercise("athletic-push-up", target(phase, "Tempo push-up", "Fast-concentric push-up", "Controlled explosive push-up"), "push", target(phase, "12–15 reps", "8–12 reps", "6–10 reps"), null, "Use a standard push-up if speed changes your landing control."), exercise("front-rack-lunge", "Front-rack reverse lunge", "strength", target(phase, "6 per side", "8 per side", "8–10 per side"), load), exercise("skipping", "Skipping rope", "conditioning", target(phase, "80 skips", "100 skips", "120 skips"), null)] },
    3: { title: "Upper-body strength and chest", focus: "Train vertical and horizontal pressing with deliberate pull balance.", exercises: [exercise("overhead-press", "One-arm overhead press", "push", target(phase, "8–10 per arm", "10 per arm", "6–8 per arm"), load), exercise("one-arm-row", "One-arm row", "pull", target(phase, "10 per arm", "12 per arm", "12–14 per arm"), load), exercise("decline-push-up", target(phase, "Decline push-up", "Pause decline push-up", "Tempo decline push-up"), "push", target(phase, "8–12 reps", "8–10 reps", "6–10 reps"), null), exercise("floor-press", "One-arm kettlebell floor press", "push", target(phase, "8 per arm", "10 per arm", "10–12 per arm"), load), exercise("plank-shoulder-tap", "Plank shoulder tap", "core", target(phase, "10 per side", "12 per side", "15 per side"), null)] },
    4: { title: "Complex and work capacity", focus: "Link strength movements without sacrificing position or breathing.", exercises: [exercise("clean-press", "Clean and press", "power", target(phase, "5 per arm", "6 per arm", "6–8 per arm"), load), exercise("kb-swing", "Kettlebell swing", "power", target(phase, "15 reps", "20 reps", "20 reps"), load, "Stop if lower-back discomfort appears.", "Glute bridge"), exercise("decline-push-up", target(phase, "Tempo push-up", "Decline push-up", "Advanced push-up variation"), "push", target(phase, "12–15 reps", "10–12 reps", "8–12 reps"), null), exercise("goblet-squat", "Goblet squat", "strength", target(phase, "12 reps", "12–15 reps", "15 reps"), load), exercise("intermediate-complex", "Clean, press, squat and lunge complex", "conditioning", target(phase, "3 cleans + 3 presses + 3 lunges per arm", "4 cleans + 3 presses + 4 lunges + 4 squats per arm", "4 cleans + 4 presses + 4 lunges + 4 squats per arm"), load)] },
    5: { title: "Football-aware hybrid", focus: "Moderate full-body work without repeating Thursday's fatigue.", exercises: [exercise("goblet-squat", "Goblet squat", "strength", "10–12 reps", load), exercise("one-arm-row", "One-arm row", "pull", "10 per arm", load), exercise("push-up-progression", "Push-up variation", "push", "10–15 reps", null), exercise("kb-deadlift", "Kettlebell deadlift", "strength", "12–15 reps", load), exercise("skipping", "Skipping rope", "conditioning", "80–100 skips", null)] }
  }
});

const advanced = (load: number, phase: number): Program => ({
  label: "Advanced", version: "advanced-2.0.0", rounds: 5, estimatedMinutes: 42,
  days: {
    1: { title: "Primary strength priority", focus: "Build the current strength priority with demanding, controlled sets.", exercises: [exercise("front-rack-squat", "Front-rack squat", "strength", target(phase, "8 per side", "8–10 per side", "6–8 per side"), load), exercise("one-arm-row", "Heavy one-arm row", "pull", target(phase, "8 per arm", "8–10 per arm", "6–8 per arm"), load), exercise("overhead-press", "One-arm overhead press", "push", target(phase, "6 per arm", "5–7 per arm", "5 per arm"), load), exercise("front-rack-lunge", "Front-rack reverse lunge", "strength", target(phase, "8 per leg", "8–10 per leg", "6–8 per leg"), load), exercise("suitcase-march", "Heavy suitcase march", "core", target(phase, "30 steps per side", "40 steps per side", "45 steps per side"), load)] },
    2: { title: "Power and ballistic skill", focus: "Develop speed, athleticism, and crisp kettlebell transitions.", exercises: [exercise("kb-swing", "Hardstyle kettlebell swing", "power", target(phase, "15 reps", "20 reps", "15 powerful reps"), load, "End the set when speed drops.", "Kettlebell deadlift"), exercise("kb-snatch", "One-arm kettlebell snatch", "power", target(phase, "4 per arm", "5 per arm", "6 per arm"), load, "Use only if the clean and overhead lockout are pain-free.", "Kettlebell clean"), exercise("clean-front-squat", "Clean to front squat", "power", target(phase, "5 per arm", "6 per arm", "6–8 per arm"), load), exercise("explosive-push-up", "Explosive push-up", "push", target(phase, "6 reps", "6–8 reps", "8 reps"), null, "Choose fast-concentric standard push-ups if landing control is inconsistent."), exercise("skipping", "Fast skipping intervals", "conditioning", target(phase, "90 skips", "120 skips", "45 seconds fast"), null)] },
    3: { title: "Upper-body and chest priority", focus: "Balance strong pressing, chest volume, pulling, and trunk stability.", exercises: [exercise("overhead-press", "One-arm overhead press", "push", target(phase, "6–8 per arm", "5–7 per arm", "5–6 per arm"), load), exercise("floor-press", "One-arm kettlebell floor press", "push", target(phase, "10 per arm", "8–10 per arm", "8 per arm"), load), exercise("one-arm-row", "Heavy one-arm row", "pull", target(phase, "10 per arm", "8–10 per arm", "8 per arm"), load), exercise("decline-push-up", target(phase, "Decline push-up", "Pause decline push-up", "Tempo decline push-up"), "push", target(phase, "10 reps", "8–10 reps", "6–8 reps"), null), exercise("plank-shoulder-tap", "Plank shoulder tap", "core", target(phase, "12 per side", "15 per side", "20 total slow taps"), null)] },
    4: { title: "Advanced complex capacity", focus: "Use lower-rep, higher-skill complexes with smooth transitions.", exercises: [exercise("clean-press", "Clean and press", "power", target(phase, "5 per arm", "6 per arm", "5 heavy reps per arm"), load), exercise("kb-swing", "Kettlebell swing", "power", target(phase, "15 reps", "20 reps", "15 powerful reps"), load, undefined, "Kettlebell deadlift"), exercise("front-rack-squat", "Front-rack squat", "strength", target(phase, "6 per side", "8 per side", "6 per side"), load), exercise("decline-push-up", "Decline push-up", "push", target(phase, "10 reps", "8–10 reps", "8 reps"), null), exercise("advanced-complex", "Clean, press, squat and lunge complex", "conditioning", target(phase, "3 reps each movement per arm", "4 reps each movement per arm", "3 controlled heavy reps each per arm"), load)] },
    5: { title: "Adaptive athletic session", focus: "Maintain broad capability while respecting the week's accumulated fatigue.", exercises: [exercise("goblet-squat", "Heavy goblet squat", "strength", "8–10 reps", load), exercise("one-arm-row", "One-arm row", "pull", "8–10 per arm", load), exercise("push-up-progression", "Chest-focused push-up", "push", "8–12 reps", null), exercise("kb-clean", "Kettlebell clean", "power", "6 per arm", load), exercise("skipping", "Skipping rope", "conditioning", "90 skips", null)] }
  }
});

const grandmaster = (load: number, phase: number): Program => ({
  label: "Grandmaster", version: "grandmaster-2.0.0", rounds: 4, estimatedMinutes: 40,
  days: {
    1: { title: "Heavy strength and mastery", focus: "Develop one strength priority while maintaining complete movement quality.", exercises: [exercise("front-rack-squat", "Heavy front-rack squat", "strength", target(phase, "8 per side", "8–10 per side", "6–8 per side"), load), exercise("one-arm-row", "Heavy one-arm row", "pull", target(phase, "8 per arm", "10 per arm", "8–12 per arm"), load), exercise("overhead-press", "Strict one-arm press", "push", target(phase, "5 per arm", "6 per arm", "5–8 per arm"), load), exercise("front-rack-lunge", "Front-rack lunge", "strength", target(phase, "6 per leg", "8 per leg", "6–10 per leg"), load), exercise("suitcase-march", "Heavy suitcase march or carry", "core", target(phase, "30 steps per side", "40 steps per side", "45 seconds per side"), load)] },
    2: { title: "Power with control", focus: "Express speed and precision without turning power work into exhaustion.", exercises: [exercise("kb-swing", "Power swing", "power", target(phase, "12 reps", "15 reps", "10–15 fast reps"), load, "Stop the set before speed falls.", "Kettlebell deadlift"), exercise("kb-snatch", "Kettlebell snatch", "power", target(phase, "4 per arm", "5 per arm", "6 per arm"), load, "Use only with approved technique and no pain history.", "Kettlebell clean"), exercise("clean-front-squat", "Clean to front squat", "power", target(phase, "5 per arm", "6 per arm", "5–7 per arm"), load), exercise("explosive-push-up", "Explosive push-up", "push", target(phase, "5 reps", "6 reps", "6–8 reps"), null, "Keep a controlled push-up available as the default regression."), exercise("skipping", "Speed skipping", "conditioning", target(phase, "60 seconds", "75 seconds", "6 × 15 sec fast / 15 sec easy"), null)] },
    3: { title: "Upper-body balance", focus: "Maintain chest, shoulder, and pulling strength with deliberate balance.", exercises: [exercise("overhead-press", "Strict one-arm press", "push", target(phase, "6 per arm", "5–7 per arm", "5 per arm"), load), exercise("floor-press", "One-arm floor press", "push", target(phase, "8 per arm", "10 per arm", "8 heavy reps per arm"), load), exercise("one-arm-row", "Heavy one-arm row", "pull", target(phase, "10 per arm", "8–10 per arm", "8 heavy reps per arm"), load), exercise("push-up-mechanical-drop", "Push-up mechanical progression", "push", target(phase, "8 decline + clean standard reps", "6 pause + clean standard reps", "6 tempo + clean standard reps"), null), exercise("plank-shoulder-tap", "Slow plank shoulder tap", "core", target(phase, "12 per side", "15 per side", "20 total"), null)] },
    4: { title: "Complex skill and capacity", focus: "Refine breathing and transitions through an approved higher-skill complex.", exercises: [exercise("kb-swing", "Kettlebell swing", "power", target(phase, "12 reps", "15 reps", "12 fast reps"), load, undefined, "Kettlebell deadlift"), exercise("kb-clean", "Kettlebell clean", "power", target(phase, "5 per arm", "6 per arm", "5 crisp reps per arm"), load), exercise("overhead-press", "One-arm press", "push", target(phase, "5 per arm", "6 per arm", "5 per arm"), load), exercise("front-rack-squat", "Front-rack squat", "strength", target(phase, "6 per side", "8 per side", "6 per side"), load), exercise("grandmaster-complex", "Swing, clean, press and squat complex", "conditioning", target(phase, "3 reps each per arm", "4 reps each per arm", "3 heavy, unbroken reps each per arm"), load)] },
    5: { title: "Adaptive maintenance", focus: "Preserve broad capability while matching sport load and recovery.", exercises: [exercise("goblet-squat", "Goblet squat", "strength", "8–12 reps", load), exercise("one-arm-row", "One-arm row", "pull", "8–12 per arm", load), exercise("floor-press", "One-arm floor press", "push", "8–10 per arm", load), exercise("kb-clean", "Kettlebell clean", "power", "5–6 per arm", load), exercise("suitcase-march", "Suitcase march", "core", "30–40 steps per side", load)] }
  }
});

const program = (level: TrainingLevel, load: number, phase: number) => {
  if (level === "advanced_novice") return advancedNovice(load, phase);
  if (level === "intermediate") return intermediate(load, phase);
  if (level === "advanced") return advanced(load, phase);
  if (level === "grandmaster") return grandmaster(load, phase);
  return novice(load, phase);
};

export function generateProgramWorkout(date: Date, readiness: ReadinessResult, profile: UserProfile): GeneratedWorkout {
  const isoDate = date.toISOString().slice(0, 10);
  const weekday = date.getUTCDay();
  const day = weekday >= 1 && weekday <= 5 ? weekday : 1;
  const availableLoads = getAvailableKettlebellLoads(profile);
  const preferredLoad = profile.defaultKettlebellKg ?? availableLoads[0] ?? 0;
  const load = availableLoads.includes(preferredLoad) ? preferredLoad : ([...availableLoads].reverse().find((item) => item <= preferredLoad) ?? availableLoads[0] ?? 0);
  const definition = program(profile.trainingLevel, load, profile.phase);
  const goals = getGoalPriorities(profile);
  const followsRecompositionPriorities = goals.slice(0, 4).join(":") === "consistency:strength:muscle_gain:fat_loss_recomposition";
  const footballCompetition = readiness.reasonCodes.includes("FOOTBALL_COMPETITION_DAY");
  const footballHigh = readiness.reasonCodes.includes("FOOTBALL_HIGH_INTENSITY_DAY");
  const football = footballCompetition || footballHigh;
  const isRed = readiness.status === "red";
  const reduced = readiness.status === "yellow" || football;
  const planned = definition.days[day]!;
  const useActivation = !isRed && football;
  const lowerBodySoreness = readiness.reasonCodes.includes("READINESS_LOWER_BODY_SORENESS") || readiness.reasonCodes.includes("READINESS_MODERATE_SORENESS");
  const eligibleMapped = getEligibleMappedExercises(profile, readiness, day).filter(({ mapping }) => mapping.replaces.some((exerciseId) => planned.exercises.some((item) => item.id === exerciseId)));
  const selectedMapped = eligibleMapped.length ? eligibleMapped[Number(isoDate.replaceAll("-", "")) % eligibleMapped.length] : undefined;
  let mappedReplacementUsed = false;
  const mappedExercises = selectedMapped ? planned.exercises.map((item) => {
    if (!mappedReplacementUsed && selectedMapped.mapping.replaces.includes(item.id)) {
      mappedReplacementUsed = true;
      return selectedMapped.exercise;
    }
    return item;
  }) : planned.exercises;
  const withApprovedLoads = mappedExercises.map((item) => {
    // Mapped exercises were already matched against the equipment they use, which may be dumbbells.
    if (item.loadKg === null || item === selectedMapped?.exercise) return item;
    const explicitWorkingLoad = profile.exerciseWorkingLoadsKg?.[item.id];
    const approved = explicitWorkingLoad ?? item.loadKg;
    const selected = availableLoads.includes(approved) ? approved : [...availableLoads].reverse().find((candidate) => candidate <= approved);
    return selected ? { ...item, loadKg: selected } : { ...item, loadKg: null, note: `${item.note ? `${item.note} ` : ""}No owned kettlebell is approved at or below this movement's working load.` };
  });
  const sessionExercises = withApprovedLoads.map((item) => {
    if (!lowerBodySoreness || !lowerBodyExercises.includes(item.id)) return item;
    const scale = .7;
    return { ...item, target: scaleTarget(item.target, scale, sessionFloor), plan: { target: item.target, scale, baseLoadKg: item.loadKg, adjusted: false }, note: `${item.note ? `${item.note} ` : ""}Reduced for reported lower-body soreness.` };
  });
  const exercises = isRed ? recovery : useActivation ? activation : sessionExercises;
  const timeLimit = readiness.input?.availableMinutes ?? definition.estimatedMinutes;
  const baseRounds = isRed || footballCompetition ? 1 : footballHigh ? 2 : reduced ? Math.max(2, definition.rounds - 2) : definition.rounds;
  const rounds = Math.max(1, Math.min(baseRounds, timeLimit <= 20 ? 2 : timeLimit <= 30 ? 3 : baseRounds));
  const estimatedMinutes = isRed ? 20 : useActivation ? 12 : Math.min(timeLimit, reduced ? 30 : definition.estimatedMinutes);
  return {
    id: `${profile.trainingLevel}-${isoDate}-${readiness.status}`,
    date: isoDate,
    title: isRed ? "Recovery session" : useActivation ? "Football-day activation" : planned.title,
    focus: isRed ? "Restore movement and reassess readiness." : useActivation ? "Prepare for football without adding meaningful fatigue." : planned.focus,
    rounds,
    estimatedMinutes,
    readiness,
    exercises,
    reasonCodes: [`LEVEL_${profile.trainingLevel.toUpperCase()}`, `PHASE_${profile.phase}`, `READINESS_${readiness.status.toUpperCase()}`, "ELIGIBLE_POOL_FILTERED", "SAFETY_FILTERED", "READINESS_ACTIVITY_FILTERED", ...(followsRecompositionPriorities && !isRed && !useActivation ? ["GOAL_STRENGTH_MUSCLE_RECOMPOSITION"] : []), ...(selectedMapped && !isRed && !useActivation ? ["MAPPED_EXERCISE_SELECTED"] : []), ...(reduced ? ["VOLUME_REDUCED"] : []), ...(useActivation ? ["FOOTBALL_ACTIVATION"] : []), ...(lowerBodySoreness ? ["LOWER_BODY_VOLUME_REDUCED"] : []), ...(rounds < baseRounds ? ["TIME_CAPPED"] : []), "EQUIPMENT_LOADS_VALIDATED"],
    engineVersion: definition.version
  };
}
