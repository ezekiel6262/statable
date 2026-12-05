const statementTemplates={
  freelance:{title:'Freelance Proof',description:'Reviewed payments included in freelance earnings.'},
  sof:{title:'Full Source-of-Funds',description:'What came in, where it came from, and how it was treated.'},
  nomad:{title:'Nomad Proof',description:'Confirmed recurring payments by month for remote-work or residency applications.',total:'Priced recurring payments'},
  gift:{title:'Gift Statement',description:'Reviewed gifts, declared donors, and the evidence for each receipt.',total:'Priced gifts received'}
};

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

if(typeof module!=='undefined'&&module.exports)module.exports={statementTemplates,matchesFocusedStatement,statementMonths};
