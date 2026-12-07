import templates from './statement-templates.js';

const mintPattern=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
function coinGecko(){
  const pro=process.env.STATABLE_COINGECKO_PRO_KEY;
  const demo=process.env.STATABLE_COINGECKO_KEY;
  return {
    base:pro?'https://pro-api.coingecko.com/api/v3':'https://api.coingecko.com/api/v3',
    headers:pro?{'x-cg-pro-api-key':pro}:demo?{'x-cg-demo-api-key':demo}:{},
  };
}

export async function tokenMetadata(value,request=fetch){
  const mints=[...new Set(String(value||'').split(','))];
  if(mints.length>20||!mints.every(mint=>mintPattern.test(mint)))return {status:400,data:{error:'Provide 1–20 valid Solana mints.'}};
  const {base,headers}=coinGecko();
  const response=await request(base+'/onchain/networks/solana/tokens/multi/'+mints.join(','),{headers,signal:AbortSignal.timeout(8000)});
  if(!response.ok)return {status:502,data:{error:'Token metadata unavailable.'}};
  const payload=await response.json();
  if(!Array.isArray(payload.data))return {status:502,data:{error:'Token metadata unavailable.'}};
  const expected=new Set(mints);
  const tokens=payload.data.flatMap(item=>{
    const token=item?.attributes;
    if(!expected.has(token?.address)||typeof token.name!=='string'||typeof token.symbol!=='string')return [];
    return [{mint:token.address,name:token.name.trim().slice(0,100),symbol:token.symbol.trim().slice(0,20)}];
  });
  return {status:200,data:{tokens,source:'CoinGecko'}};
}

export async function historicalPrice({date,coin,mint,currency='USD'},request=fetch){
  if(!templates.statementCurrencies.includes(currency)||!/^\d{4}-\d{2}-\d{2}$/.test(date||'')||(mint?!mintPattern.test(mint):!['solana','usd-coin'].includes(coin))){
    return {status:400,data:{error:'Unsupported asset or date.'}};
  }
  const {base,headers}=coinGecko();
  const get=path=>request(base+path,{headers,signal:AbortSignal.timeout(8000)});
  let symbol;
  if(mint){
    const lookup=await get('/coins/solana/contract/'+mint);
    if(lookup.status===404)return {status:200,data:{price:null,symbol:null,reason:'Mint not indexed by CoinGecko.'}};
    if(!lookup.ok)return {status:502,data:{error:'CoinGecko token lookup unavailable.'}};
    const asset=await lookup.json();
    if(!/^[a-z0-9][a-z0-9-]*$/.test(asset.id||''))return {status:200,data:{price:null,symbol:null}};
    coin=asset.id;
    symbol=typeof asset.symbol==='string'?asset.symbol.slice(0,20).toUpperCase():null;
  }
  const response=await get('/coins/'+coin+'/history?date='+date.split('-').reverse().join('-')+'&localization=false');
  if(response.status===404)return {status:200,data:{price:null,symbol,reason:'No historical quote.'}};
  if(!response.ok)return {status:502,data:{error:'CoinGecko historical price unavailable.',providerStatus:response.status}};
  const price=(await response.json()).market_data?.current_price?.[currency.toLowerCase()];
  return {status:200,data:{price:Number.isFinite(price)&&price>0?price:null,symbol,currency,priceAt:date+'T00:00:00Z',source:'CoinGecko'}};
}
