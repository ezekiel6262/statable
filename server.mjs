import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createReviewerHandler} from './reviewer-links.mjs';
import {historicalPrice,tokenMetadata} from './market-data.mjs';
import {defiData} from './defi.mjs';
import {renderUi} from './render-ui.mjs';
const reviewerLinks=createReviewerHandler(process.env.VERCEL?undefined:process.env.STATABLE_LOCAL_REVIEW_DIR);

const assets = new Map([
  ['/statable.html', ['statable.html', 'text/html; charset=utf-8']],
  ['/wallet.js', ['wallet.js', 'text/javascript; charset=utf-8']],
  ['/account.js', ['account.js', 'text/javascript; charset=utf-8']],
  ['/source-rules.js', ['source-rules.js', 'text/javascript; charset=utf-8']],
  ['/statement-templates.js', ['statement-templates.js', 'text/javascript; charset=utf-8']],
  ['/demovideo', ['demovideo/index.html', 'text/html; charset=utf-8']],
  ['/demovideo/', ['demovideo/index.html', 'text/html; charset=utf-8']],
  ['/demovideo/index.html', ['demovideo/index.html', 'text/html; charset=utf-8']],
  ['/demovideo/statable-demo.mp4', ['demovideo/statable-demo.mp4', 'video/mp4']],
  ['/demovideo/captions.vtt', ['demovideo/captions.vtt', 'text/vtt; charset=utf-8']],
  ['/demovideo/poster.jpg', ['demovideo/poster.jpg', 'image/jpeg']],
  ['/quick-preview/preview.js', ['quick-preview/preview.js', 'text/javascript; charset=utf-8']],
]);

export function start(port = 3000) {
  return createServer(handleRequest).listen(port, '127.0.0.1');
}

