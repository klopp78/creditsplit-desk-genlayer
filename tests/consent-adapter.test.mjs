import test from 'node:test';
import assert from 'node:assert/strict';
import { abi } from 'genlayer-js';
import { getAddress } from 'viem';
import { CreditAdapter, canonical, sha, verifyProject, currentApprovals, finalHash } from '../docs/core.js';

const A='0x'+'1'.repeat(40), B='0x'+'2'.repeat(40), C='0x'+'3'.repeat(40), L='0x'+'4'.repeat(40);
const HASH='0x'+'a'.repeat(64), RID='csr_'+'b'.repeat(64);
async function fixture() {
  const config={schema:'creditsplit.v2',chain_id:61999,contract:C,approval_rule:'all_named_contributors',
    approval_seconds:86400,roster:[A,B],owner:A};
  const config_hash=await sha(canonical(config));
  return {id:'csp_'+config_hash,config,config_hash,state:'proposed',round_id:RID,round_ids:[RID],
    approval_events:[],final_approval_ids:[],approval_deadline:1796230000};
}
async function event(p, author, approved=true, rid=RID) {
  const body={domain:'creditsplit.v2/contributor-consent',chain_id:61999,contract:C,project_id:p.id,
    config_hash:p.config_hash,round_id:rid,author,approved,at:1796144000,sequence:p.approval_events.length};
  const e={...body,id:'csa_'+await sha(canonical(body))}; p.approval_events.push(e); return e;
}
async function fake(p, returnValue) {
  const t={hash:HASH,from_address:A,to_address:C,last_leader:L,statusName:'FINALIZED',
    lifecycle:{state:'finalized',outcome:'accepted'},txExecutionResultName:'FINISHED_WITH_RETURN',
    consensus_data:{leader_receipt:[{mode:'leader',node_config:{address:L},execution_result:'SUCCESS',
      result:{status:'return',payload:{raw:[...abi.calldata.encode(returnValue)]}}}]}};
  const client={readContract:async call=>call.functionName==='get_version'?'creditsplit.v2':JSON.stringify(p),
    waitForTransactionReceipt:async()=>t};
  const adapter=new CreditAdapter(C,null,{createClient:()=>client,chain:{id:61999},toChecksumAddress:getAddress,
    finalVariant:'latest-final',decode:x=>abi.calldata.decode(x)});
  return adapter;
}

test('v2 verifies consent hashes and derives latest current-round votes', async()=>{
  const p=await fixture(), first=await event(p,A); await event(p,B); await event(p,A,false);
  assert.equal((await verifyProject(p)).id,p.id);
  assert.deepEqual(currentApprovals(p).map(x=>x.approved),[false,true]);
  assert.notEqual(currentApprovals(p)[0].id,first.id);
});

test('old approvals do not count for a new round', async()=>{
  const p=await fixture(); await event(p,A); await event(p,B);
  p.round_id='csr_'+'c'.repeat(64); p.round_ids.push(p.round_id);
  assert(currentApprovals(p).every(x=>x.approved===undefined));
  await assert.rejects(finalHash(p,{assessment:{allocation:[]}}),/lacks current/);
});

for(const field of ['project_id','round_id','author','chain_id','contract','config_hash','domain','approved','sequence'])
test(`consent ${field} cannot be changed even with a recomputed event hash`,async()=>{
  const p=await fixture(), e=await event(p,A);
  e[field]=field==='approved'?'true':field==='sequence'?9:field==='chain_id'?4221:'forged';
  const {id,...body}=e; e.id='csa_'+await sha(canonical(body));
  await assert.rejects(verifyProject(p),/Consent event/);
});

test('final hash binds selected latest consent IDs, round, domain and allocation',async()=>{
  const p=await fixture(); const a=await event(p,A), b=await event(p,B);
  p.final_approval_ids=[a.id,b.id];
  const r={assessment:{allocation:[{address:A,basis_points:5000},{address:B,basis_points:5000}]}};
  const hash=await finalHash(p,r);
  assert.equal(hash.length,64);
  const changed=structuredClone(r); changed.assessment.allocation[0].basis_points++;
  assert.notEqual(await finalHash(p,changed),hash);
  p.final_approval_ids.reverse();
  await assert.rejects(finalHash(p,r),/lacks current/);
});

test('approval transaction readback checks authenticated author, round and exact boolean',async()=>{
  const p=await fixture(), e=await event(p,A), adapter=await fake(p,e.id);
  const pending={hash:HASH,contract:C,account:A,functionName:'set_approval',args:[p.id,RID,true]};
  assert.equal((await adapter.finish(pending)).result,e.id);
  await assert.rejects(adapter.finish({...pending,args:[p.id,RID,false]}),/Consent readback/);
  await assert.rejects(adapter.finish({...pending,args:[p.id,'csr_wrong',true]}),/Consent readback/);
});

test('v2 source-matched instance cannot load a project from another contract',async()=>{
  const p=await fixture(); p.config.contract=B; p.config_hash=await sha(canonical(p.config));p.id='csp_'+p.config_hash;
  const adapter=await fake(p,p.id);
  await assert.rejects(adapter.project(p.id),/another contract/);
});
