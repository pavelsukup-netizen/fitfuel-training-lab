'use strict';

const completedWorkouts = () => data.workouts.filter(row => row.recordType === 'completed');
const storedPlans = () => data.workouts.filter(row => row.recordType === 'plan');
const pragueDate = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague' }).format(new Date());
let sessionExerciseEditor = false;
const sessionFields = [
  ['kg', 'Váha (kg)', 0, 1500, 2.5],
  ['reps', 'Opakování', 1, 1000, 1],
  ['rpe', 'RPE', 0, 10, 0.5],
];

function selectedTraining() {
  const effective = dailyPlanFor(data, sessionDate);
  if (!['weekly', 'rest'].includes(effective.source)) return effective;
  const preset = data.trainingPlan?.days.find(item => item.name === selectedPreset);
  return preset ? presetForDate(data.trainingPlan, preset, sessionDate, data.workouts) : effective;
}

function work() {
  if (session) return activeSession();
  if (dailyDraft) return dailyPlanEditor();
  sessionDate ??= pragueDate();
  const presets = data.trainingPlan?.days ?? [];
  const plan = selectedTraining();
  const overridden = ['override', 'moved'].includes(plan.source);
  const total = plan.exercises.reduce((sum, item) => sum + item.targets.length, 0);
  return `<h1>Trénink</h1>
    <div class="actions"><button class="secondary" data-page="plan">Tréninkový plán</button><button class="secondary" data-page="catalog">Databáze cviků</button>
      <button class="secondary" data-action="manual-workout">${manualWorkoutOpen ? 'Skrýt ruční zápis' : 'Ruční zápis'}</button></div>
    ${manualWorkoutOpen ? manualWorkout() : `<section class="card section session-panel">
      <div class="sectionhead"><h2>Trénink na datum</h2><label>Datum<input type="date" id="session-date" value="${escape(sessionDate)}"></label></div>
      ${overridden ? '' : `<div class="session-presets">${presets.map((item, index) => `<button class="${plan.name === item.name ? '' : 'secondary'}"
        data-action="preset" data-value="${index}" aria-pressed="${plan.name === item.name}">
        <small>${dayLabel(item.day)}</small>${escape(item.name)}</button>`).join('')}</div>`}
      <div class="listrow"><div><h3>${escape(plan.name)}</h3>
        <small>${escape(plan.phase)}${plan.source === 'override' ? ' · Jednorázový plán' : ''}</small>
        <small>${exerciseCount(plan.exercises.length)} · ${seriesCount(total)}</small></div>
        ${total ? '<button data-action="start-session">Spustit trénink</button>' : ''}</div>
      ${total ? `
        <details class="space"><summary>Cviky v presetu</summary>
          ${plan.exercises.map(item => `<div class="listrow"><span>${escape(item.name)}</span><b>${seriesCount(item.targets.length)}</b></div>`).join('')}
        </details>` : ''}
      <div class="actions">
        ${plan.source === 'moved' ? `<button class="secondary" data-action="daily-destination">Přejít na ${dateText(plan.movedTo)}</button>` :
          `<button class="secondary" data-action="daily-edit">${plan.source === 'override' ? 'Upravit jednorázový plán' : 'Upravit tento den'}</button>
           ${plan.source === 'override' ? '' : '<button class="secondary" data-action="daily-edit" data-value="blank">Samostatný trénink</button>'}`}
        ${overridden ? '<button class="danger" data-action="daily-delete">Obnovit pravidelný split</button>' : ''}
      </div>
    </section>`}
    ${manualWorkoutOpen ? '' : muscleDashboard()+strengthDashboard()}
    ${workoutHistory('Dokončené tréninky', completedWorkouts())}
    ${storedPlans().length ? workoutHistory('Uložené cíle', storedPlans(), true) : ''}`;
}

