'use strict';

function trendBadge(diff, unit = '', invert = false, neutral = false) {
  if (!Number.isFinite(diff)) return '<span class="trend neutral" title="Nedostatek dat">—</span>';
  const rounded = Math.round(diff * 100) / 100;
  const state = rounded === 0 || neutral ? 'neutral' : (rounded > 0) !== invert ? 'up' : 'down';
  const arrow = rounded === 0 ? '→' : rounded > 0 ? '↑' : '↓';
  return `<span class="trend ${state}">${arrow} ${rounded > 0 ? '+' : ''}${decimal.format(rounded)}${unit ? ' ' + unit : ''}</span>`;
}
function measurementDashboard() {
  return `<section class="card section analytics" aria-label="Vývoj tělesných měr">
    <div class="sectionhead"><h2>Vývoj měr</h2><button class="secondary small" data-page="progress">Grafy</button></div>
    <p class="muted analytics-copy">Poslední hodnoty a změna od posledního měření před začátkem období. Pokud chybí, použijeme první v období. Uvádíme skutečný interval.</p>
    <div class="analytics-scroll"><table class="analytics-table measure-trends"><thead><tr><th scope="col">Míra / aktuálně</th>${[30,60,90].map(days=>`<th scope="col">${days} dní</th>`).join('')}</tr></thead><tbody>
      ${measureFields.map(([key,label,unit]) => {
        const asOf=today();
        const latest=measurementTrend(data.measurements,key,asOf,30).latest;
        return `<tr><th scope="row"><span>${label}</span><b>${latest ? decimal.format(latest.value)+' '+unit : '—'}</b><small>${latest ? dateText(latest.date) : 'Bez měření'}${latest?.copied?' · převzato':''}</small></th>
          ${[30,60,90].map(days => {
            const trend=measurementTrend(data.measurements,key,asOf,days);
            if(!trend.comparable) return '<td><span class="trend neutral">—</span><small>Bez srovnání</small></td>';
            return `<td title="${dateText(trend.baseline.date)} – ${dateText(trend.current.date)}">${trendBadge(trend.delta,unit==='%'?'p. b.':unit,['waist','navel'].includes(key),key==='weight'||trend.includesCopied)}<small>${trend.spanDays} dní dat · od ${shortDate.format(Date.parse(trend.baseline.date))}${trend.baselineBeforePeriod?' (před obdobím)':''}${trend.includesCopied?' · převzato':''}</small></td>`;
          }).join('')}</tr>`;
      }).join('')}
    </tbody></table></div>
    <small>Šipka označuje směr změny; u pasu a pupíku je barva obrácená. Hmotnost a porovnání s převzatými údaji jsou neutrální. Nejde o hodnocení zdraví. Orientační obvody bez přesného data se do trendů nezapočítávají.</small>
  </section>`;
}

