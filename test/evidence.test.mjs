import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {historicalPrice,tokenMetadata} from '../market-data.mjs';
import {verifyStatement} from '../statement-evidence.mjs';
import {createReviewerHandler,statementFingerprint} from '../reviewer-links.mjs';
import jsQR from 'jsqr';
import png from 'pngjs';
import templates from '../statement-templates.js';

const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const time=Date.parse('2026-12-04T12:00:00Z');
const signature='2'.repeat(88);
function base58(bytes){
  let number=0n,result='';
  for(const byte of bytes)number=number*256n+BigInt(byte);
  while(number){result=alphabet[Number(number%58n)]+result;number/=58n}
  for(const byte of bytes){if(byte)break;result='1'+result}
  return result;
}
async function input(){
  const keys=await crypto.subtle.generateKey('Ed25519',true,['sign','verify']);
  const address=base58(new Uint8Array(await crypto.subtle.exportKey('raw',keys.publicKey)));
  const proof={address,origin:'https://statable-proof.vercel.app',issued:new Date(time).toISOString(),nonce:crypto.randomUUID(),accountId:'account-id'};
  const message='Statable wallet control\nOrigin: '+proof.origin+'\nWallet: '+address+'\nStatable account: '+proof.accountId+'\nIssued: '+proof.issued+'\nNonce: '+proof.nonce+'\nThis signature does not authorize a transaction.';
  proof.signature=Buffer.from(await crypto.subtle.sign('Ed25519',keys.privateKey,new TextEncoder().encode(message))).toString('base64');
  const tx={blockTime:time/1000,meta:{err:null},transaction:{message:{instructions:[{
    program:'system',parsed:{type:'transfer',info:{source:'3'.repeat(44),destination:address,lamports:1500000000}}
  }]}}};
  return {
    snapshot:{template:'sof',from:'2026-12-01',to:'2026-12-04',proof,showAddresses:false,
      receipts:[{signature,name:'Alice',purpose:'client',count:true,amount:99999}]},
    deps:{now:()=>time,accountId:'account-id',transaction:async()=>tx,price:async()=>({data:{price:100,priceAt:'2026-12-04T00:00:00Z'}})}
  };
}

test('verified statement calculates totals from provider evidence and honors address disclosure',async()=>{
  const {snapshot,deps}=await input();
  const verified=await verifyStatement(snapshot,deps);
  assert.equal(verified.rows[0].amount,'1.5');
  assert.equal(verified.earningsCents,15000);
  assert.equal(verified.externalCents,15000);
  assert.equal(verified.rows[0].signature,undefined);
  assert.equal(verified.wallet,undefined);
  const disclosed=await verifyStatement({...snapshot,showAddresses:true},deps);
  assert.equal(disclosed.rows[0].signature,signature);
  assert.equal(disclosed.wallet,snapshot.proof.address);
  await assert.rejects(()=>verifyStatement({...snapshot,receipts:[...snapshot.receipts,...snapshot.receipts]},deps),/duplicate/);
  await assert.rejects(()=>verifyStatement({...snapshot,proof:{...snapshot.proof,nonce:crypto.randomUUID()}},deps),/Reconnect/);
  await assert.rejects(()=>verifyStatement(snapshot,{...deps,accountId:'different-account'}),/Reconnect/);
});

test('missing CoinGecko quote remains explicitly unpriced',async()=>{
  const {snapshot,deps}=await input();
  const verified=await verifyStatement(snapshot,{...deps,price:async()=>({status:502})});
  assert.equal(verified.rows[0].cents,null);
  assert.equal(verified.unpriced,1);
  assert.equal(verified.earningsCents,0);
});

test('income statements publish confirmed earnings and exclude other receipts',async()=>{
  const {snapshot,deps}=await input();
  const verified=await verifyStatement({...snapshot,template:'income',receipts:[
    snapshot.receipts[0],
    {...snapshot.receipts[0],signature:'4'.repeat(88),purpose:'gift',count:true},
    {...snapshot.receipts[0],signature:'5'.repeat(88),count:false}
  ]},deps);
  assert.equal(verified.title,'Income Statement');
  assert.equal(verified.earningsCents,15000);
  assert.equal(verified.rows.length,1);
  assert.equal(verified.rows[0].sender,undefined);
});