function persistSession() {
  try {
    if (session) localStorage.setItem(sessionKey, JSON.stringify(session));
    else localStorage.removeItem(sessionKey);
    return true;
  } catch {
    toast('Prohlížeč nemůže uložit rozpracovaný trénink.', true);
    return false;
  }
}

const newSessionSet = (target = null, previous = {}) => ({
  target, kg: previous.kg ?? '', reps: previous.reps ?? '', rpe: '', confirmed: false,
});

function preferredBodyweight(name, date, targets = []) {
  const key = exerciseKey(name);
  const definition=(data.exerciseCatalog??[]).find(e=>exerciseKey(e.name)===key);
  if(definition && definition.mode!=='time' && ['custom','default'].includes(definition.source)) return definition.mode==='bw';
  for (const row of completedWorkouts().sort((a, b) => b.date.localeCompare(a.date))) {
    if (row.date > date) continue;
    const known = row.exercises.filter(item => exerciseKey(item.name) === key)
      .flatMap(item => item.sets).filter(set => set.kg != null);
    if (known.length) return known.every(set => set.kg === 0);
  }
  return targets.length > 0 && targets.every(target => target.kg === 0);
}

function measuredBodyweight(date) {
  const row = ascending(data.measurements).reverse().find(item => item.date <= date && item.weight > 0);
  return row ? String(row.weight) : '';
}

async function startSession(button) {
  const requestedDate = sessionDate;
  busy = true;
  refreshSequence++;
  button.disabled = true;
  try {
    const { sessionScope, ...latest } = await request('data');
    data = latest;
    const { exercises, phase, deload, name } = selectedTraining();
    if (!exercises.length) {
      render();
      return toast('Na toto datum už není naplánovaný trénink.', true);
    }
    session = {
      phase, deload, id: crypto.randomUUID(), date: requestedDate, day: name,
      bodyWeight: measuredBodyweight(requestedDate),
      planned: exercises.reduce((sum, item) => sum + item.targets.length, 0),
      exercises: exercises.map(({ name, referenceKg, targets }) => ({
        name, referenceKg, bodyweight: preferredBodyweight(name, requestedDate, targets),
        planned: targets.length, sets: targets.map(target => newSessionSet(target)),
      })),
      startedAt: Date.now(), index: 0, review: false, note: '',
    };
    return showSession();
  } catch (error) {
    toast(error.message, true);
  } finally {
    busy = false;
    button.disabled = false;
  }
}

function restoreSession(draft) {
  if (!draft || draft.planned !== undefined) return draft;
  // Keep active workouts created before sets and exercise order became editable.
  draft.planned = draft.exercises.reduce((sum, item) => sum + item.sets.length, 0);
  for (const exercise of draft.exercises) {
    exercise.planned = exercise.sets.length;
    exercise.sets.forEach((set, i) => {
      const target = exercise.targets[i];
      const [min, max = min] = String(target.reps).split('–').map(Number);
      set.target = { repsMin: min, repsMax: max, kg: target.kg };
    });
    delete exercise.targets;
  }
  return draft;
}

function elapsedText() {
  return formatWorkoutTime(sessionElapsed());
}

function sessionElapsed() {
  return Math.max(0, Math.floor((Date.now() - session.startedAt) / 1000));
}

function formatWorkoutTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  return [Math.floor(minutes / 60), minutes % 60, seconds % 60].map(value => String(value).padStart(2, '0')).join(':');
}

function sessionResults() {
  return session.exercises.flatMap(item => {
    const sets = item.sets.filter(set => set.confirmed).map(({ kg, reps, rpe, bodyWeightKg }) => ({
      kg: bodyWeightKg === undefined ? sessionNumber(kg) : 0,
      reps: sessionNumber(reps), rpe: sessionNumber(rpe),
      ...(bodyWeightKg == null ? {} : { bodyWeightKg }),
    }));
    return sets.length ? [{ name: item.name, sets }] : [];
  });
}

function sessionNumber(value) {
  const text = String(value).trim().replace(',', '.');
  if (!text) return null;
  return /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) ? Number(text) : NaN;
}

