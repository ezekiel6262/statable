const statableAccount=(()=>{
 const sessionKey='statable:account:v1';
 let session=null,config=null;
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
  session=value?.access_token?value:null;
  if(session)sessionStorage.setItem(sessionKey,JSON.stringify(session));else sessionStorage.removeItem(sessionKey);
 }
 async function authenticate(email,password,signup){
  const redirect=encodeURIComponent(location.origin+'/#connect');
  const response=await request(signup?'/auth/v1/signup?redirect_to='+redirect:'/auth/v1/token?grant_type=password','POST',{email,password});
  if(response.access_token){
   keep(response);
   try{session.user=await request('/auth/v1/user','GET',undefined,session.access_token);keep(session)}
   catch(error){keep(null);throw error}
  }
  return user();
 }
 function user(){return session?.user||null}
 async function restore(){
  try{
   const stored=JSON.parse(sessionStorage.getItem(sessionKey));
   if(!stored?.access_token)return;
   const verified=await request('/auth/v1/user','GET',undefined,stored.access_token);
   keep({...stored,user:verified});
  }catch{keep(null)}
 }
 function token(){
  if(!user())throw Error('Sign in to your Statable account first.');
  return session.access_token;
 }
 async function signOut(){
  try{if(session)await request('/auth/v1/logout','POST',undefined,session.access_token)}
  finally{keep(null)}
 }
 async function save(address,workspace){
  await request('/rest/v1/statable_account_wallets?on_conflict=user_id,address','POST',{address,workspace},token(),'resolution=merge-duplicates,missing=default,return=minimal');
 }
 async function load(address){
  const rows=await request('/rest/v1/statable_account_wallets?'+new URLSearchParams({address:'eq.'+address,select:'workspace',limit:'1'}),'GET',undefined,token());
  return rows[0]?.workspace??null;
 }
 return {authenticate,restore,user,signOut,save,load};
})();
