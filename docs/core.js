export const VERSION = 'creditsplit.v2';
export const LEGACY_VERSION = 'creditsplit.v1';
export function canonical(value) {
  const sort = x => Array.isArray(x) ? x.map(sort) : x && typeof x === 'object'
    ? Object.fromEntries(Object.keys(x).sort().map(k => [k, sort(x[k])])) : x;
  return JSON.stringify(sort(value)).replace(/[\u007f-\uffff]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}
export async function sha(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map(v => v.toString(16).padStart(2, '0')).join('');
}
export function address(value) {
  if (typeof value !== 'string' || !/^0x[0-9a-f]{40}$/i.test(value.trim()) || /^0x0{40}$/i.test(value.trim())) throw Error('Invalid address.');
  return value.trim().toLowerCase();
}
export function assertFinal(tx, hash, contract, account) {
  if (tx?.statusName !== 'FINALIZED' || tx?.lifecycle?.state !== 'finalized' ||
      tx?.lifecycle?.outcome !== 'accepted' || tx?.txExecutionResultName !== 'FINISHED_WITH_RETURN') throw Error('Transaction is not finalized with successful execution.');
  if ((tx.hash || tx.txId || '').toLowerCase() !== hash.toLowerCase() ||
      address(tx.to_address || tx.recipient) !== address(contract) ||
      address(tx.from_address || tx.sender) !== address(account)) throw Error('Transaction identity mismatch.');
}
export function decodeReturn(tx, decode) {
  const receipts = tx.consensus_data?.leader_receipt;
  let leaders = Array.isArray(receipts) ? receipts.filter(r => r.mode === 'leader') : [];
  if (tx.last_leader) leaders = leaders.filter(r => address(r.node_config?.address) === address(tx.last_leader));
  if (leaders.length !== 1) throw Error('Finalized leader return unavailable or ambiguous; retain the transaction hash.');
  const leader = leaders[0];
  if (leader.execution_result && leader.execution_result !== 'SUCCESS') throw Error('Finalized leader execution failed.');
  const result = leader.result;
  let bytes;
  if (result?.status === 'return' && Array.isArray(result.payload?.raw)) bytes = Uint8Array.from(result.payload.raw);
  else if (typeof result === 'string') {
    const encoded = Uint8Array.from(atob(result), c => c.charCodeAt(0));
    if (encoded[0] !== 0) throw Error('Contract did not return successfully.');
    bytes = encoded.slice(1);
  } else throw Error('Finalized return unavailable; retain the transaction hash.');
  const value = decode(bytes);
  if (typeof value !== 'string') throw Error('Unexpected return type.');
  return value;
}
export async function verifyProject(project) {
  if (!project || ![VERSION, LEGACY_VERSION].includes(project.config?.schema) || project.config_hash !== await sha(canonical(project.config)) ||
      project.id !== 'csp_' + project.config_hash) throw Error('Project commitment mismatch.');
  if (project.config.schema === VERSION) {
    if (project.config.chain_id !== 61999 || project.config.approval_rule !== 'all_named_contributors' ||
        project.config.approval_seconds !== 86400 || !Array.isArray(project.approval_events) ||
        !Array.isArray(project.final_approval_ids)) throw Error('Invalid contributor consent policy.');
    address(project.config.contract);
    const counts = new Map();
    for (const [sequence, event] of project.approval_events.entries()) {
      const { id, ...body } = event;
      if (id !== 'csa_' + await sha(canonical(body)) || event.sequence !== sequence ||
          event.domain !== VERSION + '/contributor-consent' || event.project_id !== project.id ||
          event.config_hash !== project.config_hash || event.chain_id !== project.config.chain_id ||
          event.contract !== project.config.contract || !project.config.roster.includes(event.author) ||
          !project.round_ids.includes(event.round_id) || typeof event.approved !== 'boolean') throw Error('Consent event binding mismatch.');
      const key = event.round_id + event.author, previous = counts.get(key) || {count: 0, approved: false};
      if (previous.count >= 4 || previous.approved === event.approved) throw Error('Invalid consent event sequence.');
      counts.set(key, {count: previous.count + 1, approved: event.approved});
    }
  }
  return project;
}
export function currentApprovals(project) {
  const latest = new Map();
  for (const e of project.approval_events || []) if (e.round_id === project.round_id) latest.set(e.author, e);
  return project.config.roster.map(author => ({author, ...latest.get(author)}));
}
export async function finalHash(project, round) {
  if (project.config.schema === LEGACY_VERSION) return sha(canonical({project_id: project.id,
    round_id: project.round_id, allocation: round.assessment.allocation}));
  const approvals = currentApprovals(project);
  if (approvals.some(e => e.approved !== true) || canonical(project.final_approval_ids) !== canonical(approvals.map(e => e.id)))
    throw Error('Final decision lacks current contributor consents.');
  return sha(canonical({domain: VERSION + '/final', chain_id: project.config.chain_id,
    contract: project.config.contract, project_id: project.id, config_hash: project.config_hash,
    round_id: project.round_id, approval_ids: project.final_approval_ids, allocation: round.assessment.allocation}));
}
export async function verifyRound(receipt, id) {
  const { id: stored, ...body } = receipt;
  if (stored !== id || id !== 'csr_' + await sha(canonical(body)) ||
      receipt.assessment.bundle_hash !== await sha(canonical(receipt.bundle))) throw Error('Round commitment mismatch.');
  for (const item of [...receipt.bundle.contributions, ...receipt.bundle.challenges]) {
    const snapshot = receipt.assessment.snapshots[item.id];
    if (!snapshot) throw Error('Missing evidence snapshot.');
    if (snapshot.state === 'verified' && (snapshot.sha256 !== item.sha256 || await sha(snapshot.body) !== item.sha256 || snapshot.status !== 200)) throw Error('Evidence commitment mismatch.');
  }
  if (receipt.assessment.verdict === 'scored') {
    const rows = receipt.assessment.allocation;
    if (rows.length !== receipt.bundle.config.roster.length || rows.some((r, i) => r.address !== receipt.bundle.config.roster[i] || !Number.isInteger(r.basis_points) || r.basis_points < 0) ||
        rows.reduce((s, r) => s + r.basis_points, 0) !== 10000) throw Error('Invalid allocation.');
  }
  return receipt;
}

export class CreditAdapter {
  constructor(contract, provider, deps) {
    this.contract = deps.toChecksumAddress(address(contract)); this.provider = provider; this.deps = deps;
    this.reader = deps.createClient({ chain: deps.chain });
  }
  async identity() {
    this.version = await this.read('get_version');
    if (![VERSION, LEGACY_VERSION].includes(this.version)) throw Error('This is not the expected CreditSplit contract version.');
  }
  async connect() {
    if (!this.provider) throw Error('No browser wallet detected.');
    this.account = address((await this.provider.request({ method: 'eth_requestAccounts' }))[0]);
    this.writer = this.deps.createClient({ chain: this.deps.chain, account: this.account, provider: this.provider });
    await this.writer.connect('studionet');
    await this.checkWallet(); await this.identity();
    return this.account;
  }
  async checkWallet() {
    const chain = await this.provider.request({ method: 'eth_chainId' });
    const accounts = await this.provider.request({ method: 'eth_accounts' });
    if (BigInt(chain) !== 61999n || address(accounts[0]) !== this.account) throw Error('Wallet changed. Reconnect on Studionet 61999.');
  }
  async read(functionName, args = []) {
    return this.reader.readContract({ address: this.contract, functionName, args, transactionHashVariant: this.deps.finalVariant });
  }
  async project(id) {
    const p = await verifyProject(JSON.parse(await this.read('get_project', [id])));
    if (p.config.schema === VERSION && address(p.config.contract) !== address(this.contract)) throw Error('Project belongs to another contract.');
    if (p.state === 'finalized') {
      const r = await this.round(p.round_id);
      if (r.project_id !== p.id || canonical(r.bundle.config) !== canonical(p.config) ||
          p.final_hash !== await finalHash(p, r)) throw Error('Finalized decision binding mismatch.');
    }
    return p;
  }
  async round(id) { return verifyRound(JSON.parse(await this.read('get_round', [id])), id); }
  async write(functionName, args, onSubmitted) {
    if (!this.writer) throw Error('Connect wallet first.');
    await this.checkWallet(); await this.identity();
    const call = { address: this.contract, functionName, args };
    const quote = await this.writer.estimateTransactionFeesForWrite(call);
    await this.checkWallet();
    const hash = await this.writer.writeContract({ ...call, fees: { distribution: quote.distribution, feeValue: quote.feeValue } });
    const pending = { hash, contract: this.contract, account: this.account, functionName, args: args.map(v => typeof v === 'bigint' ? Number(v) : v) };
    onSubmitted(pending);
    return this.finish(pending);
  }
  async finish(pending) {
    if (address(pending.contract) !== address(this.contract)) throw Error('Pending transaction belongs to another contract.');
    const tx = await this.reader.waitForTransactionReceipt({ hash: pending.hash, waitUntil: 'finalized', fullTransaction: true, retries: 180, interval: 3000 });
    assertFinal(tx, pending.hash, this.contract, pending.account);
    const result = decodeReturn(tx, this.deps.decode);
    const args = pending.args;
    const fn = pending.functionName;
    let pid = args[0], project, round;
    if (fn === 'create_project') {
      if (!/^csp_[0-9a-f]{64}$/.test(result)) throw Error('Invalid project ID.');
      pid = result; project = await this.project(pid);
      const cfg = project.config;
      const expected = { title: args[0].trim(), objective: args[1].trim(), roster: JSON.parse(args[2]).map(address).sort(), rubric: JSON.parse(args[3]).map(v => v.trim()), submission_deadline: Number(args[4]), challenge_seconds: Number(args[5]), owner: address(pending.account) };
      if (Object.entries(expected).some(([key, v]) => canonical(cfg[key]) !== canonical(v))) throw Error('Created project does not match this transaction.');
    } else {
      project = await this.project(pid);
      if (fn === 'submit_contribution') {
        const item = project.contributions.find(v => v.id === result);
        if (!item || item.author !== address(pending.account) || item.claim !== args[1].trim() || item.url !== new URL(args[2]).href || item.sha256 !== args[3]) throw Error('Contribution readback mismatch.');
      } else if (fn === 'assess_project') {
        round = await this.round(result);
        if (round.project_id !== pid || project.round_id !== result || canonical(round.bundle.config) !== canonical(project.config) ||
            canonical(round.bundle.contributions) !== canonical(project.contributions) || canonical(round.bundle.challenges) !== canonical(project.challenges)) throw Error('Assessment readback mismatch.');
      } else if (fn === 'challenge_allocation') {
        const challenge = project.challenges.find(v => v.id === result);
        if (!challenge || challenge.author !== address(pending.account) || challenge.target !== address(args[1]) || challenge.reason !== args[2].trim() || challenge.url !== new URL(args[3]).href || challenge.sha256 !== args[4]) throw Error('Challenge readback mismatch.');
      } else if (fn === 'set_approval') {
        const event = project.approval_events?.find(e => e.id === result);
        if (!event || event.author !== address(pending.account) || event.round_id !== args[1] ||
            event.approved !== args[2] || project.round_id !== args[1]) throw Error('Consent readback mismatch.');
      } else if (fn === 'finalize_project') {
        round = await this.round(project.round_id);
        const expected = await finalHash(project, round);
        if (project.state !== 'finalized' || result !== expected || project.final_hash !== expected) throw Error('Finalization readback mismatch.');
      } else if (fn === 'recover_project') {
        if (result !== pid || project.state !== 'closed') throw Error('Recovery readback mismatch.');
      } else throw Error('Unsupported write.');
    }
    return { hash: pending.hash, result, project, round };
  }
}