export async function handleRequest(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const send = (status, data, type = 'application/json') => {
      res.writeHead(status, {'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'});
      res.end(type === 'application/json' ? JSON.stringify(data) : data);
    };
    try {
      if(url.pathname==='/api/reviewer-links')return await reviewerLinks(req,res,url,send);
      if (req.method !== 'GET') return send(405, {error: 'Method not allowed'});
      if(url.pathname==='/api/defi'){
        const result=await defiData(Object.fromEntries(url.searchParams));
        return send(result.status,result.data);
      }
      if(['/','/index.html','/demo','/demo/','/demo/index.html','/onboarding','/onboarding/','/onboarding/index.html','/quick-preview','/quick-preview/','/quick-preview/index.html'].includes(url.pathname)){
        return send(200,await renderUi(url.pathname.startsWith('/demo')),'text/html; charset=utf-8');
      }
      if(url.pathname==='/api/account-config'){
        const supabaseUrl=process.env.SUPABASE_URL;
        const publishableKey=process.env.SUPABASE_PUBLISHABLE_KEY;
        if(!supabaseUrl||!publishableKey?.startsWith('sb_publishable_'))return send(503,{error:'Account sign-in is not configured yet.'});
        return send(200,{url:supabaseUrl,publishableKey});
      }
      if(url.pathname==='/api/token-metadata'){
        const result=await tokenMetadata(url.searchParams.get('mints'));
        return send(result.status,result.data);
      }
      if(url.pathname==='/api/balances'){
        const address=url.searchParams.get('address')||'';
        if(!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address))return send(400,{error:'Invalid wallet address.'});
        const rpc=async(method,params)=>{
          const result=await fetch(process.env.STATABLE_SOLANA_RPC||'https://api.mainnet-beta.solana.com',{
            method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(9000),
            body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});
          const data=await result.json();
          if(!result.ok||data.error||data.result?.value===undefined)throw Error('Balance lookup failed.');
          return data.result.value;
        };
        const programs=['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA','TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'];
        const [native,...spl]=await Promise.allSettled([rpc('getBalance',[address,{commitment:'finalized'}]),...programs.map(programId=>
          rpc('getTokenAccountsByOwner',[address,{programId},{encoding:'jsonParsed',commitment:'finalized'}]))]);
        if(native.status!=='fulfilled'&&spl.every(result=>result.status==='rejected'))return send(502,{error:'Solana could not load balances. Retry shortly.'});
        const holdings=new Map();
        for(const result of spl){
          if(result.status!=='fulfilled'||!Array.isArray(result.value))continue;
          for(const account of result.value){
            const info=account.account?.data?.parsed?.info;
            const raw=info?.tokenAmount?.amount,decimals=info?.tokenAmount?.decimals;
            if(info?.owner!==address||typeof info.mint!=='string'||!/^\d{1,20}$/.test(raw||'')||!Number.isInteger(decimals)||decimals<0||decimals>255)continue;
            const current=holdings.get(info.mint);
            if(current&&current.decimals!==decimals)continue;
            holdings.set(info.mint,{mint:info.mint,units:((current?BigInt(current.units):0n)+BigInt(raw)).toString(),decimals});
          }
        }
        return send(200,{lamports:native.status==='fulfilled'&&Number.isSafeInteger(native.value)?String(native.value):null,
          tokens:[...holdings.values()].filter(item=>item.units!=='0'),partial:[native,...spl].some(result=>result.status==='rejected')});
      }
      const asset = assets.get(url.pathname);
      if (asset) return send(200, await readFile(new URL(asset[0], import.meta.url)), asset[1]);
      let upstream, options = {};
      if (url.pathname === '/api/transaction') {
        const signature = url.searchParams.get('signature') || '';
        if (!/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(signature)) return send(400, {error: 'Enter a Solana transaction signature.'});
        upstream = process.env.STATABLE_SOLANA_RPC || 'https://api.mainnet-beta.solana.com';
        options = {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({
          jsonrpc: '2.0', id: 1, method: 'getTransaction',
          params: [signature, {encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'finalized'}],
        })};
      } else if (url.pathname === '/api/history') {
        const address = url.searchParams.get('address') || '';
        const before = url.searchParams.get('before') || '';
        if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address) ||
            (before && !/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(before))) return send(400, {error: 'Invalid wallet address or history cursor.'});
        upstream = process.env.STATABLE_SOLANA_RPC || 'https://api.mainnet-beta.solana.com';
        options = {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({
          jsonrpc: '2.0', id: 1, method: 'getSignaturesForAddress',
          params: [address, {limit: 12, commitment: 'finalized', ...(before ? {before} : {})}],
        })};
      } else if (url.pathname === '/api/token-accounts') {
        const address=url.searchParams.get('address')||'';
        const program=url.searchParams.get('program')==='2022'?'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb':'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
        if(!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address))return send(400,{error:'Invalid wallet address.'});
        upstream=process.env.STATABLE_SOLANA_RPC||'https://api.mainnet-beta.solana.com';
        options={method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getTokenAccountsByOwner',params:[address,{programId:program},{encoding:'base64',dataSlice:{offset:0,length:0},commitment:'finalized'}]})};
      } else if (url.pathname === '/api/price') {
        const result=await historicalPrice(Object.fromEntries(url.searchParams));
        return send(result.status,result.data);
      } else return send(404, {error: 'Page not found'});
      const response = await fetch(upstream, {...options, signal: AbortSignal.timeout(12000)});
      if (!response.ok) return send(502, {error: 'Provider returned HTTP ' + response.status});
      const data = await response.json();
      if (data.error) return send(502, {error: 'Provider could not complete the request.'});
      if (url.pathname === '/api/transaction') return send(200, data.result);
      if (url.pathname === '/api/token-accounts') return Array.isArray(data.result?.value)?send(200,data.result.value.map(a=>a.pubkey)):send(502,{error:'Invalid token account response.'});
      if (url.pathname === '/api/history') {
        if (!Array.isArray(data.result)) return send(502, {error: 'Invalid history response.'});
        return send(200, data.result.map(({signature, blockTime, err, slot}) => ({signature, blockTime, err, slot})));
      }
      return send(200, {price: data.market_data?.current_price?.usd ?? null});
    } catch {
      send(502, {error: 'The requested resource is temporarily unavailable.'});
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  start(Number(process.env.PORT || 3000)).on('listening', function () {
    console.log('Statable is running at http://localhost:' + this.address().port);
  });
}
