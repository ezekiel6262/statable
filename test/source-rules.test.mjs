import test from 'node:test';
import assert from 'node:assert/strict';
import rules from '../source-rules.js';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

test('exact wallet and mint matches are distinct and paused rules are ignored',()=>{
  const {savedSourceMatches,sourceCategories}=rules;
  const input=[
    {match_kind:'mint',address:'MintA',name:'Token A',enabled:true},
    {match_kind:'wallet',address:'WalletA',name:'Acme',enabled:true},
    {match_kind:'wallet',address:'WalletA',name:'Paused',enabled:false},
    {match_kind:'wallet',address:'walleta',name:'Case differs',enabled:true}
  ];
  const receipt={from:'WalletA',facts:{mint:'MintA'},purpose:'unknown',count:false};
  assert.deepEqual(savedSourceMatches(input,receipt).map(rule=>rule.name),['Acme','Token A']);
  assert.deepEqual(savedSourceMatches(input,{from:'Another',facts:{mint:'MintA'}}).map(rule=>rule.match_kind),['mint']);
  assert.equal(receipt.purpose,'unknown');
  assert.equal(receipt.count,false);
  assert.equal(sourceCategories.salary.purpose,null);
});

test('cross-device merge keeps each signature and the newer review while retaining revocation',()=>{
  const {mergeWalletWorkspaces}=rules;
  const old={sig:'one',sender:'Old name',editedAt:'2026-12-04T00:00:00Z'};
  const fresh={sig:'one',sender:'New name',editedAt:'2026-12-05T00:00:00Z'};
  const remote={receipts:[old,{sig:'two'}],links:[{id:'link',rev:true}],payers:{a:{name:'A'}}};
  const local={receipts:[fresh,{sig:'three'}],links:[{id:'link',rev:false}],payers:{b:{name:'B'}}};
  const result=mergeWalletWorkspaces(local,remote);
  assert.deepEqual(result.receipts.map(row=>row.sig),['one','two','three']);
  assert.equal(result.receipts[0].sender,'New name');
  assert.equal(result.links[0].rev,true);
  assert.deepEqual(Object.keys(result.payers),['a','b']);
});

test('an account workspace detects a stale version without replacing current data',async()=>{
  const accountRequests=[];
  const context=vm.createContext({
    URL,URLSearchParams,AbortSignal,location:{origin:'https://statable.example'},
    sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},
    fetch:async(url,options)=>{
      if(url==='/api/account-config')return Response.json({url:'https://statable.example',publishableKey:'test'});
      if(url.pathname==='/auth/v1/token')return Response.json({access_token:'token'});
      if(url.pathname==='/auth/v1/user')return Response.json({id:'owner'});
      accountRequests.push({url,options});
      return Response.json([]);
    }
  });
  const account=vm.runInContext(readFileSync(new URL('../account.js',import.meta.url),'utf8')+';statableAccount',context);
  await account.authenticate('owner@example.com','test password',false);
  assert.equal(await account.saveVersion('wallet',{receipts:[]},4),null);
  const request=accountRequests[0];
  assert.equal(request.url.searchParams.get('revision'),'eq.4');
  assert.equal(JSON.parse(request.options.body).revision,5);
  assert.equal(request.options.method,'PATCH');
});
