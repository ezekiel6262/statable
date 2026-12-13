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