let strengthRange = 90;
let strengthSelected = '';
let strengthMinReps = 8;
function strengthMetric(group) {
  if (group.mode==='load') return `Zátěž při ≥ ${strengthMinReps} opakováních`;
  if (group.mode==='bw') return 'Max. opakování s vlastní vahou';
  if (group.mode==='time') return 'Nejdelší série';
  return 'Neznámá zátěž';
}
function strengthSetText(set) {
  if (!set) return '—';
  if (set.durationSeconds != null) return `${set.durationSeconds} s`;
  if (set.kg === 0) return `${set.reps}× BW` + (set.bodyWeightKg ? ` (${decimal.format(set.bodyWeightKg)} kg)` : '');
  return `${decimal.format(set.kg)} kg × ${set.reps}`;
}
function strengthDashboard() {
  const groups = strengthSeries(data.workouts, today(), strengthRange, strengthMinReps, data.trainingPlan?.phaseSchedule ?? [],currentCatalog());
  const selected = groups.find(g=>g.key===strengthSelected) ?? groups[0];
  const improving = groups.filter(g=>g.delta>0).length;
  const comparable = groups.filter(g=>g.delta!=null).length;
  return `<section class="card section analytics" aria-label="Vývoj síly">
    <div class="sectionhead"><h2>Vývoj síly</h2></div>
    <p class="muted analytics-copy">Porovnáváme poslední srovnatelný výkon před začátkem období s nejnovějším výkonem v období. Plány a deloady se nezapočítávají.</p>
    <div class="tabs" aria-label="Období síly">${[30,60,90,0].map(days=>`<button class="small ${strengthRange===days?'':'secondary'}" aria-pressed="${strengthRange===days}" data-action="strength-range" data-value="${days}">${days?`${days} dní`:'Vše'}</button>`).join('')}</div>
    <div class="strength-summary"><div><small>Cviky</small><strong>${groups.length}</strong></div><div><small>Porovnatelné</small><strong>${comparable}</strong></div><div><small>Růst výkonu</small><strong class="green">${improving}</strong></div></div>
    <div class="formgrid"><label>Cvik<select id="strength-select">${groups.map(g=>`<option value="${escape(g.key)}" ${g===selected?'selected':''}>${escape(g.name)}</option>`).join('')}</select></label>
    <label>Min. opakování (zátěž)<select id="strength-reps">${[5,6,8,10,12,15,20].map(n=>`<option ${n===strengthMinReps?'selected':''} value="${n}">${n}+</option>`).join('')}</select></label></div>
    ${selected?`<div class="strength-detail"><div class="sectionhead"><div><h3>${escape(selected.name)}</h3><small>${strengthMetric(selected)}</small></div>${trendBadge(selected.delta,selected.unit)}</div>
      <div class="strength-summary"><div><small>Výchozí výkon</small><strong>${selected.first?decimal.format(selected.first.value)+' '+selected.unit:'—'}</strong><small>${selected.first?dateText(selected.first.date):''}${selected.prior?' · před obdobím':''}</small></div><div><small>Poslední srovnatelná</small><strong>${selected.last?decimal.format(selected.last.value)+' '+selected.unit:'—'}</strong><small>${selected.last?dateText(selected.last.date):''}</small></div><div><small>Počet tréninkových dnů</small><strong>${selected.count}</strong></div></div>
      ${selected.comparable?`<p class="muted analytics-copy">Skutečný interval porovnání: ${selected.span} dní${selected.prior?' (včetně výchozího výkonu před obdobím)':''}.</p>`:''}
      ${selected.points.length?renderChart(selected.points,'value',escape(selected.name),selected.unit):'<p class="empty">V období není série s vybraným počtem opakování.</p>'}
      ${selected.last?`<small>Poslední srovnatelná série: ${strengthSetText(selected.last.set)}${selected.last.set.rpe!=null?' · RPE '+decimal.format(selected.last.set.rpe):''}.</small>`:''}
      ${selected.raw?`<small class="strength-raw">Nejtěžší série posledního tréninku: ${strengthSetText(selected.raw)} (${dateText(selected.latestDate)}).</small>`:''}
    </div>`:'<p class="empty">V období zatím nejsou dokončené tréninky mimo deload.</p>'}
    ${groups.length?`<div class="analytics-scroll strength-list"><table class="analytics-table"><thead><tr><th scope="col">Cvik</th><th scope="col">Poslední</th><th scope="col">Změna</th></tr></thead><tbody>${groups.map(g=>`<tr><th scope="row"><button class="exercise-link" data-action="strength-exercise" data-value="${escape(g.key)}" ${selected===g?'aria-current="true"':''}>${escape(g.name)}</button><small>${g.count} trén. dní</small></th><td>${g.last?strengthSetText(g.last.set):g.raw?strengthSetText(g.raw)+'*':'—'}<small>${g.last?dateText(g.last.date):g.latestDate?dateText(g.latestDate):''}</small></td><td>${trendBadge(g.delta,g.unit)}${g.comparable?`<small>Od ${dateText(g.first.date)}${g.prior?' · před obdobím':''}</small>`:''}</td></tr>`).join('')}</tbody></table></div>`:''}
    <small>U cviků se zátěží jde o nejtěžší zaznamenanou sérii při stejném minimu opakování, nikoli odhad 1RM. U BW sledujeme nejlepší počet opakování, u časovaných cviků délku. * Série nesplnila zvolené minimum.</small>
  </section>`;
}

