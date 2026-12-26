'use strict';

// Shared pure calculation engine: browser dashboard and read-only MCP summary.
const measureFields = [
  ['weight', 'Hmotnost', 'kg'], ['bodyfat', 'Tělesný tuk', '%'], ['chest', 'Hrudník', 'cm'],
  ['waist', 'Pas', 'cm'], ['navel', 'Pupík', 'cm'], ['shoulders', 'Ramena', 'cm'],
  ['bicepsFlex', 'Biceps flex', 'cm'], ['bicepsRelax', 'Biceps relax', 'cm'], ['forearm', 'Předloktí', 'cm'],
  ['thigh', 'Stehno', 'cm'], ['hamstring', 'Hamstring', 'cm'], ['calf', 'Lýtko', 'cm'], ['hips', 'Hýždě (glutes)', 'cm'],
];
const dayMs = 86400000;
const dateDays = (older, newer) => Math.round((Date.parse(newer) - Date.parse(older)) / dayMs);
const daysBefore = (date, days) => new Date(Date.parse(date) - days * dayMs).toISOString().slice(0, 10);
const strengthKey = name => name.trim().replace(/\s+/gu, ' ').toLowerCase();
function isDeloadWorkout(row, schedule = []) {
  return /\bdeload\b/iu.test(`${row.day ?? ''} ${row.note ?? ''}`) || schedule.some(p => p.from <= row.date && p.to >= row.date && /deload/iu.test(p.phase));
}
// The baseline is the most recent comparable observation strictly before the chosen window.
// A historical baseline alone cannot prove current progress: a comparable observation inside is mandatory.
function performanceWindow(observations, cutoff) {
  const ordered=[...observations].sort((a,b)=>a.date.localeCompare(b.date));
  const inPeriod=ordered.filter(p=>p.date>=cutoff);
  const prior=ordered.filter(p=>p.date<cutoff).at(-1);
  const first=inPeriod.length?(prior??inPeriod[0]):null;
  const last=inPeriod.at(-1)??null;
  const comparable=Boolean(first&&last&&first.date!==last.date);
  return {first,last,prior:inPeriod.length?prior??null:null,inPeriod,points:inPeriod.length&&prior?[prior,...inPeriod]:inPeriod,
    comparable,span:comparable?dateDays(first.date,last.date):0,
    spanInside:inPeriod.length>1?dateDays(inPeriod[0].date,inPeriod.at(-1).date):0};
}
function strengthSeries(workouts, asOf, range, minReps, schedule = [], catalog = []) {
  const cutoff = range ? daysBefore(asOf, range) : '0000-01-01';
  const grouped = new Map();
  const definitions=new Map(catalog.map(e=>[strengthKey(e.name),e]));
  // Read the full completed non-deload history for the boundary observation.
  for (const row of workouts) {
    if (row.recordType !== 'completed' || row.date > asOf || isDeloadWorkout(row, schedule)) continue;
    for (const exercise of row.exercises) {
      const key = strengthKey(exercise.name);
      if (!key) continue;
      const group = grouped.get(key) ?? { key, name: exercise.name, rows: [] };
      group.rows.push({ date: row.date, sets: exercise.sets });
      grouped.set(key, group);
    }
  }
  return [...grouped.values()].map(group => {
    const allSets = group.rows.flatMap(row => row.sets);
    const definition=definitions.get(group.key);
    const mode = definition?.mode==='weight'?'load':definition?.mode==='bw'?'bw':definition?.mode==='time'?'time':
      allSets.some(s => s.kg > 0 && s.reps > 0) ? 'load' :
      allSets.some(s => s.kg === 0 && s.reps > 0) ? 'bw' :
      allSets.some(s => s.durationSeconds > 0) ? 'time' : 'unknown';
    const best = new Map(), raw = new Map();
    const score = set => mode === 'load' ? (set.kg > 0 && set.reps >= minReps ? set.kg : null) :
      mode === 'bw' ? (set.kg === 0 && set.reps > 0 ? set.reps : null) :
      mode === 'time' && set.durationSeconds > 0 ? set.durationSeconds : null;
    for (const entry of group.rows) {
      for (const set of entry.sets) {
        const v = score(set);
        const previous = best.get(entry.date);
        if (v != null && (!previous || v > previous.value || (v === previous.value && (set.reps ?? 0) > (previous.set.reps ?? 0)))) best.set(entry.date,{date:entry.date,value:v,set});
        if (mode === 'load' && set.kg > 0 && set.reps > 0) {
          const prior = raw.get(entry.date);
          if (!prior || set.kg > prior.kg || (set.kg === prior.kg && set.reps > prior.reps)) raw.set(entry.date,set);
        }
      }
    }
    const window=performanceWindow(best.values(),cutoff);
    const dates = group.rows.filter(r=>r.date>=cutoff).map(r=>r.date).sort();
    const latestDate = dates.at(-1);
    return { ...group, mode, ...window, latestDate, raw: raw.get(latestDate), count: new Set(dates).size,
      delta: window.comparable ? window.last.value-window.first.value : null,
      unit: mode==='load'?'kg':mode==='bw'?'opak.':mode==='time'?'s':'' };
  }).filter(g=>g.count>0).sort((a,b)=>b.latestDate.localeCompare(a.latestDate)||a.name.localeCompare(b.name));
}

