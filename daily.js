'use strict';

let dailyDraft = null;
const targetText = target => target.repsMin === target.repsMax ? target.repsMin : target.repsMin + '–' + target.repsMax;
const newTarget = () => ({ repsMin: 8, repsMax: 12, kg: null });
const quantity = (count, one, few, many) => count + ' ' + (count === 1 ? one : count >= 2 && count <= 4 ? few : many);
const seriesCount = count => quantity(count, 'série', 'série', 'sérií');
const exerciseCount = count => quantity(count, 'cvik', 'cviky', 'cviků');

function libraryInput(id, label) {
  return `<label for="${id}">${label}<input id="${id}" maxlength="120" list="exercise-library" placeholder="Hledej podle názvu"></label>
    <datalist id="exercise-library">${exerciseNames(data).map(name => `<option value="${escape(name)}"></option>`).join('')}</datalist>`;
}

function openDailyEditor(plan, blank = false) {
  const saved = data.dailyPlans.find(item => item.date === sessionDate);
  dailyDraft = {
    date: sessionDate, origin: sessionDate, revision: saved?.revision ?? null,
    movedFrom: saved?.movedFrom ?? '', name: blank ? '' : plan.name,
    moveOnDateChange: !blank && ['weekly', 'override'].includes(plan.source),
    originalPreset: !blank && plan.source === 'weekly' ? plan.name : null,
    exercises: blank ? [] : structuredClone(plan.exercises),
  };
  return render();
}

function changeDailyDate(input) {
  const { date, originalPreset } = dailyDraft;
  const original = JSON.stringify(dailyDraft.exercises);
  readDailyEditor(input.form);
  const preset = data.trainingPlan?.days.find(item => item.name === originalPreset);
  if (preset && dailyDraft.name === preset.name && original === JSON.stringify(dailyDraft.exercises) &&
      original === JSON.stringify(presetForDate(data.trainingPlan, preset, date, data.workouts).exercises)) {
    dailyDraft.exercises = presetForDate(data.trainingPlan, preset, dailyDraft.date, data.workouts).exercises;
  }
  render();
}

function dailyPlanEditor() {
  const draft = dailyDraft;
  const presets = data.trainingPlan?.days ?? [];
  return `<h1>Jednorázový plán</h1><form id="daily-editor" class="card section session-panel">
    <div class="formgrid">
      <label>Název<input name="name" required maxlength="120" value="${escape(draft.name)}"></label>
      <label>Datum tréninku<input type="date" name="date" required value="${escape(draft.date)}"></label>
      <label class="full">Původní datum při přesunu (volitelné)<input type="date" name="movedFrom" value="${escape(draft.movedFrom)}"></label>
    </div>
    ${presets.length ? `<details class="space" ${draft.presetsOpen ? 'open' : ''}><summary>Načíst nebo spojit presety</summary>
      <p class="muted space" id="daily-phase">Fáze k datu tréninku · ${escape(phaseForDate(data.trainingPlan, draft.date).phase)}</p>
      <div class="actions preset-options">${presets.map((preset, index) => `<label><input type="checkbox" name="presets"
        value="${index}" ${draft.presets?.includes(index) ? 'checked' : ''}>${escape(preset.name)}</label>`).join('')}</div>
      <label class="checkbox-line"><input type="checkbox" name="merge" ${draft.merge !== false ? 'checked' : ''}>Sloučit stejné cviky a jejich série</label>
      <div class="actions"><button type="button" class="secondary" data-action="daily-presets">Nahradit seznam vybranými presety</button></div>
    </details>` : ''}
    ${draft.exercises.map((exercise, index) => `<fieldset class="plan-fieldset daily-exercise">
      <legend>${index + 1}. ${escape(exercise.name)}</legend>
      <div class="formgrid"><label>Název cviku<input name="exercise-${index}" list="exercise-library" maxlength="120" required value="${escape(exercise.name)}"></label>
        <label>Počet sérií<input type="number" name="count-${index}" inputmode="numeric" min="1" max="${maxWorkoutSets}"
          required value="${exercise.targets.length}" data-daily-count="${index}"></label></div>
      <div class="daily-wide">${exercise.targets.map((target, setIndex) => `<div class="daily-targets"><b>${setIndex + 1}.</b>
        ${[['repsMin', 'Opak. od'], ['repsMax', 'Opak. do'], ['kg', 'Zátěž (kg)']].map(([key, label]) => `<label>${label}
          <input type="number" name="${key}-${index}-${setIndex}" value="${escape(target[key])}" min="${key === 'kg' ? 0 : 1}"
            max="${key === 'kg' ? 1500 : 1000}" inputmode="${key === 'kg' ? 'decimal' : 'numeric'}"
            ${key === 'kg' ? 'step="any"' : 'required'}></label>`).join('')}</div>`).join('')}</div>
      <div class="actions">${moveControls('daily-move', index, draft.exercises.length)}
        <button type="button" class="danger small" data-action="daily-remove" data-value="${index}">Odebrat cvik</button></div>
    </fieldset>`).join('')}
    <div class="space">${libraryInput('daily-exercise', 'Přidat cvik')}</div>
    <div class="actions"><button type="button" class="secondary" data-action="daily-add">Přidat do plánu</button></div>
    <p class="muted space">${draft.exercises.length ? 'Platí pro vybrané datum.' : 'Prázdný seznam uloží volný den.'}</p>
    <div class="actions"><button type="submit">Uložit jednorázový plán</button>
      <button type="button" class="secondary" data-action="daily-cancel">Zpět</button></div>
  </form>`;
}

