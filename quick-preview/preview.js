const form = document.querySelector('#preview-form');
const statusLine = document.querySelector('#status');
const result = document.querySelector('#result');
if(form)fillStatementCurrencies(form.elements.currency);

async function batched(items, action) {
  const results = [];
  for (let i = 0; i < items.length; i += 4) {
    results.push(...await Promise.allSettled(items.slice(i, i + 4).map(action)));
  }
  return results;
}

async function scanPreview(address, cutoff, currency) {
  const discovery = await Promise.allSettled(['spl','2022'].map(program=>api('token-accounts',{address,program})));
  const tokenAccounts = [...new Set(discovery.flatMap(found=>found.status==='fulfilled'?found.value:[]))].filter(item=>addressPattern.test(item)&&item!==address);
  const history = await batched([address,...tokenAccounts.slice(0,8)], source=>api('history',{address:source}));
  if (history.every(found=>found.status==='rejected')) throw Error('Solana history is temporarily unavailable. Try again.');
  const entries = new Map();
  for (const found of history) {
    if (found.status!=='fulfilled') continue;
    for (const row of found.value) {
      if (!row.err && signaturePattern.test(row.signature) && (!row.blockTime || row.blockTime>=cutoff)) entries.set(row.signature,row);
    }
  }
  const candidates = [...entries.values()].sort((a,b)=>(b.blockTime||0)-(a.blockTime||0)).slice(0,24);
  const lookups = await batched(candidates,async ({signature})=>{
    const transaction = await api('transaction',{signature});
    if (!transaction) throw Error('Transaction unavailable.');
    let facts;
    try { facts = parseAnyReceipt(transaction,address); } catch { return null; }
    return Date.parse(facts.at)/1000>=cutoff ? {signature,facts} : null;
  });
  if(lookups.length && lookups.every(row=>row.status==="rejected")) throw Error("No transactions could be retrieved. Please retry the preview.");
  const receipts = lookups.filter(row=>row.status==='fulfilled'&&row.value).map(row=>row.value);
  const quotes = new Map();
  await batched(receipts,async receipt=>{
    const {facts} = receipt;
    const date = facts.at.slice(0,10);
    const key = (facts.mint||'SOL')+':'+date;
    if (!quotes.has(key)) quotes.set(key,api('price',{date,currency,...(facts.mint?{mint:facts.mint}:{coin:'solana'})}).catch(()=>null));
    const quote = await quotes.get(key);
    receipt.amount = facts.mint?facts.decimalAmount:String(facts.lamports/1e9);
    receipt.asset = facts.mint?(quote?.symbol||'Mint '+facts.mint.slice(0,6)+'…'+facts.mint.slice(-4)):'SOL';
    const value = Number(receipt.amount)*quote?.price;
    receipt.value = Number.isFinite(value)&&quote.price>0?value:null;
  });
  return {receipts, checked:candidates.length, failures:[...discovery,...history,...lookups].filter(row=>row.status==='rejected').length};
}

form?.addEventListener('submit',async event=>{
  event.preventDefault();
  const address = form.elements.address.value.trim();
  const button = event.submitter;
  const currency = form.elements.currency.value;
  const cutoff = Math.floor(Date.now()/86400000)*86400-(Number(form.elements.days.value)-1)*86400;
  result.hidden = true;
  try { decode58(address); } catch { statusLine.textContent = 'Enter a valid public Solana address.'; return; }
  if (button?.value === 'explore' || !button) {
    try { enterGuestWallet({address,readOnly:true},Number(form.elements.days.value),currency); }
    catch (error) { statusLine.textContent = error.message; }
    return;
  }
  button.disabled = true;
  statusLine.textContent = 'Checking recent Solana activity and available historical prices…';
  try {
    const {receipts,checked,failures} = await scanPreview(address,cutoff,currency);
    const body = document.querySelector('#preview-rows');
    body.replaceChildren();
    for (const {facts,signature,amount,asset,value} of receipts) {
      const row = body.insertRow();
      for (const item of [facts.at.slice(0,10),facts.source,amount+' '+asset,value===null?'Unpriced':formatStatementMoney(value,currency)]) {
        row.insertCell().textContent = item;
      }
      const link = document.createElement('a');
      link.href = 'https://explorer.solana.com/tx/'+signature;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'View transaction';
      row.insertCell().append(link);
    }
    document.querySelector('#preview-currency-heading').textContent = 'Value ('+currency+')';
    document.querySelector('#receipt-table').hidden = !receipts.length;
    document.querySelector('#summary').textContent = receipts.length
      ? receipts.length+' incoming '+(receipts.length===1?'receipt':'receipts')+' found'
      : 'No supported incoming receipts found in this preview';
    document.querySelector('#coverage').textContent = 'Checked '+checked+' recent transactions. This scan covers up to 24 transactions across the wallet and up to eight token accounts.'+
      (failures?' Some lookups failed. Receipts may be missing.':'');
    document.querySelector('#continue').onclick = ()=>{
      enterGuestWallet({address,readOnly:true},Number(form.elements.days.value),currency);
    };
    statusLine.textContent = 'Preview ready.';
    result.hidden = false;
  } catch (error) {
    statusLine.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

const guestPhantom = document.querySelector('#guestPhantom');
if (guestPhantom) guestPhantom.onclick = async () => {
  guestPhantom.disabled = true;
  statusLine.textContent = 'Approve the wallet control message in Phantom.';
  try {
    const signed = await linkWallet();
    enterGuestWallet(signed,Number(form.elements.days.value),form.elements.currency.value);
  } catch (error) {
    statusLine.textContent = error.message;
  } finally {
    guestPhantom.disabled = false;
  }
};
