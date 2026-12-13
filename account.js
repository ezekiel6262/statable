const statableAccount=(()=>{
 const sessionKey='statable:account:v1';
 let session=null,config=null;
 let refreshInFlight=null;
 async function configuration(){
  if(!config){
   const response=await fetch('/api/account-config',{cache:'no-store'});
   if(!response.ok)throw Error('Account sign-in is not configured yet.');
   config=await response.json();
  }
  return config;
 }
 async function request(path,method='GET',data,token,prefer){
  const {url,publishableKey}=await configuration();
  const headers={apikey:publishableKey,'Content-Type':'application/json'};
  if(token)headers.Authorization='Bearer '+token;
  if(prefer)headers.Prefer=prefer;
  const response=await fetch(new URL(path,url),{method,headers,body:data===undefined?undefined:JSON.stringify(data),cache:'no-store',signal:AbortSignal.timeout(12000)});
  if(!response.ok){
   const error=await response.json().catch(()=>({}));
   throw Error(error.msg||error.message||'Account request failed. Try again.');
  }
  return response.status===204?null:response.json();
 }
 function keep(value){
  session=value?.access_token?{...value,expires_at:value.expires_at??(value.expires_in?Math.floor(Date.now()/1000)+value.expires_in:undefined)}:null;
  if(session)sessionStorage.setItem(sessionKey,JSON.stringify(session));else sessionStorage.removeItem(sessionKey);
 }
 function authRedirect(){
  return encodeURIComponent(new URL('/onboarding/',location.origin).href);
 }
 async function authenticate(email,password,signup){
  const redirect=authRedirect();
  const response=await request(signup?'/auth/v1/signup?redirect_to='+redirect:'/auth/v1/token?grant_type=password','POST',{email,password});
  if(response.access_token){
   keep(response);
   try{session.user=await request('/auth/v1/user','GET',undefined,session.access_token);keep(session)}
   catch(error){keep(null);throw error}
  }
  return user();
 }
 async function sendRecovery(email){
  const redirect=authRedirect();
  await request('/auth/v1/recover?redirect_to='+redirect,'POST',{email});
 }
 async function resetPassword(recoveryToken,password){
  const account=await request('/auth/v1/user','GET',undefined,recoveryToken);
  if(!account?.id)throw Error('This password reset link is unavailable.');
  await request('/auth/v1/user','PUT',{password},recoveryToken);
  try{await request('/auth/v1/logout','POST',undefined,recoveryToken)}catch{}finally{keep(null)}
 }
 function user(){return session?.user||null}
 function hasSavedSession(){
  try{return !!JSON.parse(sessionStorage.getItem(sessionKey))?.access_token}catch{return false}
 }
 async function restore(){
  try{
   const stored=JSON.parse(sessionStorage.getItem(sessionKey));
   if(!stored?.access_token)return;
   keep(stored);
   const verified=await request('/auth/v1/user','GET',undefined,await token());
   keep({...session,user:verified});
  }catch{keep(null)}
 }
 async function token(){
  if(!session?.access_token)throw Error('Sign in to your Statable account first.');
  if(Number(session.expires_at)*1000<=Date.now()+30000&&session.refresh_token){
   if(!refreshInFlight)refreshInFlight=request('/auth/v1/token?grant_type=refresh_token','POST',{refresh_token:session.refresh_token})
    .then(keep).catch(()=>{keep(null);throw Error('Your account session expired. Sign in again.')})
    .finally(()=>{refreshInFlight=null});
   await refreshInFlight;
  }
  return session.access_token;
 }
 async function signOut(){
  try{if(session)await request('/auth/v1/logout','POST',undefined,session.access_token)}
  finally{keep(null)}
 }
 async function loadRecord(address){
  const rows=await request('/rest/v1/statable_account_wallets?'+new URLSearchParams({address:'eq.'+address,select:'workspace,revision',limit:'1'}),'GET',undefined,await token());
  return rows[0]??null;
 }
 async function load(address){
  return (await loadRecord(address))?.workspace??null;
 }
 async function saveVersion(address,workspace,revision){
  const bearer=await token();
  if(revision===null){
   const rows=await request('/rest/v1/statable_account_wallets?on_conflict=user_id,address&select=revision','POST',{address,workspace},bearer,'resolution=ignore-duplicates,missing=default,return=representation');
   return rows[0]?.revision??null;
  }
  const query=new URLSearchParams({address:'eq.'+address,revision:'eq.'+revision,select:'revision'});
  const rows=await request('/rest/v1/statable_account_wallets?'+query,'PATCH',{workspace,revision:revision+1},bearer,'return=representation');
  return rows[0]?.revision??null;
 }
 async function savedSources(){
  return request('/rest/v1/statable_saved_sources?select=match_kind,address,name,category,details,enabled&order=name.asc','GET',undefined,await token());
 }
 async function saveSource(source){
  await request('/rest/v1/statable_saved_sources?on_conflict=user_id,match_kind,address','POST',source,await token(),'resolution=merge-duplicates,missing=default,return=minimal');
 }
 async function publish(statement){
  const response=await fetch('/api/reviewer-links',{
   method:'POST',headers:{Authorization:'Bearer '+await token(),'Content-Type':'application/json'},
   body:JSON.stringify(statement),signal:AbortSignal.timeout(55000)
  });
  const data=await response.json();
  if(!response.ok)throw Error(data.error||'Unable to publish the statement.');
  return data;
 }
 return {authenticate,restore,hasSavedSession,user,signOut,saveVersion,loadRecord,load,publish,sendRecovery,resetPassword,savedSources,saveSource};
})();
