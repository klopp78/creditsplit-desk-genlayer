# CreditSplit Desk for GenLayer

Challengeable contribution-attribution decisions for small teams of 2–5 named wallets. This is not an escrow, payment executor, formal-proof verifier or authorship oracle.

## Current status

The original Project was accepted (Portal notification verified 2026-12-02). **v2 is deployed
and the site is updated; the Milestone is not yet submitted.** It adds unanimous contributor
confirmations bound to the exact assessment round, revocation, bounded event history and
expiry recovery. 48 official Direct Mode tests and 35 frontend tests pass locally. The CI
workflow runs the complete tests directory, including all new consent behavior tests.

v2 Studionet instance: [0x1CBE5D9ACB7729d8773C8cC677D97b109C08227e](https://explorer-studio.genlayer.com/address/0x1CBE5D9ACB7729d8773C8cC677D97b109C08227e),
source commit `457be3b37616c46cc88834363c6ede45a4953137` matched in full against Explorer.
Twelve real writes finalized successfully, including two assessment rounds, a challenge,
current-round confirmation, withdrawal/reapproval and unanimous finalization. Five immutable
consent events are preserved. The final hash is
`67973d96764fe5e4058b1c4c12a40fe03469be2b500392b96db2fb4b1529a679`.
See `deployments/consent-v2-live.json` and `MILESTONE-v2.md` for the exact proof and delta.

## Accepted Baseline (v1)

Public repository: https://github.com/klopp78/creditsplit-desk-genlayer . Repair has 37 official Direct Mode tests and 21 frontend tests passing locally. [Public CI passed](https://github.com/klopp78/creditsplit-desk-genlayer/actions/runs/46404402690) for contract source commit `c4a6bd995010f102488253277c03a5ee630e95ff` (37 contract / 17 frontend tests at that commit). Four additional frontend tests cover historical leader receipts and ambiguous/failed leader rejection.

Current source-matched Studionet deployment: [0xf0F524E48d71eD485c83db168404e4D2252eDB39](https://explorer-studio.genlayer.com/address/0xf0F524E48d71eD485c83db168404e4D2252eDB39). [Deploy transaction](https://explorer-studio.genlayer.com/tx/0xd4d03593d785d5ced7a2da716f1cf97652a129eef2b47922100fb8702e890814) finalized with accepted consensus on November 30, 2026. Full deployed source equals pinned repository source after CRLF/terminal-newline normalization; both are 19,617 characters. Finalized version readback is `creditsplit.v1`. Older deployment `0x50d5a5A29Ee7f7dc3143508525A8B7e627478067` is preserved but superseded.

The repaired deployment completed create, two authenticated contributions, assess, challenge, reassess and finalize. [Finalization](https://explorer-studio.genlayer.com/tx/0xe4e9c29096dbf5df56527a605bd542a38e11037be8b9833ccf13d737e55a6fb2) was accepted and finalized after the challenge deadline. Project `csp_ac7f4f50c43aa826f7b8982d813751a5f12c97cb843974ea207093f0defa5b05` is finalized, with two immutable historical rounds, three verified snapshots and 50/50 advisory allocation. One reassessment was rejected before a retry achieved consensus; that failed transaction is preserved. The [old deployment's assessment](https://explorer-studio.genlayer.com/tx/0x5d4c62b1f0a254d4b127aab7f5983a180c7d1a01aa9159171a1cd07e207d7a79) also remains visible. FINALIZED plus leader SUCCESS alone does not mean accepted consensus. Studio sent the demo writes; the production adapter's actual read/finality/hash verification was tested against their transactions. Browser wallet signing and successful browser download output have not been verified.

[Public application](https://klopp78.github.io/creditsplit-desk-genlayer/) is live through GitHub Pages from main/docs. Its browser reader verified the expected v1 contract, finalized project, two historical rounds, allocation and final hash. The baseline Project was submitted November 30 and its acceptance notification was verified December 2. This is separate from the unsubmitted v2 Milestone above.

## Workflow

1. Create a project with a fixed objective, named contributor roster, three rubric criteria, deadline and challenge window. Criteria weights are 40/40/20.
2. Each named contributor submits their own claim and a public HTTPS raw UTF-8 artifact with its SHA-256. Submissions are immutable. Claims are authenticated to a wallet, not proven external authorship.
3. After the submission deadline, any caller can trigger assessment. Validators independently fetch every full artifact (40–12,000 bytes), verify each pin and assess evidence against the stored rubric inside `gl.vm.run_nondet`.
4. Each validator re-fetches and exactly compares the complete snapshots and commitments, validates every score/quote schema and exact quotation against its artifact, and recomputes allocation. Its own model then reviews every proposed score, contextual quotation and challenge against the fixed rubric. It must return the strict boolean approval schema; any disagreement or malformed response rejects the proposal. Validators do not need to regenerate identical quotation wording. This remains subjective consensus, not objective proof; legitimate disagreement can prevent acceptance.
5. A deterministic largest-remainder calculation converts supported rubric scores into exactly 10,000 basis points. Ties use wallet order. No model-provided payout amount is accepted.
6. Any named contributor can challenge once with a named target, rationale and pinned counterevidence. Multiple contributors can challenge; there is no sole first-caller slot. Reassessment includes every challenge and starts a fresh challenge window on success.
7. In v2 each named contributor explicitly confirms the current round using `set_approval(project_id, round_id, true)`. They may withdraw with false before finalization. Events are immutable, domain-separated and bound to chain/contract/project/config/round/author. A new scored round requires fresh confirmations; old events remain historical only. Each wallet has at most four consent changes per round. This is unanimous acknowledgement, not a vote to change the AI allocation.
8. v2 finalization requires the challenge window to end AND every named contributor's latest current-round confirmation to be true. The final digest binds the exact confirmation event IDs and allocation. No creator override or silent fallback exists. The confirmation deadline is 24 hours after the challenge window. Any unfinalized proposal may close at that deadline, even if everyone previously confirmed; finalization after expiry is disallowed. Inconclusive/stalled states retain bounded recovery. No funds can be locked here.

## Trust model and limits

- URLs are caller-selected. Public retrieval plus a hash is content integrity, **not** verified identity or independent-source corroboration.
- Materials are treated as untrusted prompt data. Strict schemas, bounds and exact supporting quotations reject malformed or fabricated structured outputs; this does **not** prove semantic immunity to all prompt injection.
- Test reports are unverified claims. No Lean, CI execution or external machine verification is claimed.
- No GEN or other asset is transferred. A finalized allocation is an advisory consensus decision; it does not enforce an external payment or legal entitlement.
- A project owner fixes the roster and rubric. Named contributors choose whether to participate. They cannot edit others' submissions. Permissionless assess/finalize/recovery callers pay their own transaction fees.
- At most five contributors, five challenges and three rounds. Projects are paginated; historical rounds remain addressable and included in exports.
- All on-chain materials are public. Do not submit private or sensitive documents.

## Tests

Python 3.12:

```sh
pip install -r requirements-test.txt
python -m pytest tests -q
npm ci
npm test
node scripts/verify-live.mjs
node scripts/verify-consent-live.mjs
```

Direct Mode executes the submitted contract through the official `genlayer-test==0.30.0` engine. Web and LLM responses are mocked to exercise adversarial paths; these tests do not establish live multi-validator agreement. Public CI runs both suites after publication.

`scripts/verify-live.mjs` is a separate read-only public-network check of `deployments/live-workflow.json`. It verifies all seven accepted transaction hashes, finality, execution, sender/destination and exact returns, then both round commitments, all three snapshots and the final allocation hash. It never signs or submits a write. Fixtures are synthetic and both test accounts belong to one operator, not independent users or evidence of adoption.

## Browser integration

Pinned `genlayer-js@2.0.0`, Studionet 61999. Writes estimate and include fees. The adapter waits for FINALIZED plus accepted lifecycle and successful execution; verifies transaction hash, sender and destination; decodes the exact return value through the official ABI codec; then re-reads the specific project/round and verifies commitments. No global-latest-ID lookup, ordinary ethers ABI calls, or local mock scoring.

Changing contract address invalidates the connection. Pending writes are retained by transaction hash for read-only resume; do not resend a write blindly. The app rejects a mismatched chain, account or contract version. Source/deployment matching is a separate release verification step, not established merely by `get_version`.

Run `npm run preview` for a local preview at http://127.0.0.1:3017 . Open `docs/index.html` through HTTP because it loads modules and deployment JSON.

## Release checklist

- Pin immutable example artifacts in the public repository.
- Pass local Direct Mode, frontend adapter tests and GenVM checks; report any unsupported lint environment accurately.
- Publish source and CI; deploy exact source with GenVM v0.4 runner; compare deployed source.
- Demonstrate finalized create, authenticated contributions, assess, challenge, reassess, finalize and readback on Studionet.
- Fill `docs/deployment.json` and publish GitHub Pages. Verify desktop/mobile flow.
- Only then prepare Portal Projects evidence (repository, contract, live app).
