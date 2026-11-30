// Read-only verification of the published synthetic demonstration; never signs a write.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createClient, abi } from 'genlayer-js';
import { studionet } from 'genlayer-js/chains';
import { TransactionHashVariant } from 'genlayer-js/types';
import { getAddress } from 'viem';
import { CreditAdapter, assertFinal, decodeReturn, canonical, sha } from '../docs/core.js';

const proof = JSON.parse(await readFile(new URL('../deployments/live-workflow.json', import.meta.url), 'utf8'));
const deployment = JSON.parse(await readFile(new URL('../docs/deployment.json', import.meta.url), 'utf8'));
assert.equal(proof.contract, deployment.contract);
assert.equal(proof.network, 'studionet');
const adapter = new CreditAdapter(proof.contract, null, {
  createClient, chain: studionet, toChecksumAddress: getAddress,
  finalVariant: TransactionHashVariant.LATEST_FINAL, decode: bytes => abi.calldata.decode(bytes),
});
await adapter.identity();
for (const step of proof.acceptedTransactions) {
  const tx = await adapter.reader.waitForTransactionReceipt({
    hash: step.hash, waitUntil: 'finalized', fullTransaction: true, retries: 3, interval: 2000,
  });
  assertFinal(tx, step.hash, proof.contract, step.sender);
  assert.equal(decodeReturn(tx, bytes => abi.calldata.decode(bytes)), step.returnValue, step.method);
  console.log(`${step.method}: finalized accepted, sender/destination and returned ID verified`);
}
const project = await adapter.project(proof.projectId);
assert.equal(project.state, 'finalized');
assert.equal(project.contributions.length, 2);
assert.equal(project.challenges.length, 1);
assert.deepEqual(project.round_ids, proof.roundIds);
assert.equal(project.challenges[0].against_round, proof.roundIds[0]);
assert.equal(project.round_id, proof.roundIds.at(-1));
const first = await adapter.round(proof.roundIds[0]);
const last = await adapter.round(proof.roundIds[1]);
for (const round of [first, last]) {
  assert.equal(round.project_id, project.id);
  assert.equal(canonical(round.bundle.config), canonical(project.config));
  assert.equal(canonical(round.bundle.contributions), canonical(project.contributions));
}
assert.equal(first.bundle.challenges.length, 0);
assert.equal(canonical(last.bundle.challenges), canonical(project.challenges));
assert.equal(Object.keys(last.assessment.snapshots).length, 3);
assert.equal(project.final_hash, await sha(canonical({
  project_id: project.id, round_id: project.round_id, allocation: last.assessment.allocation,
})));
assert.equal(project.final_hash, proof.finalHash);
assert(last.assessed_at < project.challenge_deadline);
const page = JSON.parse(await adapter.read('list_projects', [0, 50]));
assert(page.includes(project.id));
console.log(JSON.stringify({ project: project.id, state: project.state,
  historicalRounds: project.round_ids.length, evidenceSnapshots: 3,
  finalHash: project.final_hash, allocation: last.assessment.allocation }, null, 2));
