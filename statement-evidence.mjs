import wallet from './wallet.js';
import {historicalPrice} from './market-data.mjs';
import templates from './statement-templates.js';

const {verifyProof,parseAnyReceipt,signaturePattern,addressPattern}=wallet;
const purposes=new Set(['client','recurring','grant','gift','reward','reimb','loan','lp_return','unknown']);
const {statementTemplates,isEarningsStatement,matchesFocusedStatement}=templates;
const day=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
export const maxVerifiedReceipts=20;

export async function fetchFinalizedTransaction(signature,request=fetch){
  const response=await request(process.env.STATABLE_SOLANA_RPC||'https://api.mainnet-beta.solana.com',{
    method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(8000),
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getTransaction',params:[signature,{encoding:'jsonParsed',maxSupportedTransactionVersion:0,commitment:'finalized'}]})
  });
  if(!response.ok)throw Error('Solana could not verify a transaction. Try again.');
  const data=await response.json();
  if(data.error)throw Error('Solana could not verify a transaction. Try again.');
  return data.result;
}

export async function verifyStatement(input,{now=Date.now,transaction=fetchFinalizedTransaction,price=historicalPrice,accountId}={}){
  const {template,from,to,proof,receipts,showAddresses,currency='USD'}=input??{};
  if(!templates.statementCurrencies.includes(currency)||!Object.hasOwn(statementTemplates,template)||!day(from)||!day(to)||from>to||
    !Array.isArray(receipts)||!receipts.length||receipts.length>maxVerifiedReceipts){
    throw Error('Select a valid reporting period with 1 to '+maxVerifiedReceipts+' receipts.');
  }
  const expectedOrigin=process.env.STATABLE_PUBLIC_ORIGIN||'https://statable-proof.vercel.app';
  const localOrigin=!process.env.VERCEL&&/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(proof?.origin||'');
  const issued=Date.parse(proof?.issued);
  if(!proof||!accountId||proof.accountId!==accountId||typeof proof.address!=='string'||!addressPattern.test(proof.address)||
    typeof proof.signature!=='string'||!(/^[A-Za-z0-9+/]{86}==$/.test(proof.signature))||
    typeof proof.nonce!=='string'||!/^[a-f0-9-]{36}$/i.test(proof.nonce)||
    !Number.isFinite(issued)||issued>now()+60000||issued<now()-86400000||
    !(proof.origin===expectedOrigin||localOrigin)||!await verifyProof(proof).catch(()=>false)){
    throw Error('Reconnect and sign a fresh wallet-control message to publish.');
  }
  const signatures=new Set();
  const focused=Boolean(statementTemplates[template].total);
  for(const row of receipts){
    if(!row||typeof row.signature!=='string'||!signaturePattern.test(row.signature)||signatures.has(row.signature)||
      typeof row.name!=='string'||row.name.length>100||!purposes.has(row.purpose)||typeof row.count!=='boolean'||
      (row.note!==undefined&&(typeof row.note!=='string'||row.note.length>500))){
      throw Error('Statement contains an invalid or duplicate receipt.');
    }
    signatures.add(row.signature);
    if(focused&&!matchesFocusedStatement(template,row))throw Error('A receipt purpose does not match this statement.');
  }
  const priceCache=new Map();
  const payerGroups=new Map();
  const results=[];
  const disclose=showAddresses===true;
  for(let offset=0;offset<receipts.length;offset+=4){
    const batch=await Promise.all(receipts.slice(offset,offset+4).map(async row=>{
      const facts=parseAnyReceipt(await transaction(row.signature),proof.address);
      const date=facts.at.slice(0,10);
      if(date<from||date>to)throw Error('A verified transaction is outside the selected period.');
      const priceKey=(facts.mint||'solana')+':'+date;
      if(!priceCache.has(priceKey))priceCache.set(priceKey,price({date,currency,...(facts.mint?{mint:facts.mint}:{coin:'solana'})}).catch(()=>null));
      const quote=(await priceCache.get(priceKey))?.data;
      const amount=facts.decimalAmount??String(facts.lamports/1e9);
      const cents=Math.round(Number(amount)*quote?.price*100);
      const priced=Number.isFinite(quote?.price)&&Number.isSafeInteger(cents);
      const count=row.count&&['client','recurring'].includes(row.purpose);
      const name=!row.name.trim()||addressPattern.test(row.name)?null:row.name.trim();
      return {at:facts.at,amount,asset:facts.mint?(quote?.symbol||'SPL token'):'SOL',mint:facts.mint??null,
        name,purpose:row.purpose,count,cents:priced?cents:null,price:priced?quote.price:null,priceAt:priced?quote.priceAt:null,
        ...(template==='nomad'?{source:facts.source}:{}),
        ...(row.note?.trim()?{note:row.note.trim()}:{}),
        ...(disclose?{sender:facts.source,signature:row.signature}:{})};
    }));
    results.push(...batch);
  }
  const add=rows=>{
    const cents=rows.reduce((sum,row)=>sum+(row.cents??0),0);
    if(!Number.isSafeInteger(cents))throw Error('The total exceeds supported reporting precision.');
    return cents;
  };
  return {version:2,template,title:statementTemplates[template].title,from,to,verifiedAt:new Date(now()).toISOString(),walletProofAt:proof.issued,
    currency,...(disclose?{wallet:proof.address}:{}),rows:isEarningsStatement(template)?results.filter(row=>row.count):results.map(({source,...row})=>{
      if(template!=='nomad')return row;
      if(!payerGroups.has(source))payerGroups.set(source,payerGroups.size+1);
      return {...row,payerGroup:payerGroups.get(source)};
    }),
    earningsCents:add(results.filter(row=>row.count)),externalCents:template==='sof'?add(results.filter(row=>row.purpose!=='lp_return')):null,
    ...(focused?{statementCents:add(results)}:{}),
    unpriced:results.filter(row=>row.cents===null&&(focused||template==='sof'||row.count)).length};
}
