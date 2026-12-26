'use strict';

const $ = selector => document.querySelector(selector);
const view = $('#view');
const nav = $('#nav');
const status = $('#status');
const message = $('#toast');

const nutritionFields = [
  ['kcal', 'Kalorie', 'kcal'], ['protein', 'Bílkoviny', 'g'],
  ['carbs', 'Sacharidy', 'g'], ['fat', 'Tuky', 'g'],
];
const tabs = [
  ['home', 'Přehled', '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'],
  ['work', 'Trénink', '<path d="m6 5-3 3 13 13 3-3M5 6l-3 3m17 9 3-3M8 3l13 13M8 16l8-8"/>'],
  ['measure', 'Měření', '<path d="M3 16 16 3l5 5L8 21zM7 12l2 2m1-5 2 2m1-5 2 2"/>'],
  ['progress', 'Progres', '<path d="M3 3v18h18M6 15l5-5 4 3 6-7"/>'],
  ['more', 'Více', '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'],
];

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const decimal = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 2 });
const shortDate = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', timeZone: 'UTC' });
const longDate = new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'medium', timeZone: 'UTC' });
const dateKey = (date = new Date()) => new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const today = () => dashboardDate();
const dateText = value => longDate.format(new Date(value + 'T12:00:00Z'));
const number = value => value === '' || value == null ? null : Number(value);
const ascending = rows => [...rows].sort((a, b) => a.date.localeCompare(b.date));
const emptySet = () => ({ kg: '', reps: '', durationSeconds: '', rpe: '', rir: '', bodyWeightKg: '' });
const defaultSets = () => Array.from({ length: 3 }, emptySet);
const freshWorkout = () => ({
  id: null, dayName: data?.plan[0] ?? '', date: today(), name: '', sets: defaultSets(), exercises: [], note: '',
  exerciseNote: '', editing: false, editExercise: null,
});

let data;
let page = 'home';
let workout = freshWorkout();
let manualWorkoutOpen = false;
let session = null;
let sessionKey;
let selectedPreset;
let sessionDate;
let planDraft = null;
let editMeasure = null;
let editNutrition = null;
let range = 30;
let busy = false;
let toastTimer;

function toast(text, error = false) {
  clearTimeout(toastTimer);
  message.classList.toggle('error', error);
  message.textContent = text;
  toastTimer = setTimeout(() => { message.textContent = ''; }, error ? 6000 : 2800);
}

async function request(path, options) {
  const endpoint = window.FITFUEL_CONFIG.url+'/functions/v1/fitfuel/api/'+path;
  const send=async force=>fetch(endpoint,{cache:'no-store',...options,headers:{...(options?.headers??{}),apikey:window.FITFUEL_CONFIG.key,Authorization:'Bearer '+await fitfuelAuth.accessToken(force)}});
  let response=await send(false);
  if(response.status===401)response=await send(true);
  if (response.status === 204) return null;
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error('Zkus stránku obnovit a zkontroluj přihlášení do Training Labu.');
  }
  if (!response.ok) throw new Error(payload.error ?? 'Požadavek se nepodařil.');
  return payload;
}

function connection(state, text) {
  status.dataset.state = state;
  status.textContent = text;
}

async function load() {
  $('#retry').disabled = true;
  connection('loading', 'Načítám data');
  try {
    const { sessionScope, ...loaded } = await request('data');
    data = loaded;
    sessionKey = 'fitfuel-session-v1:' + sessionScope;
    try {
      session = restoreSession(JSON.parse(localStorage.getItem(sessionKey)));
    } catch {
      session = null;
    }
    workout.dayName ||= data.plan[0];
    $('#connection').hidden = true;
    $('#bottom').hidden = false;
    connection('ready', 'Soukromý deník');
    render();
  } catch (error) {
    $('#connection-message').textContent = error.message || 'Připojení se nepodařilo. Zkus to znovu.';
    $('#connection').hidden = false;
    view.replaceChildren();
    connection('error', 'Data nedostupná');
  } finally {
    $('#retry').disabled = false;
  }
}

async function change(button, path, method, update, success, value) {
  if (busy) return;
  busy = true;
  refreshSequence++;
  button.disabled = true;
  view.inert = true;
  connection('loading', 'Ukládám');
  try {
    const options = { method };
    if (value) {
      options.headers = { 'Content-Type': 'application/json' };
      options.body = JSON.stringify(value);
    }
    const result = await request(path, options);
    update(result);
    render();
    toast(typeof success === 'function' ? success(result) : success);
  } catch (error) {
    toast(error.message || 'Záznam se nepodařilo uložit. Zkus to znovu.', true);
  } finally {
    busy = false;
    button.disabled = false;
    view.inert = false;
    connection('ready', 'Soukromý deník');
  }
}

function openPage(target) {
  if (busy) return;
  if (page === 'plan' && target !== 'plan' && planDraft) planDraft = readPlanEditor($('#plan-editor'));
  if (page === 'work' && target !== 'work' && dailyDraft) readDailyEditor($('#daily-editor'));
  page = target;
  render();
  if (['home', 'progress', 'plan', 'work'].includes(target)) refreshPage();
  window.scrollTo(0, 0);
}

let refreshSequence = 0;

