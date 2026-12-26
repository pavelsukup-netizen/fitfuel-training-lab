'use strict';
const fitfuelAuth=(()=>{
  const {url,key}=window.FITFUEL_CONFIG;
  const storageKey='fitfuel.supabase.session.v1';
  let session=null,refreshing=null;
  try {session=JSON.parse(localStorage.getItem(storageKey));}catch{}
  const persist=value=>{session=value;try{if(value)localStorage.setItem(storageKey,JSON.stringify(value));else localStorage.removeItem(storageKey);}catch{}};
  async function auth(path,body,token){
    const headers={'Content-Type':'application/json',apikey:key};
    if(token)headers.Authorization='Bearer '+token;
    const r=await fetch(url+'/auth/v1/'+path,{method:'POST',headers,body:JSON.stringify(body??{})});
    const result=await r.json().catch(()=>({}));
    if(!r.ok)throw Error(result.msg||result.message||result.error_description||'Přihlášení se nepodařilo.');
    return result;
  }
  async function accessToken(force=false){
    if(!session?.refresh_token)throw Error('Přihlas se do svého Training Labu.');
    if(!force&&session.access_token&&session.expires_at>Date.now()/1000+60)return session.access_token;
    if(!refreshing)refreshing=auth('token?grant_type=refresh_token',{refresh_token:session.refresh_token})
      .then(s=>{persist({...s,expires_at:s.expires_at??Date.now()/1000+s.expires_in});return s.access_token;})
      .catch(e=>{persist(null);throw Error('Přihlášení vypršelo. Přihlas se znovu.');})
      .finally(()=>refreshing=null);
    return refreshing;
  }
  async function login(email,password){
    const s=await auth('token?grant_type=password',{email,password});
    persist({...s,expires_at:s.expires_at??Date.now()/1000+s.expires_in});
  }
  async function signup(email,password){
    const s=await auth('signup',{email,password});
    if(s.access_token){persist({...s,expires_at:s.expires_at??Date.now()/1000+s.expires_in});return true;}
    return false;
  }
  async function logout(){try{if(session?.access_token)await auth('logout',{},session.access_token);}catch{}finally{persist(null);location.reload();}}
  return {accessToken,login,signup,logout,hasSession:()=>!!session?.refresh_token};
})();
function initFitfuelAuth(){
  const form=document.querySelector('#fitfuel-login'),gate=document.querySelector('#auth-gate'),main=document.querySelector('main.shell'),logout=document.querySelector('#fitfuel-logout'),feedback=document.querySelector('#auth-feedback');
  const enter=()=>{gate.hidden=true;main.hidden=false;logout.hidden=false;load();};
  logout.addEventListener('click',()=>fitfuelAuth.logout());
  form.addEventListener('submit',async e=>{
    e.preventDefault();feedback.textContent='Připojuji…';const fd=new FormData(form);const button=e.submitter;const actions=form.querySelectorAll('button');actions.forEach(b=>b.disabled=true);
    try{
      const email=String(fd.get('email')).trim();const password=String(fd.get('password'));
      if(button?.value==='signup'){if(!await fitfuelAuth.signup(email,password)){feedback.textContent='Potvrď registraci odkazem v e-mailu a poté se přihlas. Heslo se neukládá.';form.reset();return;}}
      else await fitfuelAuth.login(email,password);
      form.reset();feedback.textContent='';enter();
    }catch(error){feedback.textContent=error.message;}finally{actions.forEach(b=>b.disabled=false);}
  });
  if(fitfuelAuth.hasSession())enter();else{gate.hidden=false;main.hidden=true;}
}
