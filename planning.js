'use strict';

const planningWeekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const planningWeekday = date => planningWeekdays[new Date(date + 'T12:00:00Z').getUTCDay()];
const exerciseKey = name => name.trim().normalize('NFC').toLowerCase();
const maxWorkoutExercises = 40;
const maxWorkoutSets = 100;

function phaseForDate(trainingPlan, date) {
  const phase = trainingPlan?.phaseSchedule.find(period => period.from <= date && date <= period.to)?.phase;
  return { phase: phase ?? 'Bez naplánované fáze', deload: /^deload\b/i.test(phase ?? '') };
}

function presetForDate(trainingPlan, preset, date, workouts) {
  const { phase, deload } = phaseForDate(trainingPlan, date);
  const stored = workouts.find(row => row.recordType === 'plan' && row.date === date &&
    (row.day === preset.name || row.day.startsWith(preset.name + ' ')));
  const exercises = preset.exercises.flatMap(entry => {
    const count = deload ? entry.deloadSets ?? entry.sets : entry.sets;
    if (!count) return [];
    const prescribed = stored?.exercises.find(item => exerciseKey(item.name) === exerciseKey(entry.exercise))?.sets;
    return [{
      name: entry.exercise, referenceKg: entry.referenceWeightKg,
      targets: Array.from({ length: count }, (_, index) => {
        const set = prescribed?.[index];
        return {
          repsMin: set?.reps ?? entry.repsMin, repsMax: set?.reps ?? entry.repsMax,
          kg: set?.kg ?? (deload ? null : entry.referenceWeightKg),
        };
      }),
    }];
  });
  return { date, name: preset.name, source: 'weekly', phase, deload, exercises };
}

function dailyPlanFor(data, date) {
  const override = data.dailyPlans.find(item => item.date === date);
  const moved = data.dailyPlans.find(item => item.movedFrom === date);
  const phase = phaseForDate(data.trainingPlan, date);
  if (override) return { ...override, ...phase, source: 'override' };
  if (moved) return { date, ...phase, source: 'moved', movedTo: moved.date, name: 'Přesunutý trénink', exercises: [] };
  const preset = data.trainingPlan?.days.find(item => item.day === planningWeekday(date));
  if (preset) return presetForDate(data.trainingPlan, preset, date, data.workouts);
  return { date, ...phase, source: 'rest', name: 'Volný den', exercises: [] };
}

function mergeExercises(exercises) {
  const grouped = new Map();
  for (const exercise of exercises) {
    const key = exerciseKey(exercise.name);
    if (!grouped.has(key)) grouped.set(key, { ...exercise, targets: [] });
    grouped.get(key).targets.push(...exercise.targets);
  }
  return [...grouped.values()];
}

function exerciseNames(data) {
  const variants = [
    ...(data.trainingPlan?.days.flatMap(day => day.exercises.map(entry => entry.exercise)) ?? []),
    ...data.workouts.flatMap(row => row.exercises.map(entry => entry.name)),
    ...data.dailyPlans.flatMap(row => row.exercises.map(entry => entry.name)),
    ...(data.exerciseCatalog??[]).map(entry=>entry.name),
  ];
  const names = new Map();
  for (const name of variants) if (!names.has(exerciseKey(name))) names.set(exerciseKey(name), name);
  return [...names.values()].sort((a, b) => a.localeCompare(b, 'cs'));
}