async function refreshPage() {
  if (busy || !data || !['home', 'progress', 'plan', 'work'].includes(page) || (page === 'plan' && planDraft)) return;
  if (page === 'work' && (session || manualWorkoutOpen || dailyDraft)) return;
  const original = data;
  const currentPage = page;
  const sequence = ++refreshSequence;
  try {
    const { sessionScope, ...latest } = await request('data');
    if (busy || page !== currentPage || data !== original || sequence !== refreshSequence ||
        (page === 'plan' && planDraft) ||
        (page === 'work' && (session || manualWorkoutOpen || dailyDraft))) return;
    if (JSON.stringify(data) === JSON.stringify(latest)) return;
    if (!workout.editing && original.plan.includes(workout.dayName) && !latest.plan.includes(workout.dayName)) {
      workout.dayName = latest.plan[0];
    }
    data = latest;
    render();
  } catch {
    // Keep the loaded view and any drafts if the background refresh fails.
  }
}

function heading(title, description) {
  return `<h1>${title}</h1><p class="muted space">${description}</p>`;
}

function renderChart(rows, key, label, unit) {
  const points = ascending(rows).filter(row => row[key] != null);
  if (!points.length) return '<div class="empty">Zatím žádná měření.</div>';
  if (points.length === 1) return `<div class="empty">Pro graf přidej další měření. První hodnota je <b>${decimal.format(points[0][key])} ${unit}</b>.</div>`;

  const values = points.map(row => row[key]);
  const times = points.map(row => Date.parse(row.date));
  const low = Math.min(...values);
  const high = Math.max(...values);
  const padding = Math.max((high - low) * .25, .25);
  const floor = low - padding;
  const ceiling = high + padding;
  const x = time => 48 + 270 * (time - times[0]) / Math.max(1, times.at(-1) - times[0]);
  const y = value => 20 + 106 * (ceiling - value) / (ceiling - floor);
  const line = points.map((row, i) => `${x(times[i])},${y(row[key])}`).join(' ');
  const ticks = [0, 1 / 3, 2 / 3, 1].map(fraction => {
    const top = 20 + fraction * 106;
    return `<line x1="48" y1="${top}" x2="318" y2="${top}" stroke="#34403b" stroke-dasharray="3 4"/>
      <text x="0" y="${top + 4}" font-size="10" fill="#9da9a9">${decimal.format(ceiling - fraction * (ceiling - floor))}</text>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 338 154" role="img" aria-label="${label} v čase (${unit})">
    ${ticks}
    <polygon points="48,126 ${line} 318,126" fill="#c0f55b" opacity=".055"/>
    <polyline points="${line}" stroke="#c0f55b" stroke-width="2.5" fill="none" stroke-linejoin="round"/>
    ${points.map((row, i) => `<circle cx="${x(times[i])}" cy="${y(row[key])}" r="3" fill="#c0f55b">
      <title>${dateText(row.date)} · ${decimal.format(row[key])} ${unit}</title>
    </circle>`).join('')}
    <text x="48" y="145" font-size="10" fill="#9da9a9">${shortDate.format(times[0])}</text>
    <text x="318" y="145" text-anchor="end" font-size="10" fill="#9da9a9">${shortDate.format(times.at(-1))}</text>
  </svg>`;
}

function home() {
  const asOf=today();
  const goal=data.plan.length;
  const count=periodWorkouts(data.workouts,asOf,muscleRange,data.trainingPlan?.phaseSchedule??[]).currentWeek.completed;
  const weightTrend=measurementTrend(data.measurements,'weight',asOf,muscleRange);
  return `<div class="hero">
    <div><h1>Tréninkový deník</h1><p>${escape(data.phase)} · ${escape(data.trainingPlan?.name ?? 'Full Body 3× + Upper 1×')}</p></div>
    <button data-page="work">Zapsat trénink</button>
  </div>
  <div class="overview-period"><h2>Období přehledu</h2>${dashboardRangeTabs()}</div>
  <div class="overview-top">
    ${overviewMeasurementMetric('weight','Hmotnost','kg')}
    <div class="card metric"><span>Tento týden</span><strong>${count}<small> / ${goal}</small></strong>
      <div class="bar" aria-label="${count} tréninků v tomto týdnu"><i style="width:${Math.min(count / goal * 100, 100)}%"></i></div>
    </div>
  </div>
  ${overviewMeasurements()}
  ${muscleDashboard(false)}
  <div class="two section">
    <section class="card"><div class="sectionhead"><h2>Trend hmotnosti</h2><span class="pill">kg</span></div>
      ${renderChart(weightTrend.points, 'value', 'Hmotnost', 'kg')}
      <button class="secondary small" data-page="measure">Nové měření</button>
    </section>
    <section class="card"><div class="sectionhead"><h2>Tréninkový split</h2><button class="secondary small" data-page="plan">Zobrazit plán</button></div>
      ${data.plan.map((name, i) => `<div class="listrow"><h3>${escape(name)}</h3>
        <button class="secondary small" data-action="day" data-value="${i}" aria-label="Otevřít ${escape(name)}">Otevřít</button>
      </div>`).join('')}
    </section>
  </div>`;
}

function seriesText(set) {
  const count = set.durationSeconds == null ? set.reps + ' opak.' : set.durationSeconds + ' s';
  const weight = set.kg == null ? '' : set.kg === 0 ?
    ' · BW' + (set.bodyWeightKg == null ? '' : ' ' + decimal.format(set.bodyWeightKg) + ' kg') :
    ' · ' + decimal.format(set.kg) + ' kg';
  return `${count}${weight}${set.rpe == null ? '' : ' · RPE ' + decimal.format(set.rpe)}${set.rir == null ? '' : ' · RIR ' + decimal.format(set.rir)}`;
}

function exerciseRows(exercises, draft = false) {
  return exercises.map((exercise, index) => `<div class="listrow"><div><b>${escape(exercise.name)}</b> · <small class="inline-label">${escape(currentCatalog().find(e=>exerciseKey(e.name)===exerciseKey(exercise.name))?.part??'Nezařazeno')}</small>
    <small>${exercise.sets.map(seriesText).join(' / ')}</small>${exercise.note ? `<small>${escape(exercise.note)}</small>` : ''}</div>
    ${draft ? `<div class="actions entry-actions">
      <button class="secondary small" data-action="edit-exercise" data-value="${index}">Upravit</button>
      <button class="danger small" data-action="remove-exercise" data-value="${index}">Odebrat</button>
    </div>` : ''}
  </div>`).join('');
}

function manualWorkout() {
  const legacy = workout.sets.some(set => set.rir !== '') || workout.exercises.some(exercise => exercise.sets.some(set => set.rir != null));
  return `<section class="card section"><h2>${workout.editing ? 'Úprava tréninku' : 'Ruční zápis tréninku'}</h2>
      <div class="formgrid"><label>Datum<input type="date" data-draft="date" value="${escape(workout.date)}"></label>
      <label>Název tréninku<input data-draft="dayName" maxlength="120" value="${escape(workout.dayName)}"></label></div>
      <div class="formgrid"><label class="full">Cvik<input data-draft="name" list="manual-exercise-library" maxlength="120" placeholder="Např. incline multipress" value="${escape(workout.name)}"></label><datalist id="manual-exercise-library">${exerciseNames(data).map(name=>`<option value="${escape(name)}"></option>`).join('')}</datalist></div>
      <div class="setrow timed-setrow sethead ${legacy ? 'legacy-setrow' : ''}" aria-hidden="true"><span>Série</span><span>kg</span><span>Opak.</span><span>Sek.</span><span>RPE</span>${legacy ? '<span>RIR</span>' : ''}</div>
      ${workout.sets.map((set, i) => `<div class="setrow timed-setrow ${legacy ? 'legacy-setrow' : ''}"><b>${i + 1}</b>
        ${[['kg', 'váha v kg', 0, 1500, 'any'], ['reps', 'opakování', 1, 1000, 1],
          ['durationSeconds', 'čas v sekundách', 1, 86400, 1], ['rpe', 'RPE', 0, 10, 'any'],
          ...(legacy ? [['rir', 'historické RIR', 0, 100, 1]] : [])].map(([key, title, min, max, step]) =>
          `<input type="number" min="${min}" max="${max}" step="${step}" inputmode="${['kg', 'rpe'].includes(key) ? 'decimal' : 'numeric'}"
          aria-label="Série ${i + 1}, ${title}" value="${escape(set[key])}" data-set="${i}" data-field="${key}">`).join('')}
        <button class="secondary" aria-label="Odebrat sérii ${i + 1}" data-action="remove-set" data-value="${i}">×</button>
      </div>`).join('')}
      <label>Poznámka ke cviku<input data-draft="exerciseNote" maxlength="2000" value="${escape(workout.exerciseNote)}"></label>
      <div class="actions"><button class="secondary small" data-action="add-set">Přidat sérii</button>
        <button data-action="add-exercise">${workout.editExercise == null ? 'Přidat cvik' : 'Uložit úpravu cviku'}</button>
        ${workout.editExercise == null ? '' : '<button class="secondary" data-action="cancel-exercise">Zrušit úpravu cviku</button>'}</div>
      <p class="notice">Zadej opakování nebo sekundy. Pro vlastní váhu zadej 0 kg. Neznámou zátěž nech prázdnou.</p>
    </section>
    <section class="card section"><h2>${workout.editing ? 'Upravené cviky' : 'Aktuální trénink'}</h2>
      ${exerciseRows(workout.exercises, true) || '<p class="empty">Přidej první cvik.</p>'}
      <label>Poznámky / tempo<textarea rows="2" maxlength="2000" data-draft="note">${escape(workout.note)}</textarea></label>
      <div class="actions"><button data-action="save-workout">Uložit trénink</button>
        <button class="secondary" data-action="cancel-workout">Zavřít ruční zápis</button></div>
    </section>`;
}

function workoutHistory(title, rows, readOnly = false) {
  return `<section class="section"><h2>${title}</h2>
      ${ascending(rows).reverse().map(row => `<details class="card space workout-history">
        <summary><b>${escape(row.day)}</b> <span>${dateText(row.date)} · ${seriesCount(row.exercises.reduce((total, exercise) => total + exercise.sets.length, 0))}
        ${row.elapsedSeconds == null ? '' : ' · ' + formatWorkoutTime(row.elapsedSeconds)}</span></summary>
        ${exerciseRows(row.exercises)}${row.note ? `<small>${escape(row.note)}</small>` : ''}
        ${readOnly ? '' : `<div class="actions"><button class="secondary small" data-action="edit-workout" data-value="${escape(row.id)}">Upravit trénink</button>
          <button class="danger small" data-action="delete-workout" data-value="${escape(row.id)}">Smazat</button></div>`}
      </details>`).join('') || '<p class="muted space">Zatím bez záznamů.</p>'}
    </section>`;
}

const exerciseDraft = () => ({ name: '', sets: defaultSets(), exerciseNote: '', editExercise: null });
const hasExerciseDraft = () => workout.name.trim() || workout.exerciseNote.trim() ||
  workout.sets.some(set => Object.values(set).some(value => value !== ''));
const inBounds = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

function addExercise() {
  const sets = workout.sets.filter(set => Object.values(set).some(value => value !== '')).map(set => ({
    kg: number(set.kg), reps: number(set.reps), durationSeconds: number(set.durationSeconds),
    rpe: number(set.rpe), rir: number(set.rir),
    ...(number(set.kg) === 0 && set.bodyWeightKg !== '' ? { bodyWeightKg: number(set.bodyWeightKg) } : {}),
  }));
  const allValid = sets.every(({ kg, reps, durationSeconds, rir, rpe }) =>
    (kg == null || (Number.isFinite(kg) && kg >= 0 && kg <= 1500)) &&
    (reps == null ? inBounds(durationSeconds, 1, 86400) : durationSeconds == null && inBounds(reps, 1, 1000)) &&
    (rir == null || inBounds(rir, 0, 100)) && (rpe == null || (Number.isFinite(rpe) && rpe >= 0 && rpe <= 10)));
  if (!workout.name.trim() || !sets.length || !allValid) {
    return toast('Doplň název cviku a u každé série zadej opakování nebo čas v sekundách.', true);
  }
  if (workout.editExercise == null && workout.exercises.length >= 40) return toast('V tréninku už je 40 cviků.', true);
  const exercise = { name: workout.name.trim(), note: workout.exerciseNote.trim(), sets };
  workout.exercises.splice(workout.editExercise ?? workout.exercises.length, workout.editExercise == null ? 0 : 1, exercise);
  Object.assign(workout, exerciseDraft());
  render();
  $('[data-draft="name"]').focus();
  toast('Cvik uložen do rozpracovaného tréninku');
}

function editExercise(index) {
  if (hasExerciseDraft()) return toast('Nejdřív dokonči rozepsaný cvik.', true);
  const exercise = workout.exercises[index];
  workout.name = exercise.name;
  workout.exerciseNote = exercise.note ?? '';
  workout.editExercise = index;
  workout.sets = exercise.sets.map(set => Object.fromEntries(
    Object.keys(emptySet()).map(key => [key, String(set[key] ?? '')])
  ));
  render();
  $('[data-draft="name"]').focus();
}

function startWorkoutEdit(id) {
  if ((workout.exercises.length || hasExerciseDraft() || workout.note.trim()) &&
      !window.confirm('Otevřením jiného tréninku zahodíš současný rozpracovaný zápis. Pokračovat?')) return;
  const row = data.workouts.find(row => row.id === id);
  manualWorkoutOpen = true;
  workout = { ...freshWorkout(), id, editing: true, revision: row.revision ?? null,
    dayName: row.day, date: row.date, note: row.note ?? '', exercises: structuredClone(row.exercises) };
  openPage('work');
}

function saveWorkout(button) {
  if (hasExerciseDraft()) return toast('Nejdřív ulož rozepsaný cvik.', true);
  if (!workout.exercises.length || !workout.date || !workout.dayName.trim()) return toast('Doplň název, cvik a datum.', true);
  workout.id ??= crypto.randomUUID();
  const editing = workout.editing;
  const record = {
    id: workout.id, date: workout.date, day: workout.dayName, exercises: workout.exercises, note: workout.note,
    ...(editing ? { expectedRevision: workout.revision } : {}),
  };
  return change(button, editing ? 'workouts/' + workout.id : 'workouts', editing ? 'PATCH' : 'POST', row => {
    replaceRecord('workouts', row, 'id');
    workout = { ...freshWorkout(), dayName: workout.dayName };
    manualWorkoutOpen = false;
  }, 'Trénink uložen', record);
}

function replaceRecord(kind, row, field = 'date') {
  data[kind] = [...data[kind].filter(item => item[field] !== row[field]), row];
}

function fieldsHTML(fields, entry, measure) {
  return fields.map(([key, label, unit]) => {
    const [min, max, step] = measure ? [0.1, key === 'bodyfat' ? 100 : 500, 0.01] : [0, 100000, 1];
    return `<label>${label} (${unit})<input name="${key}" type="number" inputmode="${measure ? 'decimal' : 'numeric'}"
      min="${min}" max="${max}" step="${step}" placeholder="–" value="${escape(entry?.[key])}"></label>`;
  }).join('');
}

function dailyForm(kind, fields, entry) {
  const measure = kind === 'measurements';
  return `<form data-kind="${kind}">
    <div class="formgrid">
      <label class="full">Datum<input name="date" type="date" required value="${escape(entry?.date ?? today())}" ${entry ? 'readonly' : ''}></label>
      ${fieldsHTML(fields, entry, measure)}
      ${measure ? `<label class="full">Poznámka<textarea name="note" rows="2" maxlength="2000" placeholder="Třeba podmínky měření nebo InBody">${escape(entry?.note)}</textarea></label>` : ''}
    </div>
    <div class="actions">
      <button type="submit">${measure ? 'Uložit měření' : 'Uložit výživu'}</button>
      ${entry ? `<button type="button" class="secondary" data-action="cancel-edit" data-value="${kind}">Zrušit úpravu</button>` : ''}
    </div>
  </form>`;
}

function entryActions(kind, date) {
  return `<div class="actions entry-actions">
    <button class="secondary small" data-action="edit" data-kind="${kind}" data-value="${escape(date)}">Upravit</button>
    <button class="danger small" data-action="delete-entry" data-kind="${kind}" data-value="${escape(date)}">Smazat</button>
  </div>`;
}

function measure() {
  return `${heading('Tělesné míry', 'Zapiš hmotnost nebo obvody, které chceš sledovat.')}
    ${measurementDashboard()}
    <section class="card section" id="entry"><h2>${editMeasure ? 'Upravit měření' : 'Nové měření'}</h2>
      ${dailyForm('measurements', measureFields, editMeasure)}
    </section>
    <section class="section"><h2>Historie měření</h2>
      ${ascending(data.measurements).reverse().map(row => `<div class="card space">
        <div class="sectionhead"><b>${dateText(row.date)}</b>${entryActions('measurements', row.date)}</div>
        <div class="formgrid">
          ${measureFields.filter(([key]) => row[key] != null).map(([key, label, unit]) =>
            `<div><small>${label}</small><h3>${decimal.format(row[key])} ${unit}</h3></div>`).join('')}
        </div>${row.note ? `<small>${escape(row.note)}</small>` : ''}
      </div>`).join('') || '<p class="empty">Zatím bez měření.</p>'}
    </section>`;
}

function saveDaily(event) {
  const { kind } = event.target.dataset;
  if (!kind) return;
  event.preventDefault();
  const source = new FormData(event.target);
  const measuring = kind === 'measurements';
  const fields = measuring ? measureFields : nutritionFields;
  const record = { date: source.get('date') };
  const previous = measuring ? editMeasure : editNutrition;
  for (const [key] of fields) {
    if (source.get(key) !== '') record[key] = Number(source.get(key));
    else if (previous?.[key] != null) record[key] = null;
  }
  if (!fields.some(([key]) => record[key] != null)) return toast('Vyplň alespoň jednu hodnotu.', true);
  if (measuring && (source.get('note').trim() || editMeasure)) record.note = source.get('note');
  return change(event.submitter ?? event.target.querySelector('button'), kind, 'POST', row => {
    replaceRecord(kind, row);
    if (measuring) editMeasure = null;
    else editNutrition = null;
  }, measuring ? 'Měření uloženo' : 'Výživa uložena', record);
}

function progress() {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - range + 1);
  const rows = range === 0 ? data.measurements : data.measurements.filter(row => row.date >= dateKey(cutoff) && row.date <= today());
  const workouts = completedWorkouts().filter(row => range === 0 || (row.date >= dateKey(cutoff) && row.date <= today()));
  const sets = workouts.flatMap(row => row.exercises.flatMap(exercise => exercise.sets));
  const tonnage = sets.reduce((sum, set) => sum + (set.kg ?? 0) * (set.reps ?? 0), 0);
  const bodyweightVolume = sets.reduce((sum, set) => sum + (set.bodyWeightKg ?? 0) * (set.reps ?? 0), 0);
  return `${heading('Progres', 'Vývoj tělesných měr a souhrn tréninků.')}
    <div class="tabs" aria-label="Období">${[7, 30, 60, 90, 0].map(days =>
      `<button class="small ${range === days ? '' : 'secondary'}" aria-pressed="${range === days}"
        data-action="range" data-value="${days}">${days ? days + ' dní' : 'Vše'}</button>`).join('')}</div>
    <div class="two section">
      ${measureFields.filter(([key]) => measurementReadings(rows, key).length).map(([key, label, unit]) => {
        const readings = measurementReadings(rows, key);
        const change = readings.at(-1)[key] - readings[0][key];
        const diff = Math.round(change * 100) / 100;
        return `<section class="card"><div class="sectionhead"><h2>${label}</h2>
          ${readings.length > 1 ? `<span class="pill">${diff > 0 ? '+' : ''}${decimal.format(diff)} ${unit}</span>` : ''}
          </div>${renderChart(readings, key, label, unit)}<small>Počet měření: ${readings.length}</small></section>`;
      }).join('') || '<p class="empty">V tomto období zatím nejsou žádná měření.</p>'}
    </div>
    <section class="card section"><h2>Tréninkové statistiky</h2>
      <div class="listrow"><span>Uložené tréninky</span><b>${workouts.length}</b></div>
      <div class="listrow"><span>Pracovní série</span><b>${sets.length}</b></div>
      <div class="listrow"><span>Evidovaná tonáž</span><b>${decimal.format(tonnage)} kg</b></div>
      ${bodyweightVolume ? `<div class="listrow"><span>Evidovaný objem BW</span><b>${decimal.format(bodyweightVolume)} kg</b></div>` : ''}
      <small>Tonáž počítá externí zátěž. Objem BW vychází z tělesné hmotnosti uložené u série.</small>
    </section>`;
}

const weekdays = [
  ['Monday', 'Pondělí'], ['Tuesday', 'Úterý'], ['Wednesday', 'Středa'],
  ['Thursday', 'Čtvrtek'], ['Friday', 'Pátek'], ['Saturday', 'Sobota'], ['Sunday', 'Neděle'],
];
const dayLabel = day => weekdays.find(([key]) => day === key)?.[1] ?? '';
const repRange = exercise => exercise.repsMin === exercise.repsMax ? exercise.repsMin : exercise.repsMin + '–' + exercise.repsMax;
const newExercise = () => ({ exercise: '', sets: 2, repsMin: 8, repsMax: 12, referenceWeightKg: null, deloadSets: null });
const newDay = (day = 'Monday', name = '') => ({ day, name, focus: '', exercises: [newExercise()] });
const newPhase = () => ({ from: today(), to: today(), phase: '' });

function planView() {
  if (planDraft) return planEditor();
  const saved = data.trainingPlan;
  return `${heading('Tréninkový plán', saved ? escape(saved.name) : 'Cviky, rozsahy opakování a rozpis deloadu.')}
    <div class="actions">
      <button data-action="edit-plan">${saved ? 'Upravit plán' : 'Vytvořit plán'}</button>
      <button class="secondary" data-page="work">Zpět k tréninku</button>
    </div>
    ${!saved ? '<div class="card section empty">Detailní plán zatím není uložený. Můžeš ho vytvořit, poslat z chatu nebo importovat ve Výživě a datech.</div>' :
      `<div class="two section">
        ${saved.days.map((day, i) => `<section class="card">
          <div class="sectionhead"><div><p class="muted">${dayLabel(day.day)}</p><h2>${escape(day.name)}</h2></div>
          <button class="secondary small" data-action="day" data-value="${i}">Zapsat trénink</button></div>
          ${day.focus ? `<p class="muted">${escape(day.focus)}</p>` : ''}
          ${day.exercises.map(exercise => `<div class="listrow"><div><b>${escape(exercise.exercise)}</b>
            <small>${exercise.sets} × ${repRange(exercise)} opak. ${exercise.referenceWeightKg == null ? '' :
              '· ref. ' + (exercise.referenceWeightKg ? decimal.format(exercise.referenceWeightKg) + ' kg' : 'vlastní váha')}</small></div>
            ${exercise.deloadSets == null ? '' : `<small class="deload-count">Deload ${exercise.deloadSets} sérií</small>`}
          </div>`).join('')}
        </section>`).join('')}
      </div>
      <section class="card section"><h2>Období a deload</h2>
        <p class="muted space">Týdně ${saved.weeklyWorkingSets} pracovních sérií${saved.weeklyDeloadSets ? ' · ' + saved.weeklyDeloadSets + ' při deloadu' : ''}</p>
        ${saved.phaseSchedule.map(period => `<div class="listrow"><b>${escape(period.phase)}</b>
          <small>${dateText(period.from)} – ${dateText(period.to)}</small></div>`).join('')}
        ${saved.notes.length ? `<ul>${saved.notes.map(note => `<li>${escape(note)}</li>`).join('')}</ul>` : ''}
      </section>`}`;
}

function readPlanEditor(form) {
  const values = new FormData(form);
  return {
    name: values.get('name'),
    notes: values.get('notes').split('\n').map(note => note.trim()).filter(Boolean),
    days: planDraft.days.map((day, i) => ({
      day: values.get('day-' + i), name: values.get('day-name-' + i), focus: values.get('focus-' + i),
      exercises: day.exercises.map((_, j) => {
        const get = key => values.get(key + '-' + i + '-' + j);
        return {
          exercise: get('exercise'),
          sets: number(get('sets')), repsMin: number(get('repsMin')), repsMax: number(get('repsMax')),
          referenceWeightKg: number(get('referenceWeightKg')), deloadSets: number(get('deloadSets')),
        };
      }),
    })),
    phaseSchedule: planDraft.phaseSchedule.map((_, i) => ({
      from: values.get('from-' + i), to: values.get('to-' + i), phase: values.get('phase-' + i),
    })),
  };
}

function planEditor() {
  const bench = planDraft;
  const exerciseFields = [
    ['exercise', 'Název cviku', '', '', ''],
    ['sets', 'Série', 1, 30, 1],
    ['repsMin', 'Opakování od', 1, 1000, 1],
    ['repsMax', 'Opakování do', 1, 1000, 1],
    ['referenceWeightKg', 'Ref. váha (kg)', 0, 1500, 'any'],
    ['deloadSets', 'Série při deloadu', 0, 30, 1],
  ];
  return `${heading('Upravit plán', 'Referenční váha se v deníku zobrazuje jako vodítko.')}
    <form id="plan-editor" class="section">
      <section class="card"><label>Název plánu<input name="name" required maxlength="160" value="${escape(bench.name)}"></label></section>
      ${bench.days.map((day, i) => `<section class="card section">
        <div class="sectionhead"><h2>${escape(day.name || 'Nový tréninkový den')}</h2>
          <button type="button" class="danger small" data-action="plan-day-remove" data-value="${i}" ${bench.days.length < 2 ? 'disabled' : ''}>Odebrat den</button></div>
        <div class="formgrid"><label>Den<select name="day-${i}">${weekdays.map(([value, title]) =>
          `<option value="${value}" ${day.day === value ? 'selected' : ''}>${title}</option>`).join('')}</select></label>
          <label>Název tréninkového dne<input name="day-name-${i}" required maxlength="120" value="${escape(day.name)}"></label>
          <label class="full">Zaměření<input name="focus-${i}" maxlength="300" value="${escape(day.focus)}"></label></div>
        ${day.exercises.map((exercise, j) => `<fieldset class="plan-fieldset">
          <legend>${escape(exercise.exercise || 'Nový cvik')}</legend>
          <div class="formgrid">
            ${exerciseFields.map(([key, title, min, max, step]) => `<label class="${key === 'exercise' ? 'full' : ''}">${title}
              <input name="${key}-${i}-${j}" ${key === 'exercise' ? 'maxlength="120" required' :
                `type="number" min="${min}" max="${max}" step="${step}" ${['referenceWeightKg', 'deloadSets'].includes(key) ? '' : 'required'}`}
                value="${escape(exercise[key])}"></label>`).join('')}
          </div><button type="button" class="danger small" data-action="plan-exercise-remove" data-value="${i}/${j}"
            ${day.exercises.length < 2 ? 'disabled' : ''}>Odebrat cvik</button>
        </fieldset>`).join('')}
        <div class="actions"><button type="button" class="secondary small" data-action="plan-exercise-add" data-value="${i}">Přidat cvik</button></div>
      </section>`).join('')}
      <div class="actions"><button type="button" class="secondary small" data-action="plan-day-add">Přidat den</button></div>
      <section class="card section"><h2>Období a poznámky</h2>
        ${bench.phaseSchedule.map((period, i) => `<fieldset class="plan-fieldset"><legend>${escape(period.phase || 'Nové období')}</legend>
          <div class="formgrid">
            <label class="full">Název období<input name="phase-${i}" required maxlength="120" value="${escape(period.phase)}"></label>
            <label>Od<input type="date" name="from-${i}" required value="${escape(period.from)}"></label>
            <label>Do<input type="date" name="to-${i}" required value="${escape(period.to)}"></label>
          </div><button type="button" class="danger small" data-action="plan-phase-remove" data-value="${i}">Odebrat období</button>
        </fieldset>`).join('')}
        <div class="actions"><button type="button" class="secondary small" data-action="plan-phase-add">Přidat období</button></div>
        <label class="space">Poznámky (jedna na řádek)<textarea name="notes" rows="5">${escape(bench.notes.join('\n'))}</textarea></label>
      </section>
      <div class="actions"><button type="submit">Uložit plán</button>
        <button type="button" class="secondary" data-action="plan-cancel">Zrušit úpravy</button></div>
    </form>`;
}

function changePlanEditor(action, value) {
  const next = readPlanEditor($('#plan-editor'));
  const [day, exercise] = (value ?? '').split('/').map(Number);
  switch (action) {
    case 'plan-day-add':
      if (next.days.length >= 14) return toast('Plán už má 14 dnů.', true);
      next.days.push(newDay());
      break;
    case 'plan-day-remove': next.days.splice(day, 1); break;
    case 'plan-exercise-add':
      if (next.days[day].exercises.length >= 40) return toast('Tréninkový den už má 40 cviků.', true);
      next.days[day].exercises.push(newExercise());
      break;
    case 'plan-exercise-remove': next.days[day].exercises.splice(exercise, 1); break;
    case 'plan-phase-add':
      if (next.phaseSchedule.length >= 40) return toast('Plán už má 40 období.', true);
      next.phaseSchedule.push(newPhase());
      break;
    case 'plan-phase-remove': next.phaseSchedule.splice(day, 1); break;
  }
  planDraft = next;
  render();
}

function savePlanEditor(event) {
  event.preventDefault();
  planDraft = readPlanEditor(event.target);
  return change(event.submitter ?? event.target.querySelector('button[type="submit"]'), 'plan', 'PUT', result => {
    Object.assign(data, result);
    planDraft = null;
  }, 'Tréninkový plán uložen', planDraft);
}

async function importFile(event) {
  event.preventDefault();
  if (busy) return;
  const file = event.target.elements.file.files[0];
  if (!file) return;
  if (file.size > 200000) return toast('Soubor je příliš velký. Rozděl ho na menší části.', true);
  let input;
  try {
    const parsed = JSON.parse(await file.text());
    if (!Array.isArray(parsed.workouts) && !parsed.trainingPlan) throw new Error();
    input = { format: parsed.format, workouts: parsed.workouts ?? [], trainingPlan: parsed.trainingPlan };
  } catch {
    return toast('Vyber platný JSON soubor s tréninky nebo plánem.', true);
  }
  return change(event.submitter ?? event.target.querySelector('button'), 'import', 'POST', result => {
    const { phase, plan, trainingPlan, workouts } = result;
    Object.assign(data, { phase, plan, trainingPlan, workouts });
  }, result => 'Importováno: ' + result.imported + ' · duplicity: ' + result.skipped +
    (result.planImported ? ' · plán uložen' : ''), input);
}

function more() {
  return `${heading('Výživa a data', 'Denní příjem, import a zálohy tréninkového deníku.')}
    <section class="card section" id="entry"><h2>${editNutrition ? 'Upravit výživu' : 'Zapsat výživu'}</h2>
      ${dailyForm('nutrition', nutritionFields, editNutrition)}
      ${ascending(data.nutrition).reverse().map(row => `<div class="listrow"><div><b>${dateText(row.date)}</b>
        <small>${row.kcal ?? '–'} kcal · B ${row.protein ?? '–'} / S ${row.carbs ?? '–'} / T ${row.fat ?? '–'} g</small></div>
        ${entryActions('nutrition', row.date)}
      </div>`).join('')}
    </section>
    <section class="card section"><h2>Databáze cviků</h2><button class="secondary" data-page="catalog">Spravovat cviky a partie</button></section>
    <section class="card section"><h2>Data a zálohy</h2>
      <p class="muted space">Záznamy z webu a z aplikace FitFuel Training Lab v ChatGPT se ukládají do stejného deníku.</p>
      <div class="actions">
        <button data-action="export-json">Export JSON</button>
        <button class="secondary" data-action="export-csv">Export měření CSV</button>
      </div>
      <form class="space" id="import-form">
        <label>Import tréninků nebo plánu (JSON)<input name="file" type="file" accept=".json,application/json" required></label>
        <div class="actions"><button class="secondary" type="submit">Importovat</button></div>
      </form>
    </section>`;
}

function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportMeasurements() {
  const columns = ['date', ...measureFields.map(([key]) => key)];
  const rows = ascending(data.measurements).map(row => columns.map(key => row[key] ?? '').join(';'));
  download('fitfuel-mereni.csv', '\ufeff' + [columns.join(';'), ...rows].join('\n'), 'text/csv;charset=utf-8');
}

function deleteRecord(button, kind, value, question, key = 'date') {
  if (!window.confirm(question)) return;
  return change(button, kind + '/' + encodeURIComponent(value), 'DELETE', () => {
    data[kind] = data[kind].filter(item => item[key] !== value);
    if (kind === 'measurements' && editMeasure?.date === value) editMeasure = null;
    if (kind === 'nutrition' && editNutrition?.date === value) editNutrition = null;
  }, 'Záznam smazán');
}

function render() {
  view.innerHTML = ({ home, work, measure, progress, more, plan: planView, catalog: catalogView })[page]();
  nav.innerHTML = tabs.map(([target, name, icon]) => `<button class="${page === target ? 'active' : ''}"
    data-page="${target}" aria-current="${page === target ? 'page' : 'false'}">
    <svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>${name}</button>`).join('');
}

function onClick(event) {
  const button = event.target.closest('button');
  if (!button || busy) return;
  const { page: target, action, kind, value } = button.dataset;
  if (target) return openPage(target);
  switch (action) {
    case 'day':
      selectedPreset = data.plan[Number(value)];
      workout.dayName = selectedPreset;
      if (!data.trainingPlan) manualWorkoutOpen = true;
      return openPage('work');
    case 'manual-workout':
      manualWorkoutOpen = !manualWorkoutOpen;
      return render();
    case 'add-set':
      if (workout.sets.length >= 30) return toast('U cviku už je 30 sérií.', true);
      workout.sets.push(emptySet());
      return render();
    case 'remove-set':
      workout.sets.splice(Number(value), 1);
      return render();
    case 'add-exercise':
      return addExercise();
    case 'edit-exercise':
      return editExercise(Number(value));
    case 'cancel-exercise':
      Object.assign(workout, exerciseDraft());
      return render();
    case 'edit-workout':
      return startWorkoutEdit(value);
    case 'cancel-workout':
      if ((workout.exercises.length || hasExerciseDraft() || workout.note.trim()) &&
          !window.confirm('Zahodit změny v ručním zápisu?')) return;
      workout = freshWorkout();
      manualWorkoutOpen = false;
      return render();
    case 'remove-exercise':
      if (workout.editExercise != null) return toast('Nejdřív dokonči úpravu otevřeného cviku.', true);
      workout.exercises.splice(Number(value), 1);
      return render();
    case 'save-workout':
      return saveWorkout(button);
    case 'delete-workout':
      return deleteRecord(button, 'workouts', value, 'Smazat tento trénink?', 'id');
    case 'edit-plan':
      planDraft = data.trainingPlan ? structuredClone(data.trainingPlan) : {
        name: '', notes: [], phaseSchedule: [],
        days: data.plan.map((name, i) => newDay(['Monday', 'Wednesday', 'Friday', 'Saturday'][i] ?? 'Monday', name)),
      };
      return render();
    case 'plan-cancel':
      planDraft = null;
      return render();
    case 'plan-day-add':
    case 'plan-day-remove':
    case 'plan-exercise-add':
    case 'plan-exercise-remove':
    case 'plan-phase-add':
    case 'plan-phase-remove':
      return changePlanEditor(action, value);
    case 'range':
      range = Number(value);
      return render();
    case 'muscle-range':
      muscleRange = Number(value); muscleExpanded=''; return render();
    case 'muscle-expand':
      muscleExpanded=muscleExpanded===value?'':value; return render();
    case 'catalog-unknown':
      catalogPart='Nezařazeno'; catalogQuery=''; return openPage('catalog');
    case 'catalog-edit':
      catalogEdit=currentCatalog().find(e=>exerciseKey(e.name)===value); render(); $('#catalog-editor').scrollIntoView({block:'start'}); return;
    case 'catalog-cancel':
      catalogEdit=null; return render();
    case 'strength-range':
      strengthRange = Number(value);
      return render();
    case 'strength-exercise':
      strengthSelected = value;
      return render();
    case 'edit': {
      const row = data[kind].find(item => item.date === value);
      if (kind === 'measurements') editMeasure = row;
      else editNutrition = row;
      render();
      $('#entry').scrollIntoView({ block: 'start' });
      $('#entry input:not([readonly])')?.focus({ preventScroll: true });
      return;
    }
    case 'cancel-edit':
      if (kind === 'measurements') editMeasure = null;
      else editNutrition = null;
      return render();
    case 'delete-entry':
      return deleteRecord(button, kind, value, 'Smazat tento záznam?');
    case 'export-json':
      return download('fitfuel-zaloha.json', JSON.stringify(data, null, 2), 'application/json');
    case 'export-csv':
      return exportMeasurements();
    default:
      return sessionAction(action, value, button);
  }
}

document.addEventListener('click', onClick);
view.addEventListener('submit', event => {
  if (event.target.id === 'catalog-form') return saveCatalog(event);
  if (event.target.id === 'plan-editor') return savePlanEditor(event);
  if (event.target.id === 'daily-editor') return saveDailyEditor(event);
  if (event.target.id === 'import-form') return importFile(event);
  return saveDaily(event);
});
view.addEventListener('input', ({ target }) => {
  if(target.id==='catalog-query'){catalogQuery=target.value; $('#catalog-list').innerHTML=catalogList();return;}
  const { draft, set, field, sessionIndex, sessionField } = target.dataset;
  if (draft) workout[draft] = target.value;
  if (set !== undefined) workout.sets[Number(set)][field] = target.value;
  if (sessionIndex !== undefined) {
    session.exercises[session.index].sets[Number(sessionIndex)][sessionField] = target.value;
    persistSession();
  }
  if (target.id === 'session-note') {
    session.note = target.value;
    persistSession();
  }
  if (target.id === 'session-bodyweight') {
    session.bodyWeight = target.value;
    persistSession();
  }
});
view.addEventListener('change', ({ target }) => {
  if(target.id==='catalog-part'){catalogPart=target.value;$('#catalog-list').innerHTML=catalogList();return;}
  if (target.id === 'strength-select') { strengthSelected = target.value; return render(); }
  if (target.id === 'strength-reps') { strengthMinReps = Number(target.value); return render(); }
  if (target.dataset.dailyCount !== undefined) return resizeDailyExercise(target);
  if (target.form?.id === 'daily-editor' && target.name === 'date' && target.value) return changeDailyDate(target);
  if (target.id === 'session-date' && target.value && !busy) {
    sessionDate = target.value;
    selectedPreset = undefined;
    render();
  }
});
$('#retry').addEventListener('click', load);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refreshPage();
});
initFitfuelAuth();
