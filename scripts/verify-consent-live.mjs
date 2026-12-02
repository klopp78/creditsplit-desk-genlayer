// Read-only reproduction of the v2 milestone demo. Never signs or submits a write.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {setTimeout as pause} from 'node:timers/promises';
import {createClient,abi} from 'genlayer-js';
import {studionet} from 'genlayer-js/chains';
import {TransactionHashVariant} from 'genlayer-js/types';
import {getAddress} from 'viem';
import {CreditAdapter,assertFinal,decodeReturn,canonical,sha,finalHash,currentApprovals} from '../docs/core.js';
const path=new URL('../deployments/consent-v2.json',import.meta.url);
const proof=JSON.parse(await readFile(path,'utf8'));
const adapter=new CreditAdapter(proof.contract,null,{createClient,chain:studionet,toChecksumAddress:getAddress,
  finalVariant:TransactionHashVariant.LATEST_FINAL,decode:bytes=>abi.calldata.decode(bytes)});
await adapter.identity();
assert.equal(adapter.version,'creditsplit.v2');
await pause(2500);
const project=await adapter.project(proof.projectId);
assert.equal(project.state,'finalized');
assert.equal(project.contributions.length,2);
assert.equal(project.challenges.length,1);
assert.equal(project.round_ids.length,2);
const rounds=[];
for(const id of project.round_ids){await pause(2500);rounds.push(await adapter.round(id));}
for(const r of rounds){assert.equal(r.project_id,project.id);assert.deepEqual(r.bundle.config,project.config);}
assert.equal(rounds[0].bundle.challenges.length,0);
assert.deepEqual(rounds[1].bundle.challenges,project.challenges);
assert.equal(project.challenges[0].against_round,rounds[0].id);
const old=project.approval_events.filter(e=>e.round_id===rounds[0].id);
assert(old.some(e=>e.approved));
const active=currentApprovals(project);
assert(active.every(e=>e.approved===true));
assert(active.every(e=>e.at>=rounds[1].assessed_at&&e.at<project.approval_deadline));
assert.deepEqual(project.final_approval_ids,active.map(e=>e.id));
assert(!project.final_approval_ids.some(id=>old.some(e=>e.id===id)));
assert(project.approval_events.some(e=>e.approved===false));
assert.equal(project.final_hash,await finalHash(project,rounds[1]));
const verified=[];
for(const step of proof.transactions){
  await pause(2500);
  const tx=await adapter.reader.waitForTransactionReceipt({hash:step.hash,waitUntil:'finalized',fullTransaction:true,retries:3,interval:3000});
  assertFinal(tx,step.hash,proof.contract,step.sender);
  const result=decodeReturn(tx,bytes=>abi.calldata.decode(bytes));
  if(step.method==='create_project')assert.equal(result,project.id);
  else if(step.method==='submit_contribution')assert(project.contributions.some(c=>c.id===result&&c.author===step.sender.toLowerCase()));
  else if(step.method==='assess_project')assert(project.round_ids.includes(result));
  else if(step.method==='challenge_allocation')assert(project.challenges.some(c=>c.id===result&&c.author===step.sender.toLowerCase()));
  else if(step.method==='set_approval')assert(project.approval_events.some(e=>e.id===result&&e.author===step.sender.toLowerCase()));
  else if(step.method==='finalize_project'){
    assert.equal(result,project.final_hash);
  }else throw Error('Unexpected demo step');
  verified.push({...step,result,status:'FINALIZED',outcome:'accepted'});
  console.log(`${step.method}: exact finalized identity/return verified`);
}
assert(verified.length>=11);
await writeFile(new URL('../deployments/consent-v2-live.json',import.meta.url),JSON.stringify({
  network:'studionet',chainId:61999,contract:proof.contract,syntheticDemo:true,checkedAt:new Date().toISOString(),
  transactions:verified,project,rounds},null,2)+'\n');
console.log(JSON.stringify({project:project.id,state:project.state,rounds:rounds.length,
  consentEvents:project.approval_events.length,finalApprovalIds:project.final_approval_ids,finalHash:project.final_hash}));