test('historical and verified prices use the requested statement currency',async()=>{
  const {snapshot,deps}=await input();
  const sample=await verifyStatement({...snapshot,currency:'EUR'},{
    ...deps,price:async(params)=>{
      assert.equal(params.currency,'EUR');
      return historicalPrice(params,async()=>Response.json({market_data:{current_price:{eur:80,usd:100}}}));
    }
  });
  assert.equal(sample.currency,'EUR');
  assert.equal(sample.externalCents,12000);
  const fallback=await historicalPrice({coin:'solana',date:'2026-12-04',currency:'NGN'},async()=>
    Response.json({market_data:{current_price:{usd:100}}}));
  assert.equal(fallback.data.price,null);
  await assert.rejects(()=>verifyStatement({...snapshot,currency:'XXX'},deps));
});

test('gift and nomad statements verify their own receipts and keep unpriced months visible',async()=>{
  const {snapshot,deps}=await input();
  const [source]=snapshot.receipts;
  const gift=await verifyStatement({...snapshot,template:'gift',receipts:[{
    ...source,purpose:'gift',count:false,note:'Sibling · relocation gift'
  }]},deps);
  assert.equal(gift.statementCents,15000);
  assert.equal(gift.earningsCents,0);
  assert.equal(gift.rows[0].note,'Sibling · relocation gift');
  const nomad=await verifyStatement({...snapshot,template:'nomad',receipts:[{
    ...source,purpose:'recurring',count:false
  }]},{...deps,price:async()=>({status:502})});
  assert.equal(nomad.unpriced,1);
  assert.equal(nomad.rows[0].payerGroup,1);
  assert.equal(nomad.rows[0].source,undefined);
  assert.equal(nomad.rows[0].sender,undefined);
  assert.deepEqual(templates.statementMonths(nomad.rows),[{month:'2026-12',cents:0,receipts:1,unpriced:1}]);
  for(const template of ['gift','nomad']){
    await assert.rejects(()=>verifyStatement({...snapshot,template},deps),/does not match/);
  }
});

test('nomad consistency separates empty and unpriced months and groups repeat senders',()=>{
  const rows=[
    {at:'2026-01-02',cents:10000,payerGroup:1,name:'Studio'},
    {at:'2026-01-15',cents:20000,payerGroup:1,name:'Studio'},
    {at:'2026-02-01',cents:90000,payerGroup:1,name:'Studio'},
    {at:'2026-02-02',cents:null,payerGroup:2,name:'Studio'},
    {at:'2026-03-01',cents:null,payerGroup:1},
    {at:'2026-06-01',cents:10000,payerGroup:2},
    {at:'2026-08-01',cents:99999,payerGroup:2},
  ];
  const consistency=templates.nomadConsistency(rows,'2026-01-01','2026-07-31');
  assert.equal(consistency.totalMonths,7);
  assert.equal(consistency.activeMonths,4);
  assert.equal(consistency.fullyPricedMonths,2);
  assert.equal(consistency.averageCents,20000);
  assert.equal(consistency.lowestCents,10000);
  assert.deepEqual(consistency.payers,[{label:'Studio',months:3},{label:'Studio',months:2}]);
  assert.deepEqual(consistency.months[3],{month:'2026-04',endMonth:'2026-05',receipts:0});
  assert.equal(consistency.months[2].unpriced,1);
  assert.equal(templates.nomadConsistency([], '2026-01-01','2026-01-31').averageCents,null);
});

test('verified snapshots preserve applicant notes as text without using them to calculate value',async()=>{
  const {snapshot,deps}=await input();
  snapshot.receipts[0].note='  Invoice 004 · design work  ';
  const verified=await verifyStatement(snapshot,deps);
  assert.equal(verified.rows[0].note,'Invoice 004 · design work');
  assert.equal(verified.earningsCents,15000);
  snapshot.receipts[0].note='no'.repeat(251);
  await assert.rejects(()=>verifyStatement(snapshot,deps),/invalid or duplicate/);
});

