import test from 'node:test';
import assert from 'node:assert/strict';
import wallet from '../wallet.js';

const {walletMovement,displayUnits,observedTradeResults,usdcMint,portfolioPage,portfolioYearStart}=wallet;
const mint='ExampleMint';
const balance=(owner,amount)=>({owner,mint,uiTokenAmount:{amount,decimals:6}});

test('wallet movement preserves exact token units and separates the SOL fee',()=>{
  const transaction={transaction:{message:{accountKeys:[{pubkey:'wallet'}],instructions:[]}},meta:{
    err:null,fee:5000,preBalances:[1000000000],postBalances:[899995000],
    preTokenBalances:[balance('wallet','10000000000000000000'),balance('someone-else','2000')],
    postTokenBalances:[balance('wallet','10000000000000000001'),balance('someone-else','1000')]
  }};
  const result=walletMovement(transaction,'wallet');
  assert.equal(result.fee,'5000');
  assert.deepEqual(result.changes.map(({mint,units})=>[mint,units]),[[null,'-100000000'],[mint,'1']]);
  assert.equal(displayUnits(result.changes[1].units,6),'0.000001');
  assert.equal(displayUnits('-100000000',9),'-0.1');
});

const event=(slot,signature,units,before,quote,jupiter=true)=>({slot,signature,movement:{jupiter,failed:false,changes:[
  {mint,units:String(units),before:String(before),decimals:6},
  {mint:usdcMint,units:String(quote),decimals:6}
]}});

test('P&L matches acquisition lots and leaves missing basis unresolved',()=>{
  const bought=event(1,'buy',1000,0,-100000000);
  const sold=event(2,'sale',-500,1000,75000000);
  assert.deepEqual(observedTradeResults([sold,bought]),[{signature:'sale',mint,pnl:'25000000'}]);
  assert.equal(observedTradeResults([sold])[0].pnl,null);
  const unrecognized=event(2,'other',-100,1000,0,false);
  const later=event(3,'later',-200,900,35000000);
  assert.equal(observedTradeResults([later,bought,unrecognized])[0].pnl,null);
});

test('initial portfolio year stops at the boundary without skipping the first older transaction',()=>{
  const at=date=>Date.parse(date)/1000;
  const recent={signature:'2'.repeat(88),blockTime:at('2026-12-05T12:00:00Z')};
  const boundary={signature:'3'.repeat(88),blockTime:at('2025-12-05T01:00:00Z')};
  const older={signature:'4'.repeat(88),blockTime:at('2025-12-04T23:59:00Z')};
  const year=portfolioYearStart('2026-12-05T12:00:00Z');
  assert.equal(year,'2025-12-05');
  assert.equal(portfolioYearStart('2028-02-29T12:00:00Z'),'2027-02-28');
  const page=portfolioPage([recent,boundary,older],year);
  assert.deepEqual(page.entries,[recent,boundary]);
  assert.equal(page.before,boundary.signature);
  assert.equal(page.boundary,true);
  assert.equal(page.exhausted,false);
  const previous=portfolioPage([older],'2024-12-05',page.before);
  assert.deepEqual(previous.entries,[older]);
  assert.equal(previous.exhausted,true);
});
