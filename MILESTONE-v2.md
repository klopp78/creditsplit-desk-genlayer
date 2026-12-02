# Milestone 1: Contributor Consent and Revision-Bound Finalization

Baseline: accepted Project, repository commit
`7850124bec32f770cbe458789ce5e7ae90cf2f62` (deployed v1 source `c4a6bd9`).

Status: deployed and published, complete synthetic live workflow independently verified.
48 contract tests + 35 frontend tests passed locally. Not yet submitted as a Milestone.

## Material Delta

The accepted baseline lets anyone finalize a scored advisory allocation after its challenge
window. Contributors can challenge, but the baseline has no positive acknowledgement gate.

v2 changes the actual contract transition: **every named contributor must explicitly confirm
the current assessment round before finalization**. An owner or outsider cannot consent on
their behalf. Confirmation is not a new model score, a payment authorization or a legal signature.

- `set_approval` authenticates immediate sender, exact project and current round, boolean choice,
  lifecycle state and deadline. Consent changes are limited to four per wallet per round.
- Each append-only event commits chain ID, this instance, project ID/config hash, round ID,
  named wallet, choice, timestamp and sequence using canonical SHA-256.
- Revocation blocks finalization. Reapproval creates a new immutable event, preserving history.
- Challenges block confirmations while disputed. Reassessment changes the round, so all
  previous-round confirmations become ineligible without deleting or relabeling them.
- The final receipt commits the exact latest consenting event for each roster wallet in roster
  order, the active round and allocation, and the deployment/project domain.
- A fixed 24-hour acknowledgement period follows the normal challenge window. Unfinalized
  proposals can close permissionlessly after expiry; approvals cannot revive an expired proposal.
  No assets are held, and confirmation is not forced by expiry.
- The original app gains authenticated confirm/withdraw controls, a per-wallet status and full
  confirmation history, all using actual GenLayer calls plus successful finality and exact event
  readback. v1 reading remains supported; its lack of a confirmation gate is explicitly shown
  by its version rather than silently attributed to v2.

## Not Claimed

No real adoption, independent external contributors, model identity, verified authorship,
financial settlement or mainnet deployment. No cosmetic-only or repeated baseline work is
included in the requested Milestone credit. Existing v1 contract/state will remain untouched;
v2 is a new instance, not a state-preserving upgrade.

## Verification

Official Direct Mode executes the contract: 48 tests, including original consensus/evidence
checks and new missing approvals, revocation, old-round replay, outsider access, strict boolean
input, duplicate/change caps, challenge-window preservation, terminal immutability and recovery.
Model/web results are mocked, not live validator proof. 35 JS tests cover SDK finality, exact
return readback, canonical consent binding and final digest, as well as existing behavior.

## Live Evidence

Source commit `457be3b37616c46cc88834363c6ede45a4953137` is fully source-matched to
Studionet contract `0x1CBE5D9ACB7729d8773C8cC677D97b109C08227e`. Deployment
`0x88951287d8fe6fc77371f9cdc2708fa39e5597719fb65282e9925d2a4ddc7c7c` finalized.
Original v1 instance and its complete proof remain intact and reproducible.

The two controlled test wallets completed 12 finalized accepted writes: create, two
contributions, first assessment, first-round confirmation, challenge, reassessment,
second-round confirmation/withdrawal/reconfirmation, other-contributor confirmation and
finalization after the full challenge window. Five append-only events remain visible, but
only the latest two current-round approvals are selected in the final commitment.

Finalization: `0xc1ff995d7d9e3c07e3dbcc917e06155942a3a1a347d5042b18999e37d2813ac3`.
Final hash: `67973d96764fe5e4058b1c4c12a40fe03469be2b500392b96db2fb4b1529a679`.

`node scripts/verify-consent-live.mjs` passed against actual Studionet. It uses the official
SDK without a wallet, verifies all transaction identities/finality/execution/exact returns,
both round and evidence commitments, consent event hashes/history and final digest, and
writes `deployments/consent-v2-live.json`. UI screenshots inspected at desktop and mobile
widths with no horizontal overflow. Actual browser wallet signing remains untested; Studio
sent the demo transactions. Negative/replay/expiry adversarial cases use Direct Mode tests,
not claimed as additional public transaction executions.

The original CI command only ran test_direct.py. It is now corrected to run all tests;
the latest Actions run must verify the full 48-test contract suite plus 35 JS tests.
Remaining: verify latest public CI/Pages and complete Portal CAPTCHA/submission.