function lastPerformance(name) {
  const normalized = exerciseKey(name);
  const prior = [];
  for (const row of completedWorkouts().sort((a, b) => b.date.localeCompare(a.date))) {
    if (row.date > session.date) continue;
    const sets = row.exercises.filter(item => exerciseKey(item.name) === normalized).flatMap(item => item.sets);
    if (sets.length) prior.push({ row, sets });
  }
  if (!prior.length) return '<p class="muted">Zatím bez záznamu</p>';
  const [{ row, sets }] = prior;
  const records = prior.flatMap(item => item.sets);
  const maximum = value => records.reduce((best, set) => Math.max(best, value(set)), 0);
  const best = [
    [maximum(set => set.kg ?? 0), 'kg'],
    [maximum(set => set.reps ?? 0), 'opak.'],
    [maximum(set => (set.kg ?? 0) * (set.reps ?? 0)), 'kg objem série'],
    [maximum(set => (set.bodyWeightKg ?? 0) * (set.reps ?? 0)), 'kg objem série BW'],
  ].filter(([value]) => value).map(([value, unit]) => decimal.format(value) + ' ' + unit);
  return `<small>${dateText(row.date)} · ${escape(row.day)}</small><p>${sets.map(seriesText).join(' / ')}</p>
    ${best.length ? `<small>Osobní rekordy · ${best.join(' · ')}</small>` : ''}`;
}

function activeSession() {
  const exercise = session.exercises[session.index];
  const total = session.exercises.reduce((sum, item) => sum + item.sets.length, 0);
  const results = sessionResults();
  const confirmed = results.reduce((sum, item) => sum + item.sets.length, 0);
  const alreadySaved = completedWorkouts().some(row => row.id === session.id);
  const header = `<div class="card session-bar"><div><h1>${escape(session.day)}</h1>
    <small>${dateText(session.date)} · ${escape(session.phase)}</small></div>
    <time id="session-time" aria-label="Uplynulý čas">${elapsedText()}</time></div>`;
  if (alreadySaved) return `${header}<section class="card section"><h2>Trénink už je uložený</h2>
    <div class="actions"><button data-action="close-session">Zpět do deníku</button></div></section>`;
  if (session.review) return `${header}<section class="card section session-panel">
    <h2>Dokončení tréninku</h2><p class="space">${confirmed} z ${total} sérií potvrzeno.</p>
    <p class="muted">Původní plán · ${seriesCount(session.planned)}</p>
    ${confirmed < total ? '<p class="notice">Uloží se pouze potvrzené série.</p>' : ''}
    ${exerciseRows(results)}
    <label class="space">Poznámka<textarea rows="2" maxlength="2000" id="session-note">${escape(session.note)}</textarea></label>
    <div class="actions"><button class="secondary" data-action="resume-session">Zpět ke cviku</button>
      <button data-action="finish-session" ${confirmed ? '' : 'disabled'}>Uložit trénink</button></div>
  </section>`;
  if (!exercise) return `${header}<section class="card section session-panel">
    ${editSessionExercises()}<div class="actions"><button class="danger" data-action="discard-session">Zahodit trénink</button></div></section>`;
  return `${header}<section class="card section session-panel">
    <div class="sectionhead"><span class="muted">Cvik ${session.index + 1} z ${session.exercises.length}</span>
      <span class="pill">${confirmed}/${total} hotovo</span></div>
    <h2 class="session-exercise" tabindex="-1">${escape(exercise.name)}</h2>
    <p class="muted">Celkem plán ${session.planned} · aktuálně ${total} sérií</p>
    <div class="session-context">
      <div><h3>Dnešní cíl</h3><p>Plán ${exercise.planned} · aktuálně ${seriesCount(exercise.sets.length)}${session.deload ? ' · RPE 5–6' : ''}</p>
        ${exercise.referenceKg == null || !session.deload ? '' : `<small>Běžná referenční váha ${decimal.format(exercise.referenceKg)} kg</small>`}</div>
      <div><h3>Poslední výkon</h3>${lastPerformance(exercise.name)}</div>
    </div>
    <div class="actions" role="group" aria-label="Typ zátěže cviku">
      <button class="${exercise.bodyweight ? 'secondary' : ''}" aria-pressed="${!exercise.bodyweight}" data-action="session-load-mode" data-value="kg">Externí zátěž (kg)</button>
      <button class="${exercise.bodyweight ? '' : 'secondary'}" aria-pressed="${!!exercise.bodyweight}" data-action="session-load-mode" data-value="bw">Vlastní váha (BW)</button>
    </div>
    ${exercise.bodyweight ? `<label class="space session-bodyweight">Tělesná hmotnost pro BW (kg, volitelné)
      <input id="session-bodyweight" type="text" inputmode="decimal" maxlength="12" value="${escape(session.bodyWeight)}"></label>` : ''}
    ${exercise.sets.map((set, index) => sessionSet(set, index, exercise.sets.length, exercise.bodyweight)).join('')}
    <div class="actions"><button class="secondary" data-action="session-add-set">Přidat sérii</button>
      <button class="secondary" data-action="session-exercises">${sessionExerciseEditor ? 'Skrýt úpravy cviků' : 'Upravit cviky'}</button></div>
    ${sessionExerciseEditor ? editSessionExercises() : ''}
    <div class="session-navigation">
      <button class="secondary" data-action="session-step" data-value="-1" ${session.index === 0 ? 'disabled' : ''}>Předchozí cvik</button>
      ${session.index === session.exercises.length - 1 ? '<button data-action="review-session">Dokončit trénink</button>' :
        '<button data-action="session-step" data-value="1">Další cvik</button>'}
    </div>
    <div class="actions"><button class="secondary small" data-page="home">Přerušit a nechat rozpracované</button>
      ${session.index === session.exercises.length - 1 ? '' : '<button class="secondary small" data-action="review-session">Přejít k dokončení</button>'}
      <button class="danger small" data-action="discard-session">Zahodit</button></div>
  </section>`;
}

