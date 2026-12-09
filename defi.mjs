import {poolMarketData} from './market-data.mjs';

const addressPattern=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const signaturePattern=/^[1-9A-HJ-NP-Za-km-z]{80,90}$/;
const decimal=value=>typeof value==='string'&&/^-?\d+(?:\.\d+)?$/.test(value)?value:null;
const key=value=>addressPattern.test(value||'')?value:null;
const label=value=>typeof value==='string'?value.slice(0,100):'';
const date=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?value:null;
const list=value=>Array.isArray(value)?value:[];
const token=row=>({symbol:label(row?.symbol),amount:decimal(row?.amount),value:decimal(row?.value)});
const section=row=>({indexed:row?.indexed===true,positionsAt:date(row?.positionsRefreshedOn),
  pricesAt:date(row?.pricesRefreshedOn),partial:list(row?.errors).length>0});

async function kamino(path,request){
  const res=await request('https://api.kamino.finance'+path,{signal:AbortSignal.timeout(7500)});
  if(!res.ok)throw Error('Kamino data is temporarily unavailable (HTTP '+res.status+').');
  return res.json();
}

export async function defiData(params,request=fetch){
  const {address,pool,view}=params;
  if(view==='pool'){
    if(!key(pool))return {status:400,data:{error:'Enter a valid Solana pool address.'}};
    return poolMarketData(pool,request);
  }
  if(view!=='kamino'||!key(address))return {status:400,data:{error:'Enter a valid Solana wallet address.'}};
  try{
    const [portfolio,history]=await Promise.allSettled([
      kamino('/portfolio/'+address,request),
      kamino('/v3/kamino-market/users/'+address+'/transaction-history?limit=25',request)
    ]);
    if(portfolio.status==='rejected')return {status:502,data:{error:portfolio.reason.message}};
    const data=portfolio.value;
    if(!data?.sections||!Array.isArray(data.lending)||!Array.isArray(data.liquidity)){
      return {status:502,data:{error:'Unexpected Kamino portfolio response.'}};
    }
    const historyAvailable=history.status==='fulfilled'&&Array.isArray(history.value?.transactions);
    return {status:200,data:{
      source:'Kamino',asOf:date(data.timestamp),
      lendingCoverage:section(data.sections.lending),liquidityCoverage:section(data.sections.liquidity),
      lending:data.lending.filter(row=>key(row?.obligation)).map(row=>({
        obligation:row.obligation,market:key(row.market),deposit:decimal(row.totalDepositValue),debt:decimal(row.totalBorrowValue),
        ltv:decimal(row.ltv),liquidationLtv:decimal(row.liquidationLtv),
        deposits:list(row.deposits).map(token),borrows:list(row.borrows).map(token)
      })),
      liquidity:data.liquidity.filter(row=>key(row?.strategy)).map(row=>({
        strategy:row.strategy,shares:decimal(row.shares),value:decimal(row.netValue),tokens:[token(row.tokenA),token(row.tokenB)]
      })),
      historyAvailable,moreHistory:historyAvailable&&Boolean(history.value.paginationToken),
      history:historyAvailable?history.value.transactions.filter(row=>signaturePattern.test(row?.transactionSignature||'')).map(row=>({
        at:date(row.createdOn),signature:row.transactionSignature,
        action:label(row.transactionDisplayName||row.transactionName),symbol:label(row.liquidityToken),
        amount:decimal(row.liquidityTokenAmount),value:decimal(row.liquidityUsdValue)
      })):[],
    }};
  }catch{return {status:502,data:{error:'Kamino data is temporarily unavailable.'}}}
}
