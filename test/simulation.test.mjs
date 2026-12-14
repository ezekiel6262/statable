import test from 'node:test';
import assert from 'node:assert/strict';
import {renderUi} from '../render-ui.mjs';

test('live simulation uses reviewed native SOL and verified USDC, keeping receipts unchanged',async()=>{
  const html=await renderUi(false);
  const source=html.slice(html.indexOf('let activeComparison'),html.indexOf('function incomeOverview'));
  const dom={'#simShare':{value:'70',focus(){this.focused=true}},'#dTo':{value:'2025-01-31'}};
  const $=id=>dom[id]??={setAttribute(key,value){this[key]=value},focus(){this.focused=true}};
  const sol={asset:'SOL',date:'2025-01-01',facts:{lamports:2e9},amt:2,usd:200,count:true,purpose:'client'};
  const stable={...sol,asset:'USDC',usd:300,facts:{mint:'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'}};
  const rows=[sol,stable,{...stable,facts:{mint:'fake'}},{...sol,open:true},{...sol,usd:null},{...sol,count:false}];
  const before=structuredClone(rows);
  const run=new Function('$','periodRows','api',`
    const portfolioState=null,DEMO=false,liveProof=true,period=()=>'January',usd=String,EARN=new Set(['client']);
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
  $('#simBalanced').onclick();
  assert.equal($('#simBalanced')['aria-pressed'],'true');
  assert.match($('#simInsight').textContent,/by 9 .*with 30/);
  $('#simCursor').value=0;
  $('#simCursor').oninput();
  assert.match($('#simReadout').innerHTML,/2025-01-01/);
  assert.match($('#simGraph').innerHTML,/polyline/);
  await $('#simLoad').onclick();
  assert.match($('#simNote').textContent,/5 additional prices unavailable/);
  $('#simCustom').onclick();
  assert.ok($('#simShare').focused);
  $('#simHold').onclick();
  assert.equal($('#simShare').value,0);
  $('#simSafe').onclick();
  assert.equal($('#simShare').value,100);
  assert.deepEqual(rows,before);
  $('#dTo').value='2025-02-01';
  await run();
  assert.equal($('#simControls').hidden,true);
  assert.match($('#simScope').textContent,/No closing/);
});

test('fictional replay and percentage-only recap use the demo data without networking',async()=>{
  const html=await renderUi(true);
  const dom={'#simShare':{value:'70'},'#observedSales':{append(){}}};
  const $=id=>dom[id]??={setAttribute(){}};
  const labels=[];
  const ctx={createLinearGradient:()=>({addColorStop(){}}),fillRect(){},fillText:t=>labels.push(t)};
  let filename;
  const document={createElement:tag=>tag==='canvas'?{getContext:()=>ctx,toDataURL:()=>''}:{click(){filename=this.download}}};
  await new Function('$','document',`
    const DEMO=true,liveProof=null,period=()=>'Q3',usd=String;
    ${html.match(/const EARN=.*;/)[0]}
    ${html.match(/const inEarnings=.*;/)[0]}
    ${html.slice(html.indexOf('const R=['),html.indexOf('const openN='))}
    ${html.slice(html.indexOf('let activeComparison'),html.indexOf('function incomeOverview'))}
    return simulation();
  `)($,document);
  assert.match($('#observedSales').textContent,/9970.1 estimated/);
  assert.match($('#simNote').textContent,/8 sampled dates/);
  assert.match($('#simDelta').textContent,/361.62 less/);
  $('#simDownload').onclick();
  assert.equal(filename,'statable-recap.png');
  assert.ok(labels.includes('-3.52%'));
  assert.match(labels.join(' '),/FICTIONAL DEMO/);
  assert.doesNotMatch(labels.join(' '),/Acme|Northwind|2026|361.62|2400|3078/);
});

test('homepage slider compares one sample payday without wallet access',async()=>{
  const html=await renderUi(false);
  const dom={'#sampleRange':{value:'70'}};
  const $=id=>dom[id]??={setAttribute(k,v){this[k]=v}};
  new Function('$',`
    const usd=String;
    ${html.match(/const sum=a=>a.reduce.*;/)[0]}
    ${html.slice(html.indexOf('function compareIncome'),html.indexOf('let simulationVersion'))}
    ${html.slice(html.indexOf('function sampleReplay'),html.indexOf('sampleReplay();')+15)}
  `)($);
  assert.equal($('#sampleValue').textContent,'1590');
  for(const [share,value] of [[0,1800],[100,1500]]){
    $('#sampleRange').value=share;
    $('#sampleRange').oninput();
    assert.equal($('#sampleValue').textContent,String(value));
    assert.equal($('#sampleDot').cy,86-(value-1500)/4);
  }
});

test('dashboard distinguishes missing prices, outstanding decisions and months across years',async()=>{
  const html=await renderUi(false);
  const summary=new Function(`
    const usd=String,EARN=new Set(['client']);
    ${html.match(/const sum=a=>a.reduce.*;/)[0]}
    ${html.match(/const inEarnings=.*;/)[0]}
    ${html.slice(html.indexOf('function isPendingPayment'),html.indexOf('function incomeOverview'))}
    return dashboardSummary;
  `)();
  const row={purpose:'client',count:true,date:'2025-12-10',usd:100};
  const metrics=summary([row,{...row,date:'2026-02-02',usd:null},{...row,open:true}],'2025-12-01','2026-02-28');
  assert.deepEqual(metrics.map(m=>m[1]),['100','2 of 3','2 of 3','1 priced']);
  assert.match(metrics[3][2],/missing prices/);
  assert.equal(summary([],'','')[0][1],'0');
});

test('guided demo keeps hypothetical results out of the reviewed income statement',async()=>{
  const html=await renderUi(true);
  const live=await renderUi(false);
  assert.match(live,/href="\/demo\/#tour"/);
  assert.doesNotMatch(live,/function startTour|id="v-tour"/);
  const dom={};
  const $=id=>dom[id]??={focus(){},setAttribute(){}};
  const location={};
  new Function('$','location',`
    const DEMO=true,liveProof=null,usd=n=>n.toFixed(2),esc=s=>s,$$=()=>[],window={scrollTo(){}};
    ${html.match(/const EARN=.*;/)[0]}
    ${html.match(/const inEarnings=.*;/)[0]}
    ${html.slice(html.indexOf('const R=['),html.indexOf('const openN='))}
    ${html.slice(html.indexOf('function compareIncome'),html.indexOf('let simulationVersion'))}
    startTour();
  `)($,location);
  const next=()=>$('#tourNext').onclick();
  assert.match($('#tourScene').innerHTML,/2561.40/);
  next();
  assert.equal($('#tourValue').textContent,'2521.98');
  $('#tourClose').onclick();
  assert.equal($('#tourValue').textContent,'2716.38');
  $('#tourSlider').value=0;
  $('#tourSlider').oninput();
  assert.equal($('#tourValue').textContent,'3078.00');
  next();
  assert.match($('#tourScene').innerHTML,/9761.40/);
  assert.doesNotMatch($('#tourScene').innerHTML,/3078.00/);
  next();
  assert.equal(location.hash,'statements');
});

test('income story ranks complete months, excludes pending income and counts gaps across years',async()=>{
  const html=await renderUi(false);
  const {monthlyStory,earn}=new Function(`
    const periodRows=()=>[{purpose:'client',count:true,usd:10},{purpose:'client',count:true,usd:20,open:true}];
    ${html.match(/const EARN=.*;/)[0]}
    ${html.match(/const inEarnings=.*;/)[0]}
    ${html.match(/const earn=.*;/)[0]}
    ${html.slice(html.indexOf('function monthlyStory'),html.indexOf('function storyMarket'))}
    return {monthlyStory,earn};
  `)();
  const row=(date,usd)=>({date,usd,purpose:'client',count:true});
  const story=monthlyStory([row('2025-12-20',300),row('2026-02-10',null),
    row('2026-02-20',5),row('2026-03-12',100),{...row('2026-01-01',900),open:true},
    row('2026-04-01',600)],'2025-12-01','2026-03-31');
  assert.equal(story.total,405);
  assert.equal(story.count,4);
  assert.equal(story.active,3);
  assert.equal(story.gaps,1);
  assert.equal(story.high.key,'2025-12');
  assert.equal(story.low.key,'2026-03');
  assert.equal(earn().length,1);
  assert.equal(monthlyStory([],'2025-01-01','2025-02-01').active,0);
});

test('income story export shares only aggregate percentages',async()=>{
  const html=await renderUi(true);
  const labels=[];
  const ctx={createLinearGradient:()=>({addColorStop(){}}),fillRect(){},fillText:t=>labels.push(t)};
  let file;
  const document={createElement:tag=>tag==='canvas'?{getContext:()=>ctx,toDataURL:()=>''}:{click(){file=this.download}}};
  const save=new Function('document',`const DEMO=true;
    ${html.slice(html.indexOf('function storyPercent'),html.indexOf('function renderStory'))}
    return storyExport;`)(document);
  save({active:2,count:4,total:9761.40,months:[{key:'2026-09',sender:'Zek'}]},{hold:5.29,split:1.59,share:70});
  assert.equal(file,'statable-income-story.png');
  const text=labels.join(' ');
  assert.match(text,/50% of months/);
  assert.match(text,/5.29%.*70%.*1.59%/);
  assert.doesNotMatch(text,/Zek|9761|2026|\$/);
});

test('incoming preview shows pending transfers without adding them to reviewed income',async()=>{
  const html=await renderUi(false);
  const {monthlyStory,isPendingPayment,dashboardSummary}=new Function(`
    const usd=String,EARN=new Set(['client']);
    ${html.match(/const sum=a=>a.reduce.*;/)[0]}
    ${html.match(/const inEarnings=.*;/)[0]}
    ${html.slice(html.indexOf('function monthlyStory'),html.indexOf('function storyMarket'))}
    ${html.slice(html.indexOf('function isPendingPayment'),html.indexOf('function incomeOverview'))}
    return {monthlyStory,isPendingPayment,dashboardSummary};
  `)();
  const from='2026-09-16',to='2026-12-14';
  const row={date:to,purpose:'unknown',open:true,usd:6.28};
  const rows=[row,{...row,usd:null},{...row,purpose:'own'},{...row,purpose:'swap'}];
  assert.equal(monthlyStory(rows,from,to).active,0);
  const preview=monthlyStory(rows,from,to,isPendingPayment);
  assert.equal(preview.total,6.28);
  assert.equal(preview.gaps,1);
  assert.equal(dashboardSummary(rows,from,to)[0][1],'6.28');
  rows.push({...row,open:false,purpose:'client',count:true,usd:4});
  assert.equal(monthlyStory(rows,from,to).total,4);
  assert.equal(dashboardSummary(rows,from,to)[0][1],'4');
});