function sessionSet(set, index, total, bodyweight) {
  const { target } = set;
  const isBW = set.confirmed ? set.bodyWeightKg !== undefined || sessionNumber(set.kg) === 0 : bodyweight;
  return `<fieldset class="session-set ${set.confirmed ? 'confirmed' : ''}">
    <legend>Série ${index + 1} z ${total}${set.confirmed ? ' · Hotovo' : ''}</legend>
    <p class="session-target">${target ? 'Cíl · ' + targetText(target) + ' opak.' +
      (target.kg == null ? '' : target.kg === 0 ? ' · BW' : ' · ' + decimal.format(target.kg) + ' kg') : 'Série mimo původní plán'}</p>
    <h3>Skutečný výkon</h3>
    ${isBW ? `<p class="muted">Vlastní váha (BW)${set.confirmed && set.bodyWeightKg != null ? ' · ' + decimal.format(set.bodyWeightKg) + ' kg' : ''}</p>` : ''}
    <div class="session-fields${isBW ? ' bw-fields' : ''}">${sessionFields.filter(([key]) => !isBW || key !== 'kg').map(([key, label, , , step]) => `<div class="session-field">
      <label for="session-${index}-${key}">${label}</label>
      <div class="stepper">
        <button class="secondary" data-action="session-adjust" data-value="${index}/${key}/${-step}"
          aria-label="Snížit ${label}" ${set.confirmed ? 'disabled' : ''}>−</button>
        <input id="session-${index}-${key}" aria-label="Série ${index + 1}, ${label}" type="text"
          inputmode="${key === 'reps' ? 'numeric' : 'decimal'}" placeholder="–" maxlength="12"
          data-session-index="${index}" data-session-field="${key}" value="${escape(set[key])}" ${set.confirmed ? 'readonly' : ''}>
        <button class="secondary" data-action="session-adjust" data-value="${index}/${key}/${step}"
          aria-label="Zvýšit ${label}" ${set.confirmed ? 'disabled' : ''}>+</button>
      </div></div>`).join('')}</div>
    <div class="actions"><button class="${set.confirmed ? 'secondary' : ''} confirm-set" data-action="confirm-set"
      data-value="${index}">${set.confirmed ? 'Opravit sérii ' : 'Potvrdit sérii '}${index + 1}</button>
      <button class="danger small" aria-label="Odebrat sérii ${index + 1}" data-action="session-remove-set" data-value="${index}">Odebrat sérii</button></div>
  </fieldset>`;
}

