import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createReviewerHandler} from './reviewer-links.mjs';
import {historicalPrice} from './market-data.mjs';
const reviewerLinks=createReviewerHandler(process.env.VERCEL?undefined:process.env.STATABLE_LOCAL_REVIEW_DIR);

const assets = new Map([
  ['/', ['statable-handoff/app/index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['statable-handoff/app/index.html', 'text/html; charset=utf-8']],
  ['/statable.html', ['statable.html', 'text/html; charset=utf-8']],
  ['/wallet.js', ['wallet.js', 'text/javascript; charset=utf-8']],
  ['/account.js', ['account.js', 'text/javascript; charset=utf-8']],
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
      if(url.pathname==='/api/account-config'){
        const supabaseUrl=process.env.SUPABASE_URL;
        const publishableKey=process.env.SUPABASE_PUBLISHABLE_KEY;
        if(!supabaseUrl||!publishableKey?.startsWith('sb_publishable_'))return send(503,{error:'Account sign-in is not configured yet.'});
        return send(200,{url:supabaseUrl,publishableKey});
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
        return send(200, data.result.map(({signature, blockTime, err}) => ({signature, blockTime, err})));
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