// A muscle group trend combines the relative changes of ALL comparable exercises in that group.
// This is a logged performance heuristic, not a physiological measurement or one-repetition max.
let muscleRange=30;
let muscleExpanded='';
function dashboardRangeTabs(){
  return `<div class="tabs dashboard-period" aria-label="Období přehledu">${dashboardPeriods.map(days=>`<button class="small ${muscleRange===days?'':'secondary'}" aria-pressed="${muscleRange===days}" data-action="muscle-range" data-value="${days}">${days?`${days} dní`:'Vše'}</button>`).join('')}</div>`;
}
function overviewMeasurementMetric(key,label,unit){
  const trend=measurementTrend(data.measurements,key,today(),muscleRange);
  const latest=trend.latest;
  return `<div class="card overview-measure">
    <div class="overview-measure-head"><h3>${label}</h3>${trendBadge(trend.delta,unit,key==='waist',key==='weight'||trend.includesCopied)}</div>
    <strong>${latest?decimal.format(latest.value):'—'} <small>${unit}</small></strong>
    <small>${latest?dateText(latest.date):'Bez měření'}${latest?.copied?' · převzatá míra':''}</small>
    ${trend.comparable?`<small>Od ${dateText(trend.baseline.date)} · ${decimal.format(trend.baseline.value)} ${unit}<br>${trend.spanDays} dní${trend.baselineBeforePeriod?' · základ před obdobím':''}${trend.baseline.copied?' · převzatý základ':''}</small>`:'<small>Bez srovnání v období</small>'}
  </div>`;
}
function overviewMeasurements(){
  return `<section class="section" aria-label="Vývoj prioritních měr"><div class="sectionhead"><h2>Vývoj tělesných měr</h2><button class="secondary small" data-page="measure">Všechna měření</button></div>
    <div class="overview-measures">${['bicepsFlex','bicepsRelax','chest','shoulders','waist'].map(key=>{
      const [,label,unit]=measureFields.find(f=>f[0]===key);return overviewMeasurementMetric(key,label,unit);
    }).join('')}</div>
    <p class="muted analytics-copy overview-measures-note">Změna od poslední míry před obdobím. Zelená značí růst svalových obvodů nebo menší pas; převzaté míry jsou neutrální.</p>
  </section>`;
}
function muscleDashboard(showRange=true){
  const catalog=currentCatalog();
  const groups=musclePerformance(data.workouts,catalog,today(),muscleRange,data.trainingPlan?.phaseSchedule??[]);
  const unknown=catalog.filter(e=>e.part==='Nezařazeno').length;
  return `<section class="card section analytics" aria-label="Vývoj síly podle partií">
    <div class="sectionhead"><h2>Výkon podle partií</h2><button class="secondary small" data-page="catalog">Databáze cviků</button></div>
    ${showRange?dashboardRangeTabs():''}
    <p class="muted analytics-copy">Medián změn všech srovnatelných cviků. Výchozí série je poslední srovnatelná před začátkem období; rozklikni partii pro přesná data.</p>
    ${unknown?`<div class="notice">${unknown} cviků čeká na zařazení do partie. <button class="secondary small" data-action="catalog-unknown">Zařadit cviky</button></div>`:''}
    <div class="muscle-grid">${groups.map(g=>`<div class="muscle-card"><button class="muscle-toggle" aria-expanded="${muscleExpanded===g.part}" data-action="muscle-expand" data-value="${escape(g.part)}"><div><h3>${escape(g.part)}</h3><small>${g.eligible}/${g.items.length} cviků srovnatelných</small></div><div class="muscle-result">${trendBadge(g.delta,'%')}<small>${g.status}</small></div></button>
      <div class="muscle-counts"><span class="green">↑ ${g.up}</span><span class="muted">→ ${g.eligible-g.up-g.down}</span><span class="trend down">↓ ${g.down}</span>${g.items.length>g.eligible?`<small>· ${g.items.length-g.eligible} bez srovnání</small>`:''}</div>
      ${muscleExpanded===g.part?`<div class="muscle-details">${g.items.sort((a,b)=>a.name.localeCompare(b.name,'cs')).map(e=>`<div class="listrow"><div><b>${escape(e.name)}</b><small>${e.comparable?`${strengthSetText(e.first.set)} → ${strengthSetText(e.last.set)} · ${e.span} dní`:'Nedostatek srovnatelných sérií'}</small>${e.comparable?`<small>${dateText(e.first.date)}${e.prior?' (před obdobím)':''} → ${dateText(e.last.date)}</small>`:''}<small>${e.n} dnů s výkonem v období${e.first?.set?.rpe!=null&&e.last?.set?.rpe!=null?' · RPE '+decimal.format(e.first.set.rpe)+' → '+decimal.format(e.last.set.rpe):''}</small></div>${trendBadge(e.delta,'%')}</div>`).join('')}</div>`:''}</div>`).join('')||'<p class="empty">Zatím chybí dokončené tréninky mimo deload.</p>'}</div>
    <details class="space"><summary>Jak je vývoj počítán</summary><p class="muted space">Každý cvik má stejnou váhu bez ohledu na počet sérií. U zátěže používáme index kg × (1 + opakování / 30), jen pro 1–30 opakování; nejde o 1RM. U BW nejlepší počet opakování, u časovaných délku. Srovnává se nejlepší série na den. Jako základ bereme poslední srovnatelný den před začátkem období; pokud není, použijeme první v období. Změnu počítáme proti poslednímu srovnatelnému dni v období. Historická série bez nového výkonu nestačí. U každého cviku ukazujeme skutečné datum základu, i když je mimo období. Procenta jednotlivých cviků se spojují mediánem. RPE je kontext, ne korekce dat. ±3 % je orientační tolerance; stagnaci označujeme až u opakovaně neměnných výkonů po nejméně 14 dnech. Cviky bez srovnání se počítají do pokrytí, ne do mediánu. Plány a deloady jsou vyloučeny.</p></details>
  </section>`;
}