function editSessionExercises() {
  const names = exerciseNames(data);
  return `<div class="space session-editor"><h3>Cviky v rozpracovaném tréninku</h3>
    ${session.exercises.map((item, i) => `<div class="space">
      <b>${i + 1}. ${escape(item.name)}</b> <small>${seriesCount(item.sets.length)}</small>
      <div class="actions">${moveControls('session-move', i, session.exercises.length)}
        <button class="secondary small" data-action="session-jump" data-value="${i}">Otevřít cvik</button>
        <button class="danger small" data-action="session-remove-exercise" data-value="${i}">Odebrat cvik</button></div></div>`).join('')}
    <label class="space">Databáze cviků<select id="session-library"><option value="">Vyber cvik</option>
      ${names.map(name => `<option value="${escape(name)}">${escape(name)} · ${escape(currentCatalog().find(e=>exerciseKey(e.name)===exerciseKey(name))?.part??'Nezařazeno')}</option>`).join('')}</select></label>
    <div class="actions"><button class="secondary" data-action="session-add-exercise">Přidat cvik</button>
      ${session.exercises.length ? '<button class="secondary" data-action="session-replace-exercise">Nahradit otevřený cvik</button>' : ''}</div></div>`;
}

function sessionEdit(action, value) {
  const { exercises, index } = session;
  const sets = exercises[index]?.sets;
  switch (action) {
    case 'session-load-mode':
      exercises[index].bodyweight = value === 'bw';
      session.bodyWeight ??= measuredBodyweight(session.date);
      return showSession(false);
    case 'session-exercises':
      sessionExerciseEditor = !sessionExerciseEditor;
      return render();
    case 'session-jump':
      session.index = Number(value);
      sessionExerciseEditor = false;
      return showSession();
    case 'session-add-set':
      if (sets.length >= maxWorkoutSets) return toast('U cviku už je 100 sérií.', true);
      sets.push(newSessionSet(null, sets.at(-1)));
      showSession(false);
      $('#session-' + (sets.length - 1) + '-kg').scrollIntoView({ block: 'center' });
      return;
    case 'session-remove-set': {
      const set = sets[Number(value)];
      if ((set.confirmed || set.logged) && !window.confirm('Odebrat zaznamenanou sérii?')) return;
      sets.splice(Number(value), 1);
      return showSession(false);
    }
    case 'session-move': {
      const opened = exercises[index];
      moveItem(exercises, value);
      session.index = exercises.indexOf(opened);
      return showSession(false);
    }
    case 'session-remove-exercise': {
      const removed = Number(value);
      if (hasSessionResults(exercises[removed]) && !window.confirm('Odebrat cvik a jeho zadané výsledky?')) return;
      exercises.splice(removed, 1);
      session.index = Math.max(0, Math.min(exercises.length - 1, removed < index ? index - 1 : index));
      return showSession(false);
    }
    case 'session-add-exercise':
    case 'session-replace-exercise': {
      const name = $('#session-library').value;
      if (!name) return toast('Vyber cvik z databáze.', true);
      const replace = action === 'session-replace-exercise';
      if (!replace && exercises.length >= maxWorkoutExercises) return toast('V tréninku už je 40 cviků.', true);
      if (replace && hasSessionResults(exercises[index]) && !window.confirm('Nahradit cvik a zahodit jeho zadané výsledky?')) return;
      const item = { name, planned: 0, bodyweight: preferredBodyweight(name, session.date), sets: [newSessionSet()] };
      if (replace) exercises[index] = item;
      else session.index = exercises.push(item) - 1;
      sessionExerciseEditor = false;
      return showSession();
    }
  }
}

