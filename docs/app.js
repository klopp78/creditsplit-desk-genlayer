import { sha, address, currentApprovals, VERSION, LEGACY_VERSION } from './core.js';
const $ = id => document.getElementById(id);
$('source').href = './credit_split.py';
let adapter, current, selectedAddress = '', generation = 0, busy = false, offset = 0;
const pendingKey = 'creditsplit.pending.v1';
function message(text, error = false) { $('status').textContent = text; $('status').classList.toggle('error', error); }
function buttons(disabled) { document.querySelectorAll('button').forEach(b => b.disabled = disabled); }
function pending() { try { return JSON.parse(localStorage.getItem(pendingKey)); } catch { return null; } }
function showTx(hash) {
  $('tx').replaceChildren();
  const a = document.createElement('a'); a.href = `https://explorer-studio.genlayer.com/tx/${hash}`;
  a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = `Transaction ${hash}`; $('tx').append(a);
}
async function run(work) {
  if (busy) return;
  busy = true; buttons(true); const token = generation;
  try { await work(token); } catch (e) { message(e.message || String(e), true); }
  finally { busy = false; buttons(false); $('resume').hidden = !pending(); }
}
async function useContract() {
  const next = address($('contract').value);
  if (next === selectedAddress && adapter) return;
  generation++; selectedAddress = next; adapter = undefined; current = undefined;
  $('project-section').hidden = true; $('connect').textContent = 'Connect wallet'; $('registry').replaceChildren();
  const { makeAdapter } = await import('./adapter.js');
  adapter = makeAdapter(next, window.ethereum);
  await adapter.identity();
  $('source').href = adapter.version === LEGACY_VERSION
    ? 'https://github.com/klopp78/creditsplit-desk-genlayer/blob/c4a6bd995010f102488253277c03a5ee630e95ff/contracts/credit_split.py'
    : './credit_split.py';
  localStorage.setItem('creditsplit.contract', next);
  message('Contract version verified. Read-only registry ready.');
  await registry();
}
function assertAdapter() { if (!adapter) throw Error('Select a deployed CreditSplit contract first.'); return adapter; }
async function registry() {
  const client = assertAdapter(), token = generation;
  const ids = JSON.parse(await client.read('list_projects', [offset, 10]));
  const projects = await Promise.all(ids.map(id => client.project(id)));
  if (token !== generation) return;
  $('registry').replaceChildren();
  for (const p of projects) {
    const b = document.createElement('button'); b.textContent = `${p.config.title} · ${p.state}`;
    b.onclick = () => run(() => loadProject(p.id)); $('registry').append(b);
  }
  if (!projects.length) { const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'No projects on this page'; $('registry').append(p); }
  $('page').textContent = String(offset / 10 + 1);
}
function fact(label, value) {
  const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = label; dd.textContent = value;
  $('facts').append(dt, dd);
}
async function showRound(id) {
  const token = generation;
  const r = await assertAdapter().round(id);
  if (token !== generation) return;
  $('allocation').replaceChildren();
  const caption = document.createElement('p'); caption.className = 'muted';
  caption.textContent = `${id} · ${r.assessment.verdict} · ${r.assessment.reason}`; $('allocation').append(caption);
  for (const row of r.assessment.allocation) {
    const div = document.createElement('div'); div.className = 'allocation-row';
    const name = document.createElement('span'), amount = document.createElement('strong'), bar = document.createElement('div'), fill = document.createElement('i');
    name.textContent = row.address; amount.textContent = `${(row.basis_points / 100).toFixed(2)}%`;
    bar.className = 'bar'; fill.style.width = `${row.basis_points / 100}%`; bar.append(fill); div.append(name, amount, bar); $('allocation').append(div);
  }
  for (const f of r.assessment.findings) {
    const details = document.createElement('details'), summary = document.createElement('summary'), pre = document.createElement('pre');
    summary.textContent = `${f.address.slice(0, 10)} · rubric scores ${f.scores.join(' / ')}`;
    pre.textContent = JSON.stringify(f, null, 2); details.append(summary, pre); $('allocation').append(details);
  }
}
async function loadProject(id) {
  const token = generation, project = await assertAdapter().project(id);
  if (token !== generation) return;
  current = project; $('create-section').hidden = true; $('project-section').hidden = false;
  $('project-title').textContent = project.config.title; $('state').textContent = project.state;
  $('objective').textContent = project.config.objective; $('facts').replaceChildren();
  fact('Project ID', project.id); fact('Owner', project.config.owner);
  fact('Contract version', project.config.schema);
  fact('Submission deadline', new Date(project.config.submission_deadline * 1000).toLocaleString());
  fact('Challenge deadline', project.challenge_deadline ? new Date(project.challenge_deadline * 1000).toLocaleString() : 'Not started');
  fact('Recovery deadline', new Date(project.resolution_deadline * 1000).toLocaleString());
  fact('Criteria · 40 / 40 / 20%', project.config.rubric.join(' · '));
  fact('Final decision hash', project.final_hash || 'Not finalized');
  if (project.config.schema === VERSION) fact('Confirmation deadline', project.approval_deadline ? new Date(project.approval_deadline * 1000).toLocaleString() : 'Not started');
  renderConsents(project);
  $('record').textContent = JSON.stringify(project, null, 2);
  $('contributions').replaceChildren();
  for (const wallet of project.config.roster) {
    const item = project.contributions.find(c => c.author === wallet), div = document.createElement('div'); div.className = 'item';
    const title = document.createElement('strong'); title.textContent = wallet; div.append(title);
    const p = document.createElement('p'); p.textContent = item ? item.claim : 'Awaiting contribution'; div.append(p);
    if (item) { const a = document.createElement('a'); a.href = item.url; a.textContent = item.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; div.append(a); }
    $('contributions').append(div);
  }
  const select = $('challenge-form').elements.target; select.replaceChildren();
  for (const a of project.config.roster) { const o = document.createElement('option'); o.value = a; o.textContent = a; select.append(o); }
  $('rounds').replaceChildren();
  for (const id of project.round_ids) { const b = document.createElement('button'); b.textContent = id; b.onclick = () => run(() => showRound(id)); $('rounds').append(b); }
  $('allocation').replaceChildren();
  if (project.round_id) await showRound(project.round_id);
  else $('allocation').textContent = 'No consensus assessment';
  $('contribution-form').hidden = project.state !== 'collecting';
  $('challenge-form').hidden = !['proposed', 'disputed'].includes(project.state);
  message(`Loaded ${project.id}. State: ${project.state}.`);
}
function renderConsents(project) {
  const modern = project.config.schema === VERSION;
  $('consent-section').hidden = !modern;
  if (!modern) return;
  const rows = currentApprovals(project), approved = rows.filter(r => r.approved === true).length;
  $('consent-count').textContent = `${approved} / ${rows.length}`;
  $('consent-round').textContent = project.round_id || 'No current round';
  $('consents').replaceChildren();
  for (const row of rows) {
    const div = document.createElement('div'); div.className = 'item';
    const wallet = document.createElement('strong'), state = document.createElement('p');
    wallet.textContent = row.author; state.textContent = row.approved === true ? 'Confirmed' : row.id ? 'Withdrawn' : 'Awaiting confirmation';
    div.append(wallet, state); $('consents').append(div);
  }
  $('consent-history').textContent = JSON.stringify(project.approval_events, null, 2);
  const mine = rows.find(r => r.author === adapter?.account);
  const open = project.state === 'proposed' && Date.now() < project.approval_deadline * 1000;
  $('approve').hidden = !open || !mine || mine.approved === true;
  $('withdraw-approval').hidden = !open || !mine || mine.approved !== true;
}
async function send(fn, args) {
  if (pending()) throw Error('A transaction is pending. Check its result before another write.');
  const client = assertAdapter(), token = generation;
  message('Estimating fees; wallet approval is required.');
  const result = await client.write(fn, args, p => {
    localStorage.setItem(pendingKey, JSON.stringify(p)); showTx(p.hash); message('Submitted. Awaiting successful consensus finality and state readback.');
  });
  if (token !== generation) return;
  localStorage.removeItem(pendingKey);
  await registry(); await loadProject(result.project.id); showTx(result.hash);
  message(`Finalized and state verified: ${fn}. No payment was made.`);
}
$('apply').onclick = () => run(useContract);
$('contract').addEventListener('input', () => { generation++; adapter = undefined; selectedAddress = ''; current = undefined; $('connect').textContent = 'Connect wallet'; $('project-section').hidden = true; message('Contract selection changed. Apply and reconnect.'); });
$('connect').onclick = () => run(async () => { if (!adapter) await useContract(); const account = await adapter.connect(); $('connect').textContent = account.slice(0, 6) + '…' + account.slice(-4); if (current) renderConsents(current); message('Wallet connected on Studionet.'); });
$('refresh').onclick = () => run(registry);
$('previous').onclick = () => run(async () => { offset = Math.max(0, offset - 10); await registry(); });
$('next').onclick = () => run(async () => { offset += 10; await registry(); });
$('new').onclick = () => { $('create-section').hidden = false; $('project-section').hidden = true; };
$('create-form').onsubmit = e => { e.preventDefault(); run(async () => {
  const f = e.target.elements, deadline = Math.floor(new Date(f.deadline.value).getTime() / 1000);
  const roster = f.roster.value.split(/[\s,]+/).filter(Boolean).map(address);
  await send('create_project', [f.title.value, f.objective.value, JSON.stringify(roster), JSON.stringify([f.criterion1.value, f.criterion2.value, f.criterion3.value]), BigInt(deadline), Number(f.window.value) * 60]);
}); };
$('contribution-form').onsubmit = e => { e.preventDefault(); run(() => send('submit_contribution', [current.id, e.target.elements.claim.value, e.target.elements.url.value, e.target.elements.pin.value])); };
$('challenge-form').onsubmit = e => { e.preventDefault(); const f = e.target.elements; run(() => send('challenge_allocation', [current.id, f.target.value, f.reason.value, f.url.value, f.pin.value])); };
for (const [id, method] of [['assess', 'assess_project'], ['finalize', 'finalize_project'], ['recover', 'recover_project']]) $(id).onclick = () => run(() => send(method, [current.id]));
for (const [id, approved] of [['approve', true], ['withdraw-approval', false]]) $(id).onclick = () => run(() => send('set_approval', [current.id, current.round_id, approved]));
$('resume').onclick = () => run(async () => {
  const p = pending(); if (!p) throw Error('No pending transaction.');
  if (!adapter) await useContract();
  const result = await adapter.finish(p); localStorage.removeItem(pendingKey); await registry(); await loadProject(result.project.id); showTx(result.hash); message('Finalized transaction and state verified.');
});
$('export').onclick = () => run(async () => {
  const p = await adapter.project(current.id), rounds = await Promise.all(p.round_ids.map(id => adapter.round(id)));
  const blob = new Blob([JSON.stringify({ schema: 'creditsplit-evidence.v1', network: 61999, contract: adapter.contract, project: p, rounds, exportedAt: new Date().toISOString() }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${p.id}.json`; a.click(); URL.revokeObjectURL(a.href);
});
$('hash-file').onchange = () => run(async () => {
  const file = $('hash-file').files[0]; if (!file) return;
  if (file.size < 40 || file.size > 12000) throw Error('Artifact must be 40–12,000 UTF-8 bytes.');
  const bytes = await file.arrayBuffer(); new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  $('contribution-form').elements.pin.value = [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, '0')).join('');
  message('Local file hashed. The on-chain check must retrieve identical raw bytes from the artifact URL.');
});
const p = pending(); if (p) { showTx(p.hash); $('resume').hidden = false; }
try {
  const deployment = await (await fetch('./deployment.json')).json();
  $('contract').value = localStorage.getItem('creditsplit.contract') || deployment.contract || '';
  if ($('contract').value) await run(useContract);
} catch (e) { message(`Deployment configuration unavailable: ${e.message}`, true); }