const priorityParts=['Triceps','Ramena','Hrudník','Core'];
const median=values=>{const x=[...values].sort((a,b)=>a-b);return x.length?((x[Math.floor((x.length-1)/2)]+x[Math.ceil((x.length-1)/2)])/2):null;};
function performanceValue(set,mode){
  if(mode==='time')return Number.isFinite(set.durationSeconds)&&set.durationSeconds>0?set.durationSeconds:null;
  if(mode==='bw')return set.kg===0&&set.reps>0?set.reps:null;
  return set.kg>0&&set.reps>0&&set.reps<=30?set.kg*(1+set.reps/30):null;
}
function musclePerformance(workouts,catalog,asOf,range,schedule=[]){
  // Full history is used only to locate a pre-window baseline; ignore plans and deloads.
  const since=range?daysBefore(asOf,range):'0000-01-01';
  const groups=new Map();
  const registry=new Map(catalog.map(e=>[exerciseKey(e.name),e]));
  for(const w of workouts){
    if(w.recordType!=='completed'||w.date>asOf||isDeloadWorkout(w,schedule))continue;
    for(const exercise of w.exercises){
      const key=exerciseKey(exercise.name),def=registry.get(key)??{name:exercise.name,part:'Nezařazeno',mode:inferredExerciseMode(exercise.name,workouts)};
      const g=groups.get(key)??{...def,key,dates:new Map(),observations:new Set()};
      g.observations.add(w.date);
      for(const set of exercise.sets){
        const value=performanceValue(set,def.mode);
        if(value!=null&&value>(g.dates.get(w.date)?.value??0))g.dates.set(w.date,{date:w.date,value,set});
      }
      groups.set(key,g);
    }
  }
  const byPart=new Map();
  for(const g of groups.values()){
    if(![...g.observations].some(date=>date>=since)) continue;
    const window=performanceWindow(g.dates.values(),since);
    const n=window.inPeriod.length;
    const delta=window.comparable&&window.first.value>0?100*(window.last.value/window.first.value-1):null;
    // A very old baseline may indicate improvement, not enough recent observations for a stagnation warning.
    const stable=delta!=null&&Math.abs(delta)<3&&n>=4&&window.spanInside>=14;
    const item={...g,...window,n,delta,stable};
    const p=byPart.get(g.part)??{part:g.part,items:[]};p.items.push(item);byPart.set(g.part,p);
  }
  return [...byPart.values()].map(p=>{
    const eligible=p.items.filter(e=>e.delta!=null),delta=median(eligible.map(e=>e.delta));
    const up=eligible.filter(e=>e.delta>=3).length,down=eligible.filter(e=>e.delta<=-3).length;
    const established=eligible.filter(e=>e.n>=4&&e.spanInside>=14).length;
    const status=p.part==='Nezařazeno'?'Zařadit cviky':eligible.length===0?'Málo dat':
      delta>=3?'Rostoucí':delta<=-3?'Klesající':established>=2&&eligible.filter(e=>e.stable).length>=Math.ceil(eligible.length/2)?'Možná stagnace':'Zatím stabilní';
    return {...p,delta,eligible:eligible.length,up,down,established,status};
  }).sort((a,b)=>{const ia=priorityParts.indexOf(a.part),ib=priorityParts.indexOf(b.part);return (ia<0?99:ia)-(ib<0?99:ib)||a.part.localeCompare(b.part,'cs');});
}

