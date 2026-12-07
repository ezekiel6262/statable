import {randomBytes, createHash, timingSafeEqual} from 'node:crypto';
import {mkdir, readFile, writeFile, unlink} from 'node:fs/promises';
import QRCode from 'qrcode';
import {join} from 'node:path';
import {verifyStatement} from './statement-evidence.mjs';

const token=()=>randomBytes(24).toString('base64url');
const digest=value=>createHash('sha256').update(value).digest('hex');
const validToken=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{32}$/.test(value);
const maxBody=128*1024;

function canonicalJson(value){
  if(Array.isArray(value))return '['+value.map(canonicalJson).join(',')+']';
  if(value!==null&&typeof value==='object'){
    return '{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonicalJson(value[key])).join(',')+'}';
  }
  return JSON.stringify(value);
}

export function statementFingerprint(snapshot){
  return digest(canonicalJson(snapshot));
}

function localStore(directory){
  const path=id=>join(directory,id+'.json');
  return {
    async get(id){
      try{return JSON.parse(await readFile(path(id),'utf8'))}
      catch(error){if(error.code==='ENOENT')return null;throw error}
    },
    async create(id, value){
      await mkdir(directory,{recursive:true});
      await writeFile(path(id),JSON.stringify(value),{flag:'wx'});
    },
    async revoke(id){
      try{await unlink(path(id))}
      catch(error){if(error.code!=='ENOENT')throw error}
    },
  };
}

function supabaseStore(url,key){
  const endpoint=new URL('/rest/v1/statable_reviewer_links',url);
  async function request(method,params,body,route=endpoint,readResponse=method==='GET'){
    const target=new URL(route);
    target.search=new URLSearchParams(params).toString();
    const headers={apikey:key,'Content-Type':'application/json',Prefer:'return=minimal'};
    if(key.startsWith('eyJ'))headers.Authorization='Bearer '+key;
    const response=await fetch(target,{method,headers,body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Error('Reviewer storage request failed.');
    return readResponse?response.json():undefined;
  }
  return {
    async get(id){
      const [value]=await request('GET',{id:'eq.'+id,select:'snapshot,expires_at,revoke_hash',limit:'1'});
      return value?{snapshot:value.snapshot,expiresAt:Date.parse(value.expires_at),revokeHash:value.revoke_hash}:null;
    },
    async create(id,value){
      await request('POST',{}, {id,snapshot:value.snapshot,expires_at:new Date(value.expiresAt).toISOString(),revoke_hash:value.revokeHash});
    },
    async revoke(id){await request('DELETE',{id:'eq.'+id})},
    async takeSlot(accountId){
      return request('POST',{}, {account_id:accountId},new URL('/rest/v1/rpc/statable_take_reviewer_publication_slot',url),true);
    },
  };
}

export function createReviewerHandler(directory,now=Date.now,{verify=verifyStatement,authenticate}={}){
  const url=process.env.SUPABASE_URL;
  const key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
  const store=url&&key?supabaseStore(url,key):directory?localStore(directory):null;
  const publishable=process.env.SUPABASE_PUBLISHABLE_KEY;
  const recent=new Map();
  const account=authenticate|| (async req=>{
    const bearer=req.headers.authorization;
    if(!url||!publishable||typeof bearer!=='string'||!/^Bearer [A-Za-z0-9._-]{20,4000}$/.test(bearer))return null;
    const result=await fetch(new URL('/auth/v1/user',url),{headers:{apikey:publishable,Authorization:bearer},signal:AbortSignal.timeout(8000)});
    const user=result.ok?await result.json():null;
    return user?.email_confirmed_at?user.id:null;
  });
  return async function reviewerLinks(req,res,url,send){
    if(!store)return send(503,{error:'Reviewer link storage is not configured.'});
    const id=url.searchParams.get('id');
    if(req.method==='GET'){
      if(!validToken(id))return send(404,{error:'Statement unavailable.'});
      const link=await store.get(id);
      if(!link)return send(404,{error:'Statement unavailable.'});
      if(link.expiresAt<=now())return send(410,{status:'expired',error:'This statement link has expired.'});
      const verification={status:'active'};
      if(link.snapshot.version===2){
        const origin=process.env.STATABLE_PUBLIC_ORIGIN||'https://statable-proof.vercel.app';
        const share=new URL('/',origin);
        share.hash='share='+id;
        verification.url=share.href;
        verification.fingerprint=statementFingerprint(link.snapshot);
        verification.qr=await QRCode.toDataURL(share.href,{width:240,errorCorrectionLevel:'M'});
      }
      return send(200,{snapshot:link.snapshot,expiresAt:link.expiresAt,verification});
    }
    if(!['POST','DELETE'].includes(req.method))return send(405,{error:'Method not allowed.'});
    if(req.method==='DELETE'){
      const key=req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
      if(!validToken(id)||!validToken(key))return send(404,{error:'Statement unavailable.'});
      const link=await store.get(id);
      if(!link||!timingSafeEqual(Buffer.from(link.revokeHash),Buffer.from(digest(key))))return send(404,{error:'Statement unavailable.'});
      await store.revoke(id);
      return send(200,{revoked:true});
    }
    if(req.headers['content-type']?.split(';')[0]!=='application/json')return send(415,{error:'Expected JSON.'});
    const accountId=await account(req);
    if(!accountId)return send(401,{error:'Sign in with a confirmed Statable account to publish.'});
    if(store.takeSlot){
      if(!await store.takeSlot(accountId))return send(429,{error:'Too many publication attempts. Try again in a minute.'});
    }else{
      for(const [id,limit] of recent)if(limit.until<=now())recent.delete(id);
      const limit=recent.get(accountId)||{count:0,until:now()+60000};
      if(limit.count>=4)return send(429,{error:'Too many publication attempts. Try again in a minute.'});
      limit.count++;recent.set(accountId,limit);
    }
    let size=0,body=[];
    for await(const chunk of req){
      size+=chunk.length;
      if(size>maxBody){send(413,{error:'The statement is too large.'});return}
      body.push(chunk);
    }
    let request;
    try{request=JSON.parse(Buffer.concat(body).toString('utf8'))}
    catch{return send(400,{error:'Invalid statement request.'})}
    const {days,snapshot}=request??{};
    if(![7,14,30].includes(days))return send(400,{error:'Choose a valid expiry.'});
    let verified;
    try{verified=await verify(snapshot,{now,accountId})}
    catch(error){return send(422,{error:error.message})}
    const key=token(),linkId=token(),expiresAt=now()+days*86400000;
    await store.create(linkId,{snapshot:verified,expiresAt,revokeHash:digest(key)});
    return send(201,{id:linkId,revocationKey:key,expiresAt});
  };
}
