# CreditSplit Desk for GenLayer

Challengeable contribution-attribution decisions for small teams of 2–5 named wallets. This is not an escrow, payment executor, formal-proof verifier or authorship oracle.

## Current status

Public repository: https://github.com/klopp78/creditsplit-desk-genlayer . Local repair has 37 official Direct Mode tests and 17 frontend tests passing. Public CI passed for the earlier source commit `b18f6a73a1e2212334cf1e4df7957304b3a700de`; the repair requires a new CI run and source-matched deployment.

Source-matched Studionet deployment: [0x50d5a5A29Ee7f7dc3143508525A8B7e627478067](https://explorer-studio.genlayer.com/address/0x50d5a5A29Ee7f7dc3143508525A8B7e627478067). [Deploy transaction](https://explorer-studio.genlayer.com/tx/0xf4da4268b635253a35d600dcdf951e0efffffd0b5ba3de749afc7f0f31805a27) finalized successfully on November 30, 2026. Full deployed source equals the pinned repository source after CRLF/terminal-newline normalization; both are 15,758 characters. Version readback is `creditsplit.v1`.

Two authenticated test-wallet contributions finalized, but [the first live assessment](https://explorer-studio.genlayer.com/tx/0x5d4c62b1f0a254d4b127aab7f5983a180c7d1a01aa9159171a1cd07e207d7a79) ended with UNDETERMINED consensus: three validators disagreed. A FINALIZED transaction status and leader SUCCESS did not mean the assessment was accepted. The project remained collecting with no stored round. The local repair replaces identical-quotation regeneration with independent source verification and strict review of the entire proposed decision. **This repair is not deployed yet.** The complete workflow is not yet demonstrated; no public demo site or Portal submission is claimed.

## Workflow

1. Create a project with a fixed objective, named contributor roster, three rubric criteria, deadline and challenge window. Criteria weights are 40/40/20.
2. Each named contributor submits their own claim and a public HTTPS raw UTF-8 artifact with its SHA-256. Submissions are immutable. Claims are authenticated to a wallet, not proven external authorship.
3. After the submission deadline, any caller can trigger assessment. Validators independently fetch every full artifact (40–12,000 bytes), verify each pin and assess evidence against the stored rubric inside `gl.vm.run_nondet`.
4. Each validator re-fetches and exactly compares the complete snapshots and commitments, validates every score/quote schema and exact quotation against its artifact, and recomputes allocation. Its own model then reviews every proposed score, contextual quotation and challenge against the fixed rubric. It must return the strict boolean approval schema; any disagreement or malformed response rejects the proposal. Validators do not need to regenerate identical quotation wording. This remains subjective consensus, not objective proof; legitimate disagreement can prevent acceptance.
5. A deterministic largest-remainder calculation converts supported rubric scores into exactly 10,000 basis points. Ties use wallet order. No model-provided payout amount is accepted.
6. Any named contributor can challenge once with a named target, rationale and pinned counterevidence. Multiple contributors can challenge; there is no sole first-caller slot. Reassessment includes every challenge and starts a fresh challenge window on success.
7. Finalization after the challenge window binds the accepted round and allocation. Inconclusive/stalled projects can close after the recovery deadline, or after three assessment rounds. This closes an attribution attempt, not a funds position. No funds can be locked here.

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
python -m pytest tests/test_direct.py -q
npm ci
npm test
```

Direct Mode executes the submitted contract through the official `genlayer-test==0.30.0` engine. Web and LLM responses are mocked to exercise adversarial paths; these tests do not establish live multi-validator agreement. Public CI runs both suites after publication.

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