function hasSessionResults(item) {
  return item.sets.some(set => set.logged || set.confirmed || [set.kg, set.reps, set.rpe].some(value => value !== ''));
}

function showSession(scroll = true) {
  persistSession();
  render();
  if (scroll) {
    $('.session-exercise, .session-panel h2')?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

function sessionAction(action, value, button) {
  switch (action) {
    case 'preset':
      selectedPreset = data.trainingPlan.days[Number(value)].name;
      return render();
    case 'start-session': return startSession(button);
    case 'session-step':
      session.index += Number(value);
      return showSession();
    case 'session-adjust': {
      const [index, key, delta] = value.split('/');
      const set = session.exercises[session.index].sets[Number(index)];
      const [, , min, max] = sessionFields.find(field => field[0] === key);
      const current = sessionNumber(set[key]);
      set[key] = String(Math.min(max, Math.max(min, (Number.isFinite(current) ? current : 0) + Number(delta))));
      $('#session-' + index + '-' + key).value = set[key];
      return persistSession();
    }
    case 'confirm-set': {
      const exercise = session.exercises[session.index];
      const set = exercise.sets[Number(value)];
      if (!set.confirmed) {
        const valid = sessionFields.every(([key, , min, max]) => {
          if (key === 'kg' && exercise.bodyweight) return true;
          const value = sessionNumber(set[key]);
          return value == null ? key !== 'reps' : Number.isFinite(value) && value >= min && value <= max &&
            (key !== 'reps' || Number.isInteger(value));
        });
        if (!valid) return toast('Zadej celé opakování, platnou váhu a RPE v rozsahu 0–10.', true);
        if (exercise.bodyweight) {
          const weight = sessionNumber(session.bodyWeight ?? '');
          if (weight !== null && (!Number.isFinite(weight) || weight < 0.1 || weight > 500)) {
            return toast('Tělesnou hmotnost zadej v kg (0,1–500), nebo ji nech prázdnou.', true);
          }
          set.bodyWeightKg = weight;
        } else {
          delete set.bodyWeightKg;
        }
      }
      set.confirmed = !set.confirmed;
      if (set.confirmed) set.logged = true;
      showSession(false);
      $(`[data-action="confirm-set"][data-value="${value}"]`)?.focus({ preventScroll: true });
      return;
    }
    case 'review-session':
    case 'resume-session':
      session.review = action === 'review-session';
      return showSession();
    case 'discard-session':
      if (!window.confirm('Zahodit rozpracovaný trénink a zadané série?')) return;
      // Falls through to closing the local draft.
    case 'close-session':
      session = null;
      sessionExerciseEditor = false;
      return showSession();
    case 'finish-session': {
      const { id, day, date, note } = session;
      const exercises = sessionResults();
      if (!exercises.length) return;
      session.elapsedSeconds ??= sessionElapsed();
      persistSession();
      return change(button, 'workouts', 'POST', row => {
        replaceRecord('workouts', row, 'id');
        session = null;
        sessionExerciseEditor = false;
        persistSession();
        window.scrollTo(0, 0);
      }, 'Trénink uložen', { id, day, date, exercises, note, elapsedSeconds: session.elapsedSeconds });
    }
    default:
      if (action?.startsWith('daily-')) return dailyAction(action, value, button);
      if (action?.startsWith('session-')) return sessionEdit(action, value);
  }
}

setInterval(() => {
  const timer = document.getElementById('session-time');
  if (timer && session) timer.textContent = elapsedText();
}, 1000);
