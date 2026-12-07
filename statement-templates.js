const statementCurrencies=['USD','NGN','EUR','GBP','CAD','AUD','AED','INR','PHP','MYR','TRY','IDR','PKR','MXN','ARS','BRL','ZAR'];
const statementCurrencyFormats=new Map();
function formatStatementMoney(value,currency){
  if(value==null)return 'Unpriced';
  if(!statementCurrencyFormats.has(currency)){
    statementCurrencyFormats.set(currency,new Intl.NumberFormat('en',{style:'currency',currency,currencyDisplay:currency==='USD'?'symbol':'code'}));
  }
  return statementCurrencyFormats.get(currency).format(value);
}
function fillStatementCurrencies(select,currencies=statementCurrencies){
  const names=new Intl.DisplayNames(['en'],{type:'currency'});
  for(const currency of currencies)select.add(new Option(currency+' · '+names.of(currency),currency));
}

const statementTemplates={
  income:{title:'Income Statement',description:'Reviewed incoming payments you confirmed as income.'},
  freelance:{title:'Freelance Proof',description:'Reviewed payments included in freelance earnings.'},
  sof:{title:'Full Source-of-Funds',description:'What came in, where it came from, and how it was treated.'},
  nomad:{title:'Nomad Proof',description:'Confirmed recurring payments by month for remote-work or residency applications.',total:'Priced recurring payments'},
  gift:{title:'Gift Statement',description:'Reviewed gifts, declared donors, and the evidence for each receipt.',total:'Priced gifts received'}
};
const isEarningsStatement=template=>template==='income'||template==='freelance';

function matchesFocusedStatement(template,row){
  return template==='nomad'?row.purpose==='recurring':template==='gift'&&row.purpose==='gift';
}

function statementMonths(rows){
  const months=new Map();
  for(const row of rows){
    const key=row.at.slice(0,7);
    if(!months.has(key))months.set(key,{month:key,cents:0,receipts:0,unpriced:0});
    const month=months.get(key);
    month.receipts++;
    if(row.cents===null)month.unpriced++;
    else month.cents+=row.cents;
  }
  return [...months.values()].sort((a,b)=>a.month.localeCompare(b.month));
}

function nomadConsistency(rows,from,to){
  const monthIndex=value=>{
    const [year,month]=value.slice(0,7).split('-').map(Number);
    return year*12+month-1;
  };
  const monthLabel=index=>String(Math.floor(index/12)).padStart(4,'0')+'-'+String(index%12+1).padStart(2,'0');
  const first=monthIndex(from),last=monthIndex(to);
  const covered=rows.filter(row=>monthIndex(row.at)>=first&&monthIndex(row.at)<=last);
  const active=statementMonths(covered);
  const fullyPriced=active.filter(month=>!month.unpriced);
  const months=[];
  let next=first;
  const addGap=end=>{
    if(end>=next)months.push({month:monthLabel(next),endMonth:monthLabel(end),receipts:0});
  };
  for(const month of active){
    const index=monthIndex(month.month);
    addGap(index-1);
    months.push(month);
    next=index+1;
  }
  addGap(last);
  const payers=new Map();
  for(const row of covered){
    const key=row.payerGroup??row.sender;
    if(!key)continue;
    if(!payers.has(key))payers.set(key,{label:null,months:new Set()});
    const payer=payers.get(key);
    payer.label??=row.name||row.sender||null;
    payer.months.add(row.at.slice(0,7));
  }
  return {
    months,totalMonths:Number.isFinite(first+last)?Math.max(0,last-first+1):0,activeMonths:active.length,fullyPricedMonths:fullyPriced.length,
    averageCents:fullyPriced.length?Math.round(fullyPriced.reduce((sum,month)=>sum+month.cents,0)/fullyPriced.length):null,
    lowestCents:fullyPriced.length?Math.min(...fullyPriced.map(month=>month.cents)):null,
    payers:[...payers.values()].map((payer,index)=>({label:payer.label||'Payer '+(index+1),months:payer.months.size}))
      .sort((a,b)=>b.months-a.months),
  };
}

if(typeof module!=='undefined'&&module.exports)module.exports={statementCurrencies,statementTemplates,isEarningsStatement,matchesFocusedStatement,statementMonths,nomadConsistency};
