const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const signaturePattern=/^[1-9A-HJ-NP-Za-km-z]{80,90}$/;
const addressPattern=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const liveStore='statable-live-v1';
let demoState=typeof state==='undefined'?null:state, liveState={rows:[],payers:{}}, live=false, proof;
try{liveState=JSON.parse(localStorage.getItem(liveStore))||liveState}catch{}
// The demo and live receipt histories stay in separate storage.
function persistLive(){localStorage.setItem(liveStore,JSON.stringify(liveState))}
const decode64=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
const encode64=bytes=>btoa(String.fromCharCode(...bytes));
function decode58(value){
 if(!addressPattern.test(value))throw Error('Invalid wallet address.');
 let integer=0n;
 for(const char of value)integer=integer*58n+BigInt(alphabet.indexOf(char));
 const bytes=[];
 while(integer){bytes.unshift(Number(integer%256n));integer/=256n}
 for(const char of value){if(char!=='1')break;bytes.unshift(0)}
 if(bytes.length!==32)throw Error('Invalid wallet address.');
 return Uint8Array.from(bytes);
}
function challenge(p){
 return 'Statable wallet control\nOrigin: '+p.origin+'\nWallet: '+p.address+(p.accountId?'\nStatable account: '+p.accountId:'')+'\nIssued: '+p.issued+'\nNonce: '+p.nonce+'\nThis signature does not authorize a transaction.';
}
async function verifyProof(p){
 const key=await crypto.subtle.importKey('raw',decode58(p.address),{name:'Ed25519'},false,['verify']);
 return crypto.subtle.verify('Ed25519',key,decode64(p.signature),new TextEncoder().encode(challenge(p)));
}
async function linkWallet(accountId){
 const wallet=window.phantom?.solana;
 if(!wallet?.isPhantom)throw Error('Install or enable Phantom on this browser to sign a wallet-control message.');
 const connected=await wallet.connect();
 const p={address:connected.publicKey.toString(),origin:location.origin,issued:new Date().toISOString(),nonce:crypto.randomUUID()};
 if(accountId)p.accountId=accountId;
 const result=await wallet.signMessage(new TextEncoder().encode(challenge(p)),'utf8');
 p.signature=encode64(result.signature);
 if(!await verifyProof(p))throw Error('The wallet signature could not be verified.');
 return p;
}
async function api(path,params){
 const response=await fetch('/api/'+path+'?'+new URLSearchParams(params));
 const data=await response.json();
 if(!response.ok)throw Error(data.error||'Provider request failed.');
 return data;
}
function parseTokenReceipt(tx,address){
 const message=tx.transaction?.message;
 const programs=new Set(['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA','TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb']);
 const allowed=new Set(['ComputeBudget111111111111111111111111111111','ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL']);
 const transfers=message?.instructions.filter(i=>programs.has(i.programId)&&['transfer','transferChecked','transferCheckedWithFee'].includes(i.parsed?.type))||[];
 if(transfers.length!==1||message.instructions.some(i=>i!==transfers[0]&&!allowed.has(i.programId)))throw Error('No supported direct token transfer.');
 const {source,destination}=transfers[0].parsed.info;
 const keys=message.accountKeys.map(k=>typeof k==='string'?k:k.pubkey);
 const src=keys.indexOf(source),dst=keys.indexOf(destination);
 if(src<0||dst<0||src===dst||tx.meta.innerInstructions?.some(group=>group.instructions.some(i=>programs.has(i.programId)&&!['initializeAccount','initializeAccount2','initializeAccount3','initializeImmutableOwner','getAccountDataSize'].includes(i.parsed?.type))))throw Error('Ambiguous token movement.');
 const pre=tx.meta.preTokenBalances||[],post=tx.meta.postTokenBalances||[];
 const beforeSource=pre.find(b=>b.accountIndex===src),after=post.find(b=>b.accountIndex===dst);
 const before=pre.find(b=>b.accountIndex===dst);
 if(!after||after.owner!==address||!beforeSource?.owner||beforeSource.owner===address||beforeSource.mint!==after.mint||
    (before&&(before.owner!==address||before.mint!==after.mint)))throw Error('Could not prove token sender and recipient.');
 const decimals=after.uiTokenAmount.decimals;
 if(!Number.isInteger(decimals)||decimals<0||decimals>255)throw Error('Unknown token precision.');
 const units=BigInt(after.uiTokenAmount.amount)-BigInt(before?.uiTokenAmount.amount??'0');
 if(units<=0n)throw Error('No positive token receipt.');
 let digits=units.toString().padStart(decimals+1,'0');
 if(decimals)digits=digits.slice(0,-decimals)+'.'+digits.slice(-decimals);
 return {source:beforeSource.owner,sourceAccount:source,destinationAccount:destination,mint:after.mint,units:units.toString(),decimalAmount:digits,at:new Date(tx.blockTime*1000).toISOString()};
}
function parseReceipt(tx,address){
 if(!tx?.meta||tx.meta.err||!Number.isSafeInteger(tx.blockTime))throw Error('A successful finalized transaction with a timestamp is required.');
 const instructions=tx.transaction?.message?.instructions||[];
 const payments=instructions.filter(i=>i.program==='system'&&i.parsed?.type==='transfer'&&i.parsed.info?.destination===address&&i.parsed.info.source!==address);
 if(payments.length!==1||instructions.some(i=>i.programId!=='ComputeBudget111111111111111111111111111111'&&i!==payments[0])||tx.meta.innerInstructions?.some(i=>i.instructions.length))throw Error('Import requires one direct SOL transfer into your signed wallet. Swaps and multi-instruction transfers are unsupported.');
 const {source,lamports}=payments[0].parsed.info;
 if(!Number.isSafeInteger(lamports)||lamports<=0)throw Error('Unsupported transfer amount.');
 return {source,lamports,at:new Date(tx.blockTime*1000).toISOString()};
}
function parseAnyReceipt(tx,address){
 if(!tx?.meta||tx.meta.err||!Number.isSafeInteger(tx.blockTime))throw Error('A successful finalized transaction with a timestamp is required.');
 try{return parseReceipt(tx,address)}catch{return parseTokenReceipt(tx,address)}
}
function walletMovement(tx,address){
 const meta=tx?.meta,message=tx?.transaction?.message;
 if(!meta||!message||!Array.isArray(message.accountKeys))return null;
 const keys=message.accountKeys.map(key=>typeof key==='string'?key:key.pubkey);
 const index=keys.indexOf(address);
 const fee=index===0&&Number.isSafeInteger(meta.fee)?String(meta.fee):'0';
 const movements=new Map();
 if(index>=0&&Number.isSafeInteger(meta.preBalances?.[index])&&Number.isSafeInteger(meta.postBalances?.[index])){
  const delta=BigInt(meta.postBalances[index])-BigInt(meta.preBalances[index])+BigInt(fee);
  if(delta)movements.set('SOL',{mint:null,units:delta,decimals:9});
 }
 for(const [balances,sign] of [[meta.preTokenBalances,-1n],[meta.postTokenBalances,1n]]){
  for(const balance of balances||[]){
   const amount=balance.uiTokenAmount;
   if(balance.owner!==address||typeof balance.mint!=='string'||!/^\d{1,20}$/.test(amount?.amount||'')||
      !Number.isInteger(amount.decimals)||amount.decimals<0||amount.decimals>255)continue;
   const current=movements.get(balance.mint);
   if(current&&current.decimals!==amount.decimals)continue;
   movements.set(balance.mint,{mint:balance.mint,units:(current?.units??0n)+sign*BigInt(amount.amount),
    before:(current?.before??0n)+(sign<0n?BigInt(amount.amount):0n),decimals:amount.decimals});
  }
 }
 const changes=[...movements.values()].filter(item=>item.units!==0n).map(item=>({...item,units:item.units.toString(),
  ...(item.before===undefined?{}:{before:item.before.toString()})}));
 const jupiter='JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
 const instructions=message.instructions||[];
 const housekeeping=new Set(['ComputeBudget111111111111111111111111111111','ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL']);
 return {changes,fee,unknownNative:index>=0&&(!Number.isSafeInteger(meta.preBalances?.[index])||!Number.isSafeInteger(meta.postBalances?.[index])),failed:!!meta.err,jupiter:instructions.filter(i=>i.programId===jupiter).length===1&&instructions.every(i=>i.programId===jupiter||housekeeping.has(i.programId))};
}
function displayUnits(units,decimals){
 const raw=String(units),negative=raw.startsWith('-');
 const absolute=negative?raw.slice(1):raw;
 if(!decimals)return raw;
 const digits=absolute.padStart(decimals+1,'0');
 const fraction=digits.slice(-decimals).replace(/0+$/,'');
 return (negative?'-':'')+digits.slice(0,-decimals)+(fraction?'.'+fraction:'');
}
const usdcMint='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
// Allocate observed sales to reviewed SOL first. This is a scenario, not lot provenance.
function incomeSales(receipts,entries,end){
 const expected=new Map(receipts.map(r=>[r.sig,BigInt(r.facts.lamports)]));
 const start=receipts.map(r=>r.date).sort()[0];
 const timeline=[];
 for(const entry of entries){
  if(!Number.isSafeInteger(entry.blockTime))return {gap:'Missing transaction time.'};
  const day=new Date(entry.blockTime*1000).toISOString().slice(0,10);
  if(day<start||day>=end)continue;
  const m=entry.movement;
  if(!m||m.unknownNative)return {gap:'Missing SOL balance data.'};
  if(m.failed)continue;
  const native=m.changes.find(c=>c.mint===null);
  if(!native)continue;
  if(!Number.isSafeInteger(entry.slot))return {gap:'Missing transaction order.'};
  timeline.push({...entry,day,units:BigInt(native.units)});
 }
 timeline.sort((a,b)=>a.slot-b.slot);
 let remaining=0n,proceeds=0;
 const sales=[];
 for(const [i,item] of timeline.entries()){
  if(item.slot===timeline[i+1]?.slot)return {gap:'Multiple SOL movements share a slot. Their order is uncertain.'};
  if(expected.has(item.signature)){
   if(expected.get(item.signature)!==item.units)return {gap:'A reviewed payment differs from its wallet balance change.'};
   remaining+=item.units;
   expected.delete(item.signature);
  }else if(item.units<0n&&remaining>0n){
   const m=item.movement;
   const quote=m.changes.find(c=>c.mint===usdcMint&&c.decimals===6);
   if(!m.jupiter||m.changes.length!==2||!quote||BigInt(quote.units)<=0n)
    return {gap:'A SOL transfer or unsupported trade prevents matching sales to income.'};
   const sold=-item.units;
   const allocated=sold>remaining?remaining:sold;
   const amount=Number(quote.units)/1e6*Number(allocated)/Number(sold);
   proceeds+=amount;
   remaining-=allocated;
   sales.push({day:item.day,sol:Number(allocated)/1e9,amount});
  }
 }
 if(expected.size)return {gap:'Some reviewed SOL payments are missing from wallet history.'};
 return {remaining:Number(remaining)/1e9,proceeds,sales};
}
function observedTradeResults(entries){
 const lots=new Map(),results=[];
 const ordered=entries.filter(entry=>entry.movement&&!entry.movement.failed).sort((a,b)=>a.slot-b.slot);
 const counts=new Map();
 for(const e of ordered)counts.set(e.slot,(counts.get(e.slot)||0)+1);
 for(const entry of ordered){
  const changes=entry.movement.changes.filter(item=>item.mint);
  const quote=changes.find(item=>item.mint===usdcMint&&item.decimals===6);
  const asset=changes.find(item=>item.mint!==usdcMint);
  const isSwap=entry.movement.jupiter&&entry.movement.changes.length===2&&changes.length===2&&quote&&asset&&
   BigInt(quote.units)*BigInt(asset.units)<0n&&counts.get(entry.slot)===1;
  if(!isSwap){
   for(const change of changes)if(change.mint!==usdcMint)lots.delete(change.mint);
   continue;
  }
  const quantity=BigInt(asset.units),before=BigInt(asset.before??'-1'),payment=BigInt(quote.units);
  const inventory=lots.get(asset.mint)||[];
  const known=inventory.reduce((sum,lot)=>sum+lot.quantity,0n);
  if(known!==before){
   lots.delete(asset.mint);
   if(quantity<0n)results.push({signature:entry.signature,mint:asset.mint,pnl:null,reason:'Earlier acquisition cost is missing.'});
   continue;
  }
  if(quantity>0n){inventory.push({quantity,cost:-payment});lots.set(asset.mint,inventory);continue}
  let remaining=-quantity,cost=0n;
  if(remaining>known){lots.delete(asset.mint);continue}
  while(remaining>0n){
   const lot=inventory[0],used=lot.quantity<remaining?lot.quantity:remaining;
   const allocated=lot.cost*used/lot.quantity;
   lot.quantity-=used;lot.cost-=allocated;remaining-=used;cost+=allocated;
   if(lot.quantity===0n)inventory.shift();
  }
  results.push({signature:entry.signature,mint:asset.mint,pnl:(payment-cost).toString()});
 }
 return results;
}
function portfolioYearStart(date,years=1){
 const cutoff=new Date(date);
 const month=cutoff.getUTCMonth();
 cutoff.setUTCFullYear(cutoff.getUTCFullYear()-years);
 if(cutoff.getUTCMonth()!==month)cutoff.setUTCDate(0);
 return cutoff.toISOString().slice(0,10);
}
function portfolioPage(page,from,previous=''){
 const entries=[];
 let before=previous, boundary=false, undated=false;
 for(const item of page){
  if(!signaturePattern.test(item.signature))continue;
  if(!Number.isSafeInteger(item.blockTime)){
   undated=true;before=item.signature;continue;
  }
  const date=new Date(item.blockTime*1000).toISOString().slice(0,10);
  if(date<from){boundary=true;break}
  before=item.signature;entries.push(item);
 }
 return {entries,before,boundary,undated,exhausted:!boundary&&page.length<12};
}
async function inspectUpstream(receipt,signature,request=api){
 const source=receipt.sourceAccount||receipt.source;
 const cutoff=Date.parse(receipt.at);
 const entries=await request('history',{address:source,before:signature});
 const observed=[];
 let unavailable=0,checked=0;
 for(const entry of entries){
  if(observed.length===3||checked===8)break;
  if(entry.err||!Number.isSafeInteger(entry.blockTime)||entry.blockTime*1000>=cutoff||!signaturePattern.test(entry.signature))continue;
  checked++;
  let transaction;
  try{transaction=await request('transaction',{signature:entry.signature})}catch{unavailable++;continue}
  if(!transaction){unavailable++;continue}
  let candidate;
  try{candidate=parseAnyReceipt(transaction,receipt.source)}catch{continue}
  if(Date.parse(candidate.at)>=cutoff||(candidate.mint??null)!==(receipt.mint??null))continue;
  if(receipt.sourceAccount&&candidate.destinationAccount!==receipt.sourceAccount)continue;
  observed.push({signature:entry.signature,address:candidate.source,at:candidate.at,
    amount:candidate.decimalAmount??(candidate.lamports/1e9).toString()});
 }
 return {observed,checked,unavailable,scanned:entries.length,checkedAt:new Date().toISOString()};
}
if(typeof module!=='undefined'&&module.exports)module.exports={incomeSales,parseAnyReceipt,verifyProof,signaturePattern,addressPattern,walletMovement,displayUnits,observedTradeResults,usdcMint,portfolioYearStart,portfolioPage};
async function importReceipt(signature){
 if(!proof)throw Error('Sign a wallet-control message first.');
 if(!signaturePattern.test(signature))throw Error('Enter a valid transaction signature.');
 if(state.rows.some(row=>row.chain?.signature===signature))throw Error('This receipt is already imported.');
 const match=proof;
 const facts=parseReceipt(await api('transaction',{signature}),match.address);
 const date=facts.at.slice(0,10),amount=facts.lamports/1e9;
 let rate=null;
 try{
  const quote=await api('price',{coin:'solana',date});
  if(Number.isFinite(quote.price)&&quote.price>0)rate=quote.price;
 }catch{}
 const payer=state.payers[facts.source];
 const row={id:100+state.rows.length,date,address:facts.source,name:payer?.future?payer.name:facts.source,amount,token:'SOL',p:6,usd:rate===null?null:Math.round(rate*amount*100)/100,record:'',earn:false,override:false,identity:payer?.future?'Identified by applicant':'Onchain address',chain:{...facts,signature,proof:match,rate}};
 if(state.rows.some(row=>row.chain?.signature===signature))throw Error('This receipt is already imported.');
 state.rows.push(row);
 try{persistLive()}catch(error){state.rows.pop();throw error}
 from=[from,date].sort()[0];to=[to,date].sort()[1];
}
function inspectLive(row){
 const c=row.chain;
 const explorer=signaturePattern.test(c.signature)?'<a target="_blank" rel="noopener noreferrer" href="https://explorer.solana.com/tx/'+c.signature+'">Open in Solana Explorer</a>':'';
 popup('Inspect source','<p><strong>Solana mainnet receipt</strong><br>'+esc(c.at)+' · '+esc(c.lamports)+' lamports<br>From '+esc(c.source)+'<br>To '+esc(c.proof?.address)+'</p><p>'+explorer+'</p><p><strong>Claimed sender and purpose</strong><br>'+esc(row.name)+' · '+esc(purposes[row.p])+'<br>Record reference (applicant supplied): '+esc(row.record||'None')+'</p><p><strong>Historical valuation</strong><br>'+(c.rate==null?'Unpriced. Excluded from USD totals.':'CoinGecko SOL/USD daily snapshot · '+esc(row.date)+' 00:00 UTC · '+usd(c.rate)+' per SOL')+'</p><button id="recheck">Verify wallet signature and transfer</button><p id="verification" role="status"></p>');
 $('#recheck').onclick=async()=>{
  const status=$('#verification');
  status.textContent='Checking…';
  try{
   if(!await verifyProof(c.proof))throw Error('Wallet signature is invalid.');
   const actual=parseReceipt(await api('transaction',{signature:c.signature}),c.proof.address);
   if(actual.source!==c.source||actual.lamports!==c.lamports||actual.at!==c.at||row.address!==actual.source||row.date!==actual.at.slice(0,10)||row.token!=='SOL'||row.amount!==actual.lamports/1e9)throw Error('The transaction differs from this statement.');
   status.textContent='Wallet-control signature and finalized transfer match. Signature issued '+c.proof.issued+'.';
  }catch(error){status.textContent=error.message}
 };
}
if(demoState){
const renderBase=render;
render=function(){
 renderBase();
 const badge=$('main .badge');
 if(view!=='workspace'&&(report.mode==='live'||report.rows.some(r=>r.chain))){
  badge.textContent=view==='preview'?'Live receipts · Disclosure preview':'Live receipts · Reviewer view';
 }
 if(view!=='workspace')return;
 const panel=document.createElement('section');
 panel.innerHTML='<div class="bar"><button id="mode">'+(live?'Open demo workspace':'Open live workspace')+'</button>'+(live?'<button id="sign-wallet">Sign wallet-control message</button>':'')+'</div>'+(live?'<p id="wallet-state"></p><form id="import-receipt"><label>Finalized mainnet transfer signature <input name="signature" required size="35"></label><button class="primary">Import SOL receipt</button></form><p role="status" id="wallet-status"></p>':'');
 $('main').prepend(panel);
 $('#mode').onclick=()=>{
  live=!live;state=live?liveState:demoState;storageKey=live?liveStore:'statable-v1';
  const dates=state.rows.map(r=>r.date).sort();
  const today=new Date().toISOString().slice(0,10);
  from=live?(dates[0]||today):'2026-09-01';to=live?(dates.at(-1)||today):'2026-10-31';
  render();
 };
 if(!live)return;
 badge.textContent='Live workspace · Solana mainnet';
 $('#sol').closest('section').hidden=true;
 $('#wallet-state').textContent=proof?'Signed wallet: '+proof.address:'Sign with Phantom to verify wallet control before importing.';
 $('#sign-wallet').onclick=async e=>{
  const button=e.currentTarget,status=$('#wallet-status');button.disabled=true;
  try{proof=await linkWallet();render()}catch(error){status.textContent=error.message}finally{button.disabled=false}
 };
 $('#import-receipt').onsubmit=async e=>{
  e.preventDefault();
  const form=e.currentTarget,button=form.querySelector('button'),status=$('#wallet-status');
  button.disabled=true;$('#mode').disabled=true;$('#sign-wallet').disabled=true;status.textContent='Importing finalized transfer and looking up price…';
  try{await importReceipt(new FormData(form).get('signature').trim());render();$('#wallet-status').textContent='Receipt imported. Review its purpose and earnings inclusion.'}
  catch(error){status.textContent=error.message;$('#mode').disabled=false;$('#sign-wallet').disabled=false}
  finally{button.disabled=false}
 };
};
const buildBase=build;
// Mark empty live statements as live as well.
const createPreview=()=>{report=buildBase();report.mode=live?'live':'demo';view='preview';render()};
const renderWorkspace=render;
render=function(){
 renderWorkspace();
 if(view==='workspace')$('#preview').onclick=()=>{
  if(!from||!to||from>to){alert('Choose a valid date range.');return}
  createPreview();
 };
};
render();
}
