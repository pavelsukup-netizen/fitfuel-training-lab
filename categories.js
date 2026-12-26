'use strict';
// Original Training Log v7 categories from the CSV `part` column take priority over seed suggestions.
const muscleParts = ['Hrudník','Záda','Ramena','Biceps','Triceps','Trapézy','Core','Kvadricepsy','Hamstringy','Hýždě','Lýtka','Nohy','Nezařazeno'];
const categoryDefaults = {
  'Hrudník': ['Bench press','Incline bench press','DB bench press','Incline DB press','Multipress bench press','Multipress incline press','Incline multipress press','Flat multipress bench press','Cable fly','Low to high cable fly','Low-to-high cable fly','Mid-height cable fly','Kliky|bw','Dipy na prsa|bw'],
  'Záda': ['Shyby nadhmatem|bw','Shyby podhmatem|bw','Pull-up|bw','Přítahy velké činky v předklonu','Pendlay row','Jednoruční přítah jednoručky','Seated cable row','Lat pulldown','Straight arm pulldown','Straight-arm pulldown','Rumunský mrtvý tah','Romanian deadlift','Mrtvý tah','Conventional deadlift','Landmine T-Bar Row'],
  'Ramena': ['Military press s osou','DB shoulder press','Seated DB shoulder press','Multipress shoulder press','Upažování s jednoručkami','DB lateral raise','Upažování na kladce','Single-arm cable lateral raise','Rear delt fly','Reverse fly na kladce','Face pull','Chest-supported DB reverse fly','Single-arm cable rear delt fly'],
  'Biceps': ['Bicepsový zdvih s osou','DB alternating curl','Hammer curl','Incline DB curl','Cable curl jednoruč','Bayesian cable curl','Cross-body hammer curl'],
  'Triceps': ['Triceps pushdown','Rope triceps pushdown','Overhead triceps extension','Overhead rope triceps extension','Francouzský tlak','Bench dip|bw','Kliky na úzko|bw','Skull crushers','Dipy na bradlech|bw','Dips|bw'],
  'Trapézy': ['Cable shrugs','DB shrugs','Barbell shrugs'],
  'Core': ['Ab wheel rollout|bw','Ab wheel|bw','Plank|time','Side plank|time','Hanging knee raise|bw','Hanging leg raise|bw','Oblique hanging knee raises|bw','Reverse Crunch|bw','Cable crunch','Woodchopper','Russian twist s kettlebellem','Russian twist','Pallof press','Side bends','Side bend'],
  'Kvadricepsy': ['Dřep s osou','Front squat','Multipress squat','Bulgarian split squat','Goblet squat','Výpady','Step-up','Leg extension'],
  'Hamstringy': ['Sliding hamstring curls|bw','Zakopávání na kladce vestoje','Leg curl','Seated leg curl','Lying leg curl'],
  'Hýždě': ['Hip thrust s osou','Glute bridge|bw'],
  'Lýtka': ['Výpony na multipressu','Multipress calf raises','Výpony ve stoje s jednoručkami'],
};
const categoryIndex = new Map(Object.entries(categoryDefaults).flatMap(([part,entries]) => entries.map(entry => {
  const [name,mode='weight'] = entry.split('|'); return [exerciseKey(name), {part,mode}];
})));
function knownDefinition(name) {
  return categoryIndex.get(exerciseKey(name));
}
function inferredExerciseMode(name, workouts=[]) {
  const key=exerciseKey(name);
  const sets=workouts.flatMap(r=>r.exercises.filter(e=>exerciseKey(e.name)===key).flatMap(e=>e.sets));
  if(sets.some(s=>s.kg>0&&s.reps>0)) return 'weight';
  if(sets.some(s=>s.durationSeconds>0)) return 'time';
  if(sets.some(s=>s.kg===0&&s.reps>0)) return 'bw';
  return 'weight';
}
function resolveExerciseCatalog(data, overrides=[]) {
  const stored=new Map(overrides.map(r=>[exerciseKey(r.name),r]));
  const names=new Map(exerciseNames(data).map(name=>[exerciseKey(name),name]));
  for(const [key,r] of stored) if(!names.has(key)) names.set(key,r.name);
  return [...names].map(([key,name])=>{
    const custom=stored.get(key), known=knownDefinition(name);
    if(custom) return {...custom,name,source:'custom'};
    return {name,part:known?.part??'Nezařazeno',mode:known?.mode??inferredExerciseMode(name,data.workouts),source:known?'default':'unassigned'};
  }).sort((a,b)=>a.part.localeCompare(b.part,'cs')||a.name.localeCompare(b.name,'cs'));
}
