import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {start} from '../server.mjs';

test('live and demo routes serve separate fixture sets',async t=>{
  const server=start(0);
  t.after(()=>server.close());
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const [live,demo,onboarding]=await Promise.all(['/','/demo','/onboarding'].map(async path=>{
    const response=await fetch(origin+path);
    assert.equal(response.status,200);
    return response.text();
  }));
  assert.match(live,/data-statable-mode="live"/);
  assert.match(live,/const R=\[\];/);
  assert.doesNotMatch(live,/id:'r1',date:/);
  assert.doesNotMatch(live,/<h3>What an explorer shows<\/h3>/);
  assert.doesNotMatch(live,/Sample data from the demo workspace\. Select any receipt/);
  assert.match(live,/Select a receipt to inspect its source and supporting evidence/);
  assert.match(live,/Last 3 years/);
  assert.match(live,/Scan selected dates/);
  assert.match(live,/<details class="scan-signature"><summary>Import a transaction by signature<\/summary>/);
  assert.match(live,/<tbody id="scannedActivity">/);
  assert.match(live,/const width=interrupted\?Math.min\(99,percent\):percent/);
  assert.match(live,/Prepare freelance income/);
  const receipts=live.slice(live.indexOf('function receipts(){'),live.indexOf("$$('#rFilter button').forEach"));
  assert.doesNotMatch(receipts,/Freelance earnings|Counts toward earnings/);
  const dateFunction=live.slice(live.indexOf('function trailingReceiptDates('),live.indexOf('let receiptRange='));
  const dates=new Function(dateFunction+'return trailingReceiptDates(3,new Date("2026-05-31T12:00:00Z"));')();
  assert.deepEqual(dates,{from:'2026-02-28',to:'2026-05-31'});
  const progressSource=live.slice(live.indexOf('function scanProgress('),live.indexOf('function coverageForDates('));
  const progress=new Function(progressSource+'return scanProgress')();
  assert.equal(progress([]).label,'Selected-range scan not started');
  assert.equal(progress([{done:true},{done:false}]).label,'Scan paused');
  assert.equal(progress([{done:true}],{issue:true}).label,'Scan interrupted');
  assert.equal(progress([{done:true}]).label,'Scan finished');
  assert.equal(progress([],{running:true}).label,'Scan in progress');
  assert.match(live,/SOL balance/);
  assert.match(live,/Link wallet &amp; save to account/);
  assert.match(onboarding,/Set up your Statable workspace/);
  assert.match(onboarding,/id="onbStartScan"/);
  assert.match(onboarding,/id="onbOverview"/);
  assert.doesNotMatch(onboarding,/id:'r1',date:/);
  assert.doesNotMatch(demo,/id="v-onboarding"/);
  assert.match(demo,/data-statable-mode="demo"/);
  assert.match(demo,/id:'r1',date:/);
  assert.match(demo,/Fictional signed gift declaration/);
  assert.doesNotMatch(live,/Fictional signed gift declaration/);
  const templatesResponse=await fetch(origin+'/statement-templates.js');
  assert.equal(templatesResponse.status,200);
  const templateSource=await templatesResponse.text();
  assert.match(templateSource,/Nomad Proof/);
  assert.match(templateSource,/Gift Statement/);
  assert.match(demo,/<h3>What an explorer shows<\/h3>/);
  assert.match(demo,/Sample data from the demo workspace\. Select any receipt/);
  assert.doesNotMatch(demo,/Select a receipt to inspect its source and supporting evidence/);
  const source=live.slice(live.indexOf('function onboardingStep('),live.indexOf('function openFromOnboarding('));
  const step=new Function(source+'return onboardingStep')();
  assert.equal(step(false,null,null,null),0);
  assert.equal(step(true,null,null,null),1);
  assert.equal(step(true,{id:'a'},null,null),2);
  assert.equal(step(true,{id:'a'},{address:'wallet'},'b'),2);
  assert.equal(step(true,{id:'a'},{address:'wallet'},'a'),3);
  for(const page of [live,demo,onboarding]){
    for(const script of page.matchAll(/<script>([\s\S]*?)<\/script>/g))new Function(script[1]);
  }
});
test('marketing navigation stays hidden before routing and outside the homepage',async()=>{
  const {renderUi}=await import('../render-ui.mjs');
  for(const demo of [false,true]){
    const html=await renderUi(demo);
    assert.match(html,/<header [^>]*id="top" hidden>/);
    assert.match(html,/<footer id="foot" hidden>/);
    assert.doesNotMatch(html,/demo-notice/);
    const elements={};
    const $=id=>elements[id]??={style:{},classList:{toggle(){}}};
    let transitions=0;
    const document={querySelector(){return null},body:{classList:{toggle(){},remove(){}}},startViewTransition(go){transitions++;go()}};
    const show=new Function('DEMO','$','document',`
      const hero={active(){}},setTimeout=()=>{},$$=()=>[],window={scrollTo(){}},RM=false,liveProof=null,render=()=>{};
      ${html.slice(html.indexOf('const APP=['),html.indexOf("addEventListener('hashchange'"))}
      return show;
    `)(demo,$,document);
    for(const route of [demo?'workspace':'quick-preview','home','workspace','receipts','statements','connect','payers','docs',demo?'reviewer':'onboarding','home']){
      show(route);
      document.querySelector=()=>({});
      for(const id of ['#top','#foot'])assert.equal($(id).hidden,route!=='home',route+' '+id);
    }
    assert.equal(transitions,9);
  }
});
