import {randomBytes, createHash, timingSafeEqual} from 'node:crypto';
import {mkdir, readFile, writeFile, unlink} from 'node:fs/promises';
import {join} from 'node:path';

const token=()=>randomBytes(24).toString('base64url');
const digest=value=>createHash('sha256').update(value).digest('hex');
const validToken=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{32}$/.test(value);
const maxBody=128*1024;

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
  async function request(method,params,body){
    const target=new URL(endpoint);
    target.search=new URLSearchParams(params).toString();
    const headers={apikey:key,'Content-Type':'application/json',Prefer:'return=minimal'};
    if(key.startsWith('eyJ'))headers.Authorization='Bearer '+key;
    const response=await fetch(target,{method,headers,body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Error('Reviewer storage request failed.');
    return method==='GET'?response.json():undefined;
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
  };
}

export function createReviewerHandler(directory,now=Date.now){
  const url=process.env.SUPABASE_URL;
  const key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
  const store=url&&key?supabaseStore(url,key):directory?localStore(directory):null;
  return async function reviewerLinks(req,res,url,send){
    if(!store)return send(503,{error:'Reviewer link storage is not configured.'});
    const id=url.searchParams.get('id');
    if(req.method==='GET'){
      if(!validToken(id))return send(404,{error:'Statement unavailable.'});
      const link=await store.get(id);
      if(!link||link.expiresAt<=now())return send(404,{error:'Statement unavailable.'});
      return send(200,{snapshot:link.snapshot,expiresAt:link.expiresAt});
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
    if(![7,14,30].includes(days)||!snapshot||!['freelance','sof'].includes(snapshot.template)||
       typeof snapshot.markup!=='string'||!snapshot.markup.trim())return send(400,{error:'Choose a valid statement and expiry.'});
    const key=token(),linkId=token(),expiresAt=now()+days*86400000;
    await store.create(linkId,{snapshot:{template:snapshot.template,markup:snapshot.markup},expiresAt,revokeHash:digest(key)});
    return send(201,{id:linkId,revocationKey:key,expiresAt});
  };
}
