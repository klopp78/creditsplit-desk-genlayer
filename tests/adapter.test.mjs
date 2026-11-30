import test from 'node:test';
import assert from 'node:assert/strict';
import { abi } from 'genlayer-js';
import { getAddress } from 'viem';
import { CreditAdapter, assertFinal, decodeReturn, canonical, sha, verifyRound, verifyProject } from '../docs/core.js';

const A = '0x' + '1'.repeat(40), B = '0x' + '2'.repeat(40), C = '0x' + '3'.repeat(40);
const HASH = '0x' + 'a'.repeat(64);
const LEADER = '0x' + '4'.repeat(40);
function tx(value, changes = {}) {
  return { hash: HASH, from_address: A, to_address: C, statusName: 'FINALIZED',
    last_leader: LEADER,
    lifecycle: { state: 'finalized', outcome: 'accepted' }, txExecutionResultName: 'FINISHED_WITH_RETURN',
    consensus_data: { leader_receipt: [{ mode: 'leader', node_config: { address: LEADER }, execution_result: 'SUCCESS', result: { status: 'return', payload: { raw: [...abi.calldata.encode(value)] } } }] }, ...changes };
}
async function fixture(sequence = 0) {
  const config = { schema: 'creditsplit.v1', title: 'Test project', objective: 'A concrete objective', roster: [A, B],
    rubric: ['Correctness', 'Relevance', 'Distinctness'], weights: [2, 2, 1], owner: A,
    submission_deadline: 1795996920, challenge_seconds: 120, sequence, created_at: 1795996800 };
  const config_hash = await sha(canonical(config));
  return { id: 'csp_' + config_hash, config, config_hash, state: 'collecting', contributions: [], challenges: [], round_ids: [], round_id: '', final_hash: '' };
}
function fake(p, final = tx(p.id)) {
  const calls = [];
  const client = {
    connect: async (...args) => calls.push(['connect', ...args]),
    estimateTransactionFeesForWrite: async call => { calls.push(['estimate', call]); return { distribution: {}, feeValue: 123n }; },
    writeContract: async call => { calls.push(['write', call]); return HASH; },
    waitForTransactionReceipt: async call => { calls.push(['wait', call]); return final; },
    readContract: async call => { calls.push(['read', call]); if (call.functionName === 'get_version') return 'creditsplit.v1'; return JSON.stringify(p); },
  };
  const provider = { request: async ({ method }) => method === 'eth_chainId' ? '0xf22f' : [A] };
  const adapter = new CreditAdapter(C, provider, { createClient: () => client, chain: { id: 61999 }, toChecksumAddress: getAddress, finalVariant: 'latest-final', decode: b => abi.calldata.decode(b) });
  return { adapter, calls, client, provider };
}
function createArgs(p) {
  const c = p.config;
  return [c.title, c.objective, JSON.stringify(c.roster), JSON.stringify(c.rubric), c.submission_deadline, c.challenge_seconds];
}

