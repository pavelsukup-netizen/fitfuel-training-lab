'use strict';
let catalogEdit=null;
let catalogPart='all';
let catalogQuery='';
const modeLabel=mode=>({weight:'Externí zátěž (kg)',bw:'Vlastní váha (BW)',time:'Čas (s, ruční zápis)'})[mode]??mode;
function currentCatalog(){
  // Include newly recorded or planned names immediately, even before a fresh server read.
  return resolveExerciseCatalog(data,(data.exerciseCatalog??[]).filter(e=>e.source==='custom'));
}
function catalogList(){
  const query=catalogQuery.toLowerCase();
  const entries=currentCatalog().filter(e=>(catalogPart==='all'||e.part===catalogPart)&&(`${e.name} ${e.part}`).toLowerCase().includes(query));
  if(!entries.length)return '<p class="empty">Žádný odpovídající cvik.</p>';
  return muscleParts.filter(p=>entries.some(e=>e.part===p)).map(p=>`<section class="card section"><div class="sectionhead"><h2>${p}</h2><span class="pill">${entries.filter(e=>e.part===p).length} cviků</span></div>${entries.filter(e=>e.part===p).map(e=>`<div class="listrow"><div><b>${escape(e.name)}</b><small>${modeLabel(e.mode)}${e.source==='unassigned'?' · Doplň partii':''}</small></div><button class="secondary small" data-action="catalog-edit" data-value="${escape(exerciseKey(e.name))}">Upravit</button></div>`).join('')}</section>`).join('');
}
function catalogView(){
  const entries=currentCatalog(), e=catalogEdit;
  return `${heading('Databáze cviků','Spravuj hlavní svalovou partii a způsob záznamu. Změny se promítnou do vyhodnocování všech tréninků.')}
    <section class="card section" id="catalog-editor"><div class="sectionhead"><h2>${e?'Upravit cvik':'Přidat nový cvik'}</h2><button class="secondary small" data-page="work">Trénink</button></div>
      <form id="catalog-form"><div class="formgrid"><label class="full">Název cviku<input name="name" required maxlength="120" value="${escape(e?.name)}" ${e?'readonly':''} placeholder="Např. cable curl"></label>
      <label>Partie<select name="part" required><option value="">Vyber partii</option>${muscleParts.filter(p=>p!=='Nezařazeno').map(p=>`<option value="${p}" ${e?.part===p?'selected':''}>${p}</option>`).join('')}</select></label>
      <label>Typ odporu<select name="mode" required>${['weight','bw','time'].map(mode=>`<option value="${mode}" ${e?.mode===mode?'selected':''}>${modeLabel(mode)}</option>`).join('')}</select></label></div>
      <div class="actions"><button type="submit">${e?'Uložit změny':'Přidat cvik'}</button>${e?'<button type="button" class="secondary" data-action="catalog-cancel">Zrušit</button>':''}</div>
      ${e?'<small>Název je klíčem k historickým sériím; jeho neměněním chráníme historii cviku.</small>':''}</form>
    </section>
    <section class="section"><div class="sectionhead"><h2>Knihovna</h2><span class="pill">${entries.length} cviků</span></div><div class="formgrid"><label>Partie<select id="catalog-part"><option value="all">Všechny</option>${muscleParts.map(p=>`<option ${catalogPart===p?'selected':''}>${p}</option>`).join('')}</select></label><label>Hledat<input id="catalog-query" type="search" value="${escape(catalogQuery)}" placeholder="Název cviku"></label></div><div id="catalog-list">${catalogList()}</div></section>`;
}
function saveCatalog(event){
  event.preventDefault(); const f=new FormData(event.target);
  const entry={name:f.get('name').trim(),part:f.get('part'),mode:f.get('mode')};
  if(!catalogEdit&&currentCatalog().some(e=>exerciseKey(e.name)===exerciseKey(entry.name)))return toast('Cvik už v databázi je. Použij Upravit.',true);
  return change(event.submitter??event.target.querySelector('button'),'exercise-catalog','PUT',result=>{data.exerciseCatalog=result;catalogEdit=null;},'Cvik uložen',entry);
}