// Use the same calendar date in the browser and on the server.
const dashboardDate = (now = new Date()) => new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Prague'}).format(now);
const dashboardCutoff=(asOf,days)=>days?daysBefore(asOf,days):'0000-01-01';
const dashboardPeriods=[14,30,60,90,0];
const dashboardReps=[5,6,8,10,12,15,20];
const roundChange=value=>Number.isFinite(value)?Math.round(value*100)/100:null;
function copiedMeasurement(row,key) {
  return key!=='weight'&&/^Míry převzaty/u.test(row?.note??'');
}
function measurementReadings(rows,key,asOf=dashboardDate()) {
  return [...rows].filter(row=>Number.isFinite(row[key])&&row.date<=asOf&&
    (key==='weight'||!/^POZOR: orientační souhrnný záznam/u.test(row.note??'')))
    .sort((a,b)=>a.date.localeCompare(b.date));
}
// Same baseline rules as exercises, without an arbitrary lookback limit.
function measurementWindow(readings,days,asOf=dashboardDate()) {
  const window=performanceWindow(readings.filter(r=>r.date<=asOf),dashboardCutoff(asOf,days));
  return window.comparable?{baseline:window.first,latest:window.last,days:window.span,prior:!!window.prior}:null;
}
function measurementTrend(rows,key,asOf,days) {
  const readings=measurementReadings(rows,key,asOf);
  const window=performanceWindow(readings,dashboardCutoff(asOf,days));
  const point=row=>row?{date:row.date,value:row[key],copied:copiedMeasurement(row,key)}:null;
  const latest=point(readings.at(-1)),baseline=window.comparable?point(window.first):null,current=point(window.last);
  return {latest,baseline,current,delta:window.comparable?roundChange(window.last[key]-window.first[key]):null,
    spanDays:window.comparable?window.span:null,baselineBeforePeriod:window.comparable&&!!window.prior,
    readingsInPeriod:window.inPeriod.length,comparable:window.comparable,
    includesCopied:!!(baseline?.copied||current?.copied),
    points:window.points.map(row=>({date:row.date,value:row[key]}))};
}
function summaryPoint(point) {
  if(!point)return null;
  const {kg,reps,durationSeconds,rpe,rir,bodyWeightKg}=point.set??{};
  return {date:point.date,value:roundChange(point.value),set:{kg:kg??null,reps:reps??null,durationSeconds:durationSeconds??null,
    rpe:rpe??null,rir:rir??null,bodyWeightKg:bodyWeightKg??null}};
}
function comparisonSummary(group) {
  return {baseline:group.comparable?summaryPoint(group.first):null,current:summaryPoint(group.last),
    baselineBeforePeriod:group.comparable&&!!group.prior,spanDays:group.comparable?group.span:null,
    comparable:group.comparable,comparableDaysInPeriod:group.inPeriod.length};
}
function periodWorkouts(workouts,asOf,days,schedule) {
  const start=dashboardCutoff(asOf,days);
  const completed=workouts.filter(w=>w.recordType==='completed'&&w.date>=start&&w.date<=asOf);
  const active=completed.filter(w=>!isDeloadWorkout(w,schedule));
  const monday=daysBefore(asOf,(new Date(asOf+'T12:00:00Z').getUTCDay()+6)%7);
  const weekCount=workouts.filter(w=>w.recordType==='completed'&&w.date>=monday&&w.date<=asOf).length;
  return {completed:completed.length,nonDeload:active.length,deload:completed.length-active.length,
    latestCompletedDate:completed.map(w=>w.date).sort().at(-1)??null,
    currentWeek:{from:monday,completed:weekCount}};
}
function buildDashboardSummary(data,catalog,asOf,days=30,minReps=8) {
  const schedule=data.trainingPlan?.phaseSchedule??[];
  const byPart=musclePerformance(data.workouts,catalog,asOf,days,schedule);
  const strength=strengthSeries(data.workouts,asOf,days,minReps,schedule,catalog);
  const training=periodWorkouts(data.workouts,asOf,days,schedule);
  const definitions=new Map(catalog.map(e=>[strengthKey(e.name),e]));
  return {
    asOf,days,cutoff:days?dashboardCutoff(asOf,days):null,minimumReps:minReps,
    phase:schedule.find(p=>p.from<=asOf&&p.to>=asOf)?.phase??data.phase??null,
    training:{...training,currentWeek:{...training.currentWeek,planned:data.plan?.length??null}},
    measurements:Object.fromEntries(measureFields.map(([key,label,unit])=>{
      const {points,...trend}=measurementTrend(data.measurements,key,asOf,days);
      return [key,{label,unit,deltaUnit:unit==='%'?'p. b.':unit,...trend}];
    })),
    muscleGroups:byPart.map(g=>({part:g.part,deltaPercent:roundChange(g.delta),status:g.status,
      exerciseCount:g.items.length,comparableExercises:g.eligible,improving:g.up,declining:g.down,
      stable:g.eligible-g.up-g.down,exercisesWithSufficientRecentHistory:g.established,
      exercises:g.items.map(e=>({name:e.name,mode:e.mode,deltaPercent:roundChange(e.delta),
        possiblyStagnant:e.stable,...comparisonSummary(e)}))})),
    exercises:strength.map(g=>({name:g.name,part:definitions.get(g.key)?.part??'Nezařazeno',mode:g.mode,unit:g.unit,
      delta:roundChange(g.delta),deltaPercent:g.comparable&&g.first.value>0?roundChange(100*(g.last.value/g.first.value-1)):null,
      workoutDaysInPeriod:g.count,lastWorkoutDate:g.latestDate,...comparisonSummary(g)})),
    methodology:{
      baseline:'Poslední srovnatelný záznam před začátkem období, jinak první v období; nutný je aktuální srovnatelný záznam v období. Bez dvou různých dat je změna null.',
      measurements:'Uveden skutečný interval a převzaté hodnoty (copied); orientační souhrnné obvody vyloučeny. Změny tuku jsou v procentních bodech.',
      strength:'Nejtěžší série při zvoleném minimu opakování, u BW počet opakování, u času sekundy.',
      muscleGroups:'Medián relativních změn cviků, u zátěže index kg × (1 + opakování / 30), u BW opakování, u času sekundy. Plány a deloady se nezapočítávají.',
      stagnation:'Pouze orientační signál, tolerance ±3 %, nejméně 4 srovnatelné dny v období přes nejméně 14 dní; samotný starý základ nestačí. RPE a RIR jsou kontext, nikoli korekce.'
    }
  };
}