function moveControls(action, index, length) {
  return `<button type="button" class="secondary small" data-action="${action}" data-value="${index}/-1" ${index ? '' : 'disabled'}>Posunout výš</button>
    <button type="button" class="secondary small" data-action="${action}" data-value="${index}/1" ${index + 1 < length ? '' : 'disabled'}>Posunout níž</button>`;
}

function moveItem(items, value) {
  const [index, offset] = value.split('/').map(Number);
  const target = index + offset;
  [items[index], items[target]] = [items[target], items[index]];
  return [index, target];
}

function readDailyEditor(form) {
  const values = new FormData(form);
  Object.assign(dailyDraft, {
    name: values.get('name'), date: values.get('date'), movedFrom: values.get('movedFrom'),
    presets: values.getAll('presets').map(Number), merge: values.has('merge'),
    presetsOpen: !!form.querySelector('details[open]'),
  });
  dailyDraft.exercises.forEach((exercise, index) => {
    exercise.name = values.get('exercise-' + index);
    exercise.targets.forEach((target, i) => {
      for (const key of ['repsMin', 'repsMax', 'kg']) target[key] = number(values.get(key + '-' + index + '-' + i));
    });
  });
}

function resizeDailyExercise(input) {
  const count = Number(input.value);
  if (!input.checkValidity() || !count) return;
  readDailyEditor($('#daily-editor'));
  const { targets } = dailyDraft.exercises[Number(input.dataset.dailyCount)];
  while (targets.length < count) targets.push({ ...targets.at(-1) });
  targets.length = count;
  render();
  $('[data-daily-count="' + input.dataset.dailyCount + '"]')?.focus({ preventScroll: true });
}

function saveDailyEditor(event) {
  event.preventDefault();
  readDailyEditor(event.target);
  const { date, origin, revision, name, exercises } = dailyDraft;
  let movedFrom = dailyDraft.movedFrom || null;
  if (date !== origin && !movedFrom && dailyDraft.moveOnDateChange) movedFrom = origin;
  return change(event.submitter ?? event.target.querySelector('button[type="submit"]'), 'daily-plans/' + date, 'PUT', row => {
    data.dailyPlans = [...data.dailyPlans.filter(plan =>
      plan.date !== row.date && plan.date !== row.movedFrom && !(date !== origin && revision && plan.date === origin)), row];
    sessionDate = row.date;
    selectedPreset = undefined;
    dailyDraft = null;
  }, 'Jednorázový plán uložen', {
    name, exercises, movedFrom, expectedRevision: revision,
    ...(date !== origin && revision ? { previousDate: origin } : {}),
  });
}

function dailyAction(action, value, button) {
  const plan = dailyPlanFor(data, sessionDate);
  switch (action) {
    case 'daily-edit': return openDailyEditor(selectedTraining(), value === 'blank');
    case 'daily-destination':
      sessionDate = plan.movedTo;
      selectedPreset = undefined;
      return render();
    case 'daily-delete': {
      if (!window.confirm('Zrušit jednorázovou úpravu a obnovit pravidelný split?')) return;
      const saved = data.dailyPlans.find(row => row.date === (plan.movedTo ?? sessionDate));
      return change(button, 'daily-plans/' + sessionDate + '?revision=' + encodeURIComponent(saved.revision), 'DELETE', result => {
        data.dailyPlans = data.dailyPlans.filter(row => row.date !== result.date);
        selectedPreset = undefined;
      }, 'Pravidelný split obnoven');
    }
    case 'daily-cancel':
      dailyDraft = null;
      return render();
  }
  const form = $('#daily-editor');
  readDailyEditor(form);
  switch (action) {
    case 'daily-add': {
      const name = $('#daily-exercise').value.trim();
      if (!name) return toast('Doplň název cviku.', true);
      if (dailyDraft.exercises.length >= maxWorkoutExercises) return toast('V plánu už je 40 cviků.', true);
      dailyDraft.exercises.push({ name, targets: [newTarget()] });
      break;
    }
    case 'daily-remove': dailyDraft.exercises.splice(Number(value), 1); break;
    case 'daily-move': moveItem(dailyDraft.exercises, value); break;
    case 'daily-presets': {
      if (!form.elements.date.reportValidity()) return;
      const presets = dailyDraft.presets.map(index => data.trainingPlan.days[index]);
      if (!presets.length) return toast('Vyber alespoň jeden preset.', true);
      const exercises = presets.flatMap(preset => presetForDate(data.trainingPlan, preset, dailyDraft.date, data.workouts).exercises);
      const merged = dailyDraft.merge ? mergeExercises(exercises) : exercises;
      if (merged.length > maxWorkoutExercises || merged.some(item => item.targets.length > maxWorkoutSets)) {
        return toast('Vybrané presety překračují kapacitu jednoho tréninku.', true);
      }
      if (dailyDraft.exercises.length && !window.confirm('Nahradit cviky v rozepsaném plánu vybranými presety?')) return;
      dailyDraft.name = presets.map(item => item.name).join(' + ').slice(0, 120);
      dailyDraft.exercises = merged;
      break;
    }
  }
  return render();
}
