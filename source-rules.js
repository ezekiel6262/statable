const sourceCategories={
 business:{label:'Business / client',purpose:'client'},
 salary:{label:'Salary',purpose:null},
 staking:{label:'Staking rewards',purpose:'reward'},
 airdrop:{label:'Airdrop / distribution',purpose:'reward'},
 grant:{label:'Grant',purpose:'grant'},
 gift:{label:'Gift',purpose:'gift'},
 personal:{label:'Personal source',purpose:null},
 other:{label:'Other',purpose:null}
};
function savedSourceMatches(rules,receipt){
 return rules.filter(rule=>rule.enabled&&(rule.match_kind==='wallet'?
  rule.address===receipt.from:rule.match_kind==='mint'&&rule.address===receipt.facts?.mint))
  .sort((a,b)=>Number(b.match_kind==='wallet')-Number(a.match_kind==='wallet'));
}
function mergeWalletWorkspaces(local,remote){
 if(!remote)return local;
 const receipts=new Map((remote.receipts||[]).map(row=>[row.sig,row]));
 for(const row of local.receipts||[]){
  const old=receipts.get(row.sig);
  if(!old){receipts.set(row.sig,row);continue}
  const localTime=Date.parse(row.editedAt)||0,remoteTime=Date.parse(old.editedAt)||0;
  const preferred=localTime>remoteTime||localTime===remoteTime&&old.open&&!row.open?row:old;
  const traceTime=Date.parse(row.upstream?.checkedAt)||0;
  const oldTrace=Date.parse(old.upstream?.checkedAt)||0;
  receipts.set(row.sig,{...preferred,...(traceTime>oldTrace?{upstream:row.upstream}:old.upstream?{upstream:old.upstream}:{})});
 }
 const links=new Map((remote.links||[]).map(link=>[link.id,link]));
 for(const link of local.links||[]){
  const prior=links.get(link.id);
  links.set(link.id,{...prior,...link,rev:!!(prior?.rev||link.rev)});
 }
 return {...local,receipts:[...receipts.values()],payers:{...remote.payers,...local.payers},links:[...links.values()]};
}
if(typeof module!=='undefined'&&module.exports)module.exports={sourceCategories,savedSourceMatches,mergeWalletWorkspaces};
