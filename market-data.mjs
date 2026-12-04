const mintPattern=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export async function historicalPrice({date,coin,mint},request=fetch){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date||'')||(mint?!mintPattern.test(mint):!['solana','usd-coin'].includes(coin))){
    return {status:400,data:{error:'Unsupported asset or date.'}};
  }
  const pro=process.env.STATABLE_COINGECKO_PRO_KEY;
  const demo=process.env.STATABLE_COINGECKO_KEY;
  const base=pro?'https://pro-api.coingecko.com/api/v3':'https://api.coingecko.com/api/v3';
  const headers=pro?{'x-cg-pro-api-key':pro}:demo?{'x-cg-demo-api-key':demo}:{};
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
  const price=(await response.json()).market_data?.current_price?.usd;
  return {status:200,data:{price:Number.isFinite(price)&&price>0?price:null,symbol,priceAt:date+'T00:00:00Z',source:'CoinGecko'}};
}
