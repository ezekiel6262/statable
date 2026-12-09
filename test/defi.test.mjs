import test from 'node:test';
import assert from 'node:assert/strict';
import {defiData} from '../defi.mjs';

const address='11111111111111111111111111111111';
const timestamp='2026-12-09T08:23:20.394Z';

test('Kamino positions keep missing debt and indexing coverage distinct from zero',async()=>{
  const result=await defiData({view:'kamino',address},async url=>url.includes('transaction-history')
    ? Response.json({transactions:[{createdOn:timestamp,transactionSignature:'2'.repeat(88),transactionDisplayName:'Borrow',liquidityToken:'USDC',liquidityTokenAmount:'250'}],paginationToken:'next'})
    : Response.json({timestamp,sections:{lending:{indexed:true,positionsRefreshedOn:timestamp},liquidity:{indexed:false}},
      lending:[{obligation:address,totalDepositValue:'500',totalBorrowValue:null,ltv:null,liquidationLtv:'0.8'}],liquidity:[]}));
  assert.equal(result.status,200);
  assert.equal(result.data.lending[0].debt,null);
  assert.equal(result.data.lending[0].liquidationLtv,'0.8');
  assert.equal(result.data.liquidityCoverage.indexed,false);
  assert.equal(result.data.history[0].action,'Borrow');
  assert.equal(result.data.moreHistory,true);
});

test('pool reserves and candles stay visible if liquidity history is unavailable',async()=>{
  const result=await defiData({view:'pool',pool:address},async url=>{
    if(url.endsWith('liquidity_events'))return new Response(null,{status:403});
    if(url.includes('ohlcv'))return Response.json({data:{attributes:{ohlcv_list:[[1796793600,1,2,1,2,9]]}}});
    return Response.json({data:{attributes:{address,name:'SOL / USDC',reserve_in_usd:'500',volume_usd:{h24:'0'}}}});
  });
  assert.equal(result.status,200);
  assert.equal(result.data.reservesUsd,'500');
  assert.equal(result.data.volume24hUsd,'0');
  assert.equal(result.data.candles.length,1);
  assert.equal(result.data.events,null);
  assert.equal((await defiData({view:'pool',pool:'../../'})).status,400);
});