test('official calldata codec extracts exact return, not global latest', async () => {
  const first = await fixture(), other = await fixture(1), { adapter, calls } = fake(first);
  await adapter.connect();
  let submitted;
  const result = await adapter.write('create_project', createArgs(first), p => submitted = p);
  assert.equal(result.project.id, first.id);
  assert.notEqual(result.project.id, other.id);
  assert.equal(submitted.hash, HASH);
  assert(calls.some(([type, call]) => type === 'read' && call.functionName === 'get_project' && call.args[0] === first.id));
  assert(!calls.some(([, call]) => call?.functionName?.includes('latest')));
  assert.equal(calls.find(([type]) => type === 'write')[1].fees.feeValue, 123n);
});
for (const [name, changes] of [
  ['accepted not final', { statusName: 'ACCEPTED' }],
  ['execution error', { txExecutionResultName: 'CONTRACT_ERROR' }],
  ['wrong sender', { from_address: B }],
  ['wrong contract', { to_address: B }],
  ['wrong hash', { hash: '0x' + 'b'.repeat(64) }],
  ['failed outcome', { lifecycle: { state: 'finalized', outcome: 'rejected' } }],
  ['finalized leader success but undetermined consensus', { lifecycle: { state: 'finalized', outcome: 'undetermined' } }],
]) test(name, () => assert.throws(() => assertFinal(tx('x', changes), HASH, C, A)));
test('changed account or chain blocks sending', async () => {
  const p = await fixture(), { adapter, provider, calls } = fake(p);
  await adapter.connect();
  provider.request = async ({ method }) => method === 'eth_chainId' ? '0x1' : [A];
  await assert.rejects(adapter.write('create_project', createArgs(p), () => {}), /Wallet changed/);
  assert(!calls.some(([type]) => type === 'write'));
});
test('source identity version failure blocks wallet connection', async () => {
  const { adapter, client } = fake(await fixture());
  client.readContract = async () => 'another.contract';
  await assert.rejects(adapter.connect(), /expected CreditSplit/);
});
test('concurrent create cannot substitute another committed project', async () => {
  const first = await fixture(), wrong = await fixture(1); wrong.config.objective = 'Another objective';
  wrong.config_hash = await sha(canonical(wrong.config)); wrong.id = 'csp_' + wrong.config_hash;
  const { adapter } = fake(wrong);
  await assert.rejects(adapter.finish({ hash: HASH, contract: C, account: A, functionName: 'create_project', args: createArgs(first) }), /does not match/);
});
test('tampered stored config fails commitment', async () => {
  const p = await fixture(); p.config.title = 'changed';
  await assert.rejects(verifyProject(p), /commitment/);
});
test('base64 return and malformed return handling', () => {
  const t = tx('exact');
  t.consensus_data.leader_receipt[0].result = btoa(String.fromCharCode(0, ...abi.calldata.encode('exact')));
  assert.equal(decodeReturn(t, b => abi.calldata.decode(b)), 'exact');
  t.consensus_data.leader_receipt = [];
  assert.throws(() => decodeReturn(t, () => 'forged'), /unavailable/);
});
test('historical leader receipt ignores appended idle validator', () => {
  const t = tx('exact');
  t.consensus_data.leader_receipt.push({ mode: 'validator', node_config: { address: LEADER }, execution_result: 'ERROR', result: { status: 'contract_error', payload: 'idle' } });
  assert.equal(decodeReturn(t, b => abi.calldata.decode(b)), 'exact');
});
test('final leader identity selects no earlier or unrelated leader', () => {
  const t = tx('exact');
  const old = structuredClone(t.consensus_data.leader_receipt[0]);
  old.node_config.address = B;
  old.result.payload.raw = [...abi.calldata.encode('wrong')];
  t.consensus_data.leader_receipt.push(old);
  assert.equal(decodeReturn(t, b => abi.calldata.decode(b)), 'exact');
  t.last_leader = A;
  assert.throws(() => decodeReturn(t, b => abi.calldata.decode(b)), /unavailable/);
});
test('ambiguous final leader results fail closed', () => {
  const t = tx('exact');
  t.consensus_data.leader_receipt.push(structuredClone(t.consensus_data.leader_receipt[0]));
  assert.throws(() => decodeReturn(t, b => abi.calldata.decode(b)), /ambiguous/);
});
test('failed leader cannot fall back to a successful validator', () => {
  const t = tx('exact');
  const validator = structuredClone(t.consensus_data.leader_receipt[0]); validator.mode = 'validator';
  t.consensus_data.leader_receipt[0].execution_result = 'ERROR';
  t.consensus_data.leader_receipt.push(validator);
  assert.throws(() => decodeReturn(t, b => abi.calldata.decode(b)), /failed/);
});
test('round requires full snapshot and bundle commitments', async () => {
  const p = await fixture(), artifact = 'A complete, public contribution artifact.';
  const item = { id: 'csc_example', author: A, url: 'https://example.org/a', sha256: await sha(artifact) };
  const bundle = { config: p.config, contributions: [item], challenges: [] };
  const receipt = { project_id: p.id, bundle, assessed_at: 1795996920,
    assessment: { bundle_hash: await sha(canonical(bundle)), verdict: 'inconclusive', allocation: [], findings: [],
      snapshots: { [item.id]: { state: 'verified', sha256: item.sha256, status: 200, body: artifact } } } };
  receipt.id = 'csr_' + await sha(canonical(receipt));
  assert.equal((await verifyRound(receipt, receipt.id)).project_id, p.id);
  receipt.assessment.snapshots[item.id].body = 'changed';
  await assert.rejects(verifyRound(receipt, receipt.id), /commitment/);
});
test('pending readback is bound to its original contract', async () => {
  const { adapter } = fake(await fixture());
  await assert.rejects(adapter.finish({ contract: B }), /another contract/);
});
test('RPC boundary preserves EIP-55 checksum even when input was lowercase', async () => {
  const rpcCalls = [];
  const client = { readContract: async args => { rpcCalls.push(args); return 'creditsplit.v1'; } };
  const adapter = new CreditAdapter('0x50d5a5a29ee7f7dc3143508525a8b7e627478067', null,
    { createClient: () => client, chain: { id: 61999 }, toChecksumAddress: getAddress });
  await adapter.identity();
  assert.equal(rpcCalls[0].address, '0x50d5a5A29Ee7f7dc3143508525A8B7e627478067');
});
