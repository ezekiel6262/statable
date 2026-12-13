import test from 'node:test';
import assert from 'node:assert/strict';
import {renderUi} from '../render-ui.mjs';

test('live simulation uses reviewed native SOL and verified USDC, keeping receipts unchanged',async()=>{
  const html=await renderUi(false);
  const source=html.slice(html.indexOf('function compareIncome'),html.indexOf('function incomeOverview'));
  const dom={'#simShare':{value:'70'},'#dTo':{value:'2025-01-31'}};
  const $=id=>dom[id]??={};
  const sol={asset:'SOL',date:'2025-01-01',facts:{lamports:2e9},amt:2,usd:200,count:true,purpose:'client'};
  const stable={...sol,asset:'USDC',usd:300,facts:{mint:'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'}};
  const rows=[sol,stable,{...stable,facts:{mint:'fake'}},{...sol,open:true},{...sol,usd:null},{...sol,count:false}];
  const before=structuredClone(rows);
  const run=new Function('$','periodRows','api',`
    const DEMO=false,liveProof=true,period=()=>'January',usd=String,EARN=new Set(['client']);
    ${html.match(/const inEarnings=.*;/)[0]}
    ${html.match(/const sum=a=>a.reduce.*;/)[0]}
    ${source}
    return simulation;
  `)($,()=>rows,async(_,params)=>params.date==='2025-02-01'?{price:150}:null);
  await run();
  assert.match($('#simValues').innerHTML,/530</);
  assert.match($('#simScope').textContent,/2 of 4/);
  for(const [share,value] of [[0,600],[100,500]]){
    $('#simShare').value=share;
    $('#simShare').oninput();
    assert.ok($('#simValues').innerHTML.includes('Convert '+share+'%</div><div class="v num" style="overflow-wrap:anywhere;color:var(--blue)">'+value));
  }
  assert.deepEqual(rows,before);
  $('#dTo').value='2025-02-01';
  await run();
  assert.equal($('#simControls').hidden,true);
  assert.match($('#simScope').textContent,/No closing/);
});
