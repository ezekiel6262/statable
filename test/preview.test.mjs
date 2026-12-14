import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fetchFinalizedTransaction} from '../statement-evidence.mjs';

test('proof verification accepts finalized version 1 and earlier transactions',async()=>{
  const tx=await fetchFinalizedTransaction('signature',async(url,options)=>{
    const {params}=JSON.parse(options.body);
    assert.deepEqual(params[1],{encoding:'jsonParsed',maxSupportedTransactionVersion:1,commitment:'finalized'});
    return Response.json({result:{version:1}});
  });
  assert.equal(tx.version,1);
});

test('preview submits the selected currency and distinguishes failed scans from empty history',async()=>{
  const source=await readFile(new URL('../quick-preview/preview.js',import.meta.url),'utf8');
  let submit,fail=false;
  const form={elements:{address:{value:'wallet'},days:{value:30},currency:{value:'EUR'}},
    addEventListener(type,handler){submit=handler}};
  const cells=[];
  const nodes={'#preview-form':form,'#preview-rows':{replaceChildren(){},insertRow(){return {
    insertCell(){const cell={append(){}};cells.push(cell);return cell}
  }}}};
  const document={querySelector:id=>nodes[id]??={},createElement:()=>({})};
  const quotes=[];
  const api=async(path,params)=>{
    if(path==='token-accounts')return [];
    if(path==='history')return [{signature:'a',blockTime:Date.now()/1000}];
    if(path==='transaction')return fail?null:{};
    quotes.push(params);return {price:50};
  };
  new Function('document','api',`
    const decode58=()=>{},fillStatementCurrencies=()=>{},signaturePattern=/a/,addressPattern=/b/;
    const parseAnyReceipt=()=>({at:new Date().toISOString(),source:'sender',lamports:2e9});
    const formatStatementMoney=(n,c)=>c+' '+n;
    ${source}
  `)(document,api);
  const event={preventDefault(){},submitter:{}};
  await submit(event);
  assert.equal(quotes[0].currency,'EUR');
  assert.equal(cells[3].textContent,'EUR 100');
  fail=true;
  await submit(event);
  assert.equal(nodes['#result'].hidden,true);
  assert.match(nodes['#status'].textContent,/No transactions could be retrieved/);
  assert.equal(event.submitter.disabled,false);
});

test('public and Phantom guests enter the workspace without an account or a preliminary scan',async()=>{
  const source=await readFile(new URL('../quick-preview/preview.js',import.meta.url),'utf8');
  const calls=[];
  let submit;
  const form={elements:{address:{value:'public'},days:{value:'90'},currency:{value:'EUR'}},
    addEventListener(type,handler){submit=handler}};
  const nodes={'#preview-form':form};
  const document={querySelector:id=>nodes[id]??={}};
  const signed={address:'connected',signature:'test'};
  new Function('document','enterGuestWallet','linkWallet',`
    const decode58=value=>{if(value==='bad')throw Error()},fillStatementCurrencies=()=>{};
    ${source}
  `)(document,(...args)=>calls.push(args),async()=>signed);
  const event={preventDefault(){},submitter:{value:'explore'}};
  await submit(event);
  form.elements.address.value='bad';
  await submit(event);
  assert.match(nodes['#status'].textContent,/valid public Solana address/);
  await nodes['#guestPhantom'].onclick();
  assert.deepEqual(calls,[[{address:'public',readOnly:true},90,'EUR'],[signed,90,'EUR']]);
});