test('Analyst configuration uses the Pro host and makes provider errors explicit',async()=>{
  const prior=process.env.STATABLE_COINGECKO_PRO_KEY;
  process.env.STATABLE_COINGECKO_PRO_KEY='test-pro-key';
  try{
    const result=await historicalPrice({date:'2023-12-04',coin:'solana'},async(url,options)=>{
      assert.match(url,/^https:\/\/pro-api\.coingecko\.com\/api\/v3\/coins\/solana\/history/);
      assert.equal(options.headers['x-cg-pro-api-key'],'test-pro-key');
      return Response.json({market_data:{current_price:{usd:60}}});
    });
    assert.equal(result.data.price,60);
    assert.equal(result.data.priceAt,'2023-12-04T00:00:00Z');
  }finally{
    if(prior===undefined)delete process.env.STATABLE_COINGECKO_PRO_KEY;
    else process.env.STATABLE_COINGECKO_PRO_KEY=prior;
  }
});

test('token names are mapped by requested mint, with unknown mints left unnamed',async()=>{
  const requested='2'.repeat(44),unknown='3'.repeat(44);
  const result=await tokenMetadata(requested+','+unknown,async url=>{
    assert.match(url,/\/onchain\/networks\/solana\/tokens\/multi\//);
    return Response.json({data:[
      {attributes:{address:requested,name:'Example Token',symbol:'EX'}},
      {attributes:{address:'4'.repeat(44),name:'Unrequested Token',symbol:'SKIP'}}
    ]});
  });
  assert.deepEqual(result.data.tokens,[{mint:requested,name:'Example Token',symbol:'EX'}]);
  assert.equal((await tokenMetadata('not-a-mint')).status,400);
});

test('publication requires an account and an opaque link can be revoked',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'statable-test-'));
  const {snapshot,deps}=await input();
  let currentTime=time;
  const handler=createReviewerHandler(directory,()=>currentTime,{
    authenticate:async req=>req.headers.authorization==='Bearer valid-account'?'account-id':null,
    verify:(statement,options)=>verifyStatement(statement,{...deps,...options})
  });
  const call=(method,{id='',bearer='',body}={})=>{
    const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]);
    req.method=method;
    req.headers={'content-type':'application/json',authorization:'Bearer '+bearer};
    return handler(req,null,new URL('http://localhost/?id='+id),(status,data)=>({status,data}));
  };
  const body={days:7,snapshot};
  assert.equal((await call('POST',{body})).status,401);
  assert.equal((await call('POST',{body:{days:7,snapshot:{template:'sof',markup:'<p>Unverified</p>'}},bearer:'valid-account'})).status,422);
  const created=await call('POST',{body,bearer:'valid-account'});
  assert.equal(created.status,201);
  const {id,revocationKey}=created.data;
  const publicResult=await call('GET',{id});
  assert.equal(publicResult.data.snapshot.version,2);
  const {verification}=publicResult.data;
  assert.equal(verification.status,'active');
  assert.equal(verification.fingerprint,statementFingerprint(publicResult.data.snapshot));
  const reversed=Object.fromEntries(Object.entries(publicResult.data.snapshot).reverse());
  assert.equal(verification.fingerprint,statementFingerprint(reversed));
  assert.notEqual(verification.fingerprint,statementFingerprint({...reversed,currency:'NGN'}));
  const image=png.PNG.sync.read(Buffer.from(verification.qr.split(',')[1],'base64'));
  const decoded=jsQR(new Uint8ClampedArray(image.data),image.width,image.height);
  assert.equal(decoded?.data,verification.url);
  assert.equal(new URL(verification.url).hash,'#share='+id);
  assert.equal(publicResult.data.revocationKey,undefined);
  currentTime=created.data.expiresAt;
  const expired=await call('GET',{id});
  assert.equal(expired.status,410);
  assert.equal(expired.data.status,'expired');
  assert.equal(expired.data.snapshot,undefined);
  assert.equal((await call('DELETE',{id,bearer:'x'.repeat(32)})).status,404);
  assert.equal((await call('DELETE',{id,bearer:revocationKey})).status,200);
  assert.equal((await call('GET',{id})).status,404);
});
