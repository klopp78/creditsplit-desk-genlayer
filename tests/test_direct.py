"""Official GenLayer Direct Mode execution; external web and LLM responses are mocked."""
from pathlib import Path
import copy
import hashlib
import json
import re
import pytest
from gltest.direct import VMContext, deploy_contract

ROOT = Path(__file__).resolve().parents[1]
A, B, C = ["0x" + x * 40 for x in ("1", "2", "3")]
BASE = 1795996800  # 2026-11-30 UTC
DOC = "Contributor artifact. Implements canonical records and validates every consensus field. Includes tests."
QUOTE = "Implements canonical records and validates every consensus field."
URL_A, URL_B, URL_C = ["https://example.org/" + x + ".txt" for x in ("a", "b", "challenge")]


def sha(s):
    return hashlib.sha256(s.encode()).hexdigest()


@pytest.fixture
def env():
    vm = VMContext()
    with vm.activate():
        c = deploy_contract(ROOT / "contracts/credit_split.py", vm)
        from genlayer import Address
        vm.sender = Address(A)
        set_time(vm, BASE)
        yield vm, c


def set_time(vm, timestamp):
    import datetime
    import genlayer as gl
    date = datetime.datetime.fromtimestamp(timestamp, datetime.timezone.utc).isoformat()
    vm.warp(date)
    gl.message.datetime = date


def create(c, **overrides):
    args = dict(title="Example attribution", objective="Attribute credit for a shared documentation improvement",
                roster_json=json.dumps([A, B]), rubric_json=json.dumps(["Correctness", "Relevance", "Distinct contribution"]),
                submission_deadline=BASE + 120, challenge_seconds=120)
    args.update(overrides)
    return c.create_project(**args)


def prepare(vm, c):
    from genlayer import Address
    pid = create(c)
    c.submit_contribution(pid, "My submitted implementation", URL_A, sha(DOC))
    with vm.prank(Address(B)):
        c.submit_contribution(pid, "My submitted documentation", URL_B, sha(DOC + " B"))
    set_time(vm, BASE + 120)
    return pid


def model(a=4, b=2):
    return {"verdict": "scored", "findings": [
        {"address": addr, "scores": [s] * 3, "quotes": [QUOTE if s else ""] * 3}
        for addr, s in ((A, a), (B, b))]}


def mocks(vm, result=None, body=DOC, status=200, review=None):
    vm.clear_mocks()
    for url, content in [(URL_A, body), (URL_B, DOC + " B"), (URL_C, DOC)]:
        vm.mock_web(re.escape(url), {"status": status, "body": content})
    vm.mock_llm("CREDITSPLIT_REVIEW", json.dumps(json.dumps({"supported": True} if review is None else review)))
    vm.mock_llm("Assess contribution credit", json.dumps(json.dumps(result if result is not None else model())))


def scored(vm, c):
    pid = prepare(vm, c)
    mocks(vm)
    rid = c.assess_project(pid)
    return pid, rid, json.loads(c.get_round(rid))


def approve_all(vm, c, pid):
    from genlayer import Address
    record = json.loads(c.get_project(pid))
    return [c.set_approval(pid, record["round_id"], True) if author == A else
            approve_as(vm, c, pid, record["round_id"], author, True) for author in record["config"]["roster"]]


def approve_as(vm, c, pid, rid, author, approved):
    from genlayer import Address
    with vm.prank(Address(author)):
        return c.set_approval(pid, rid, approved)


def test_complete_lifecycle_and_exact_commitments(env):
    vm, c = env
    pid, rid, r = scored(vm, c)
    assert r["assessment"]["verdict"] == "scored"
    assert [v["basis_points"] for v in r["assessment"]["allocation"]] == [6667, 3333]
    assert vm.run_validator() is True
    assert r["assessment"]["bundle_hash"] == sha(json.dumps(r["bundle"], sort_keys=True, separators=(",", ":")))
    with pytest.raises(Exception, match="window_open"):
        c.finalize_project(pid)
    set_time(vm, BASE + 240)
    approve_all(vm, c, pid)
    final = c.finalize_project(pid)
    assert len(final) == 64
    assert json.loads(c.get_project(pid))["state"] == "finalized"
    assert json.loads(c.get_round(rid)) == r
    with pytest.raises(Exception):
        c.finalize_project(pid)


def test_outsider_cannot_submit_or_challenge(env):
    vm, c = env
    from genlayer import Address
    pid, _, _ = scored(vm, c)
    with vm.prank(Address(C)):
        with pytest.raises(Exception, match="named_contributor"):
            c.submit_contribution(pid, "forged", URL_C, sha(DOC))
        with pytest.raises(Exception, match="named_contributor"):
            c.challenge_allocation(pid, A, "forged", URL_C, sha(DOC))


def test_immutable_evidence_and_deadlines(env):
    vm, c = env
    pid = create(c)
    c.submit_contribution(pid, "claim", URL_A, sha(DOC))
    with pytest.raises(Exception, match="immutable"):
        c.submit_contribution(pid, "changed", URL_A, sha(DOC))
    with pytest.raises(Exception, match="not_open"):
        c.assess_project(pid)
    set_time(vm, BASE + 120)
    with pytest.raises(Exception, match="closed"):
        c.submit_contribution(pid, "late", URL_A, sha(DOC))
    with pytest.raises(Exception, match="missing_contributions"):
        c.assess_project(pid)
    set_time(vm, BASE + 120 + 172800)
    c.recover_project(pid)
    assert json.loads(c.get_project(pid))["state"] == "closed"


def test_challenge_resolution_uses_consensus_preserves_old_round(env):
    vm, c = env
    pid, first, original = scored(vm, c)
    c.challenge_allocation(pid, B, "The evidence duplicates existing work", URL_C, sha(DOC))
    with pytest.raises(Exception, match="unresolved"):
        c.finalize_project(pid)
    with pytest.raises(Exception, match="one_challenge"):
        c.challenge_allocation(pid, B, "again", URL_C, sha(DOC))
    mocks(vm, model(2, 4))
    second = c.assess_project(pid)
    assert second != first
    assert vm.run_validator() is True
    assert json.loads(c.get_round(second))["bundle"]["challenges"][0]["against_round"] == first
    assert json.loads(c.get_round(first)) == original
    assert json.loads(c.get_round(second))["assessment"]["allocation"][1]["basis_points"] == 6667
    set_time(vm, BASE + 240)
    approve_all(vm, c, pid)
    c.finalize_project(pid)


def test_multiple_named_challengers_and_timeout_recovery(env):
    vm, c = env
    from genlayer import Address
    pid, _, _ = scored(vm, c)
    c.challenge_allocation(pid, B, "counterevidence", URL_C, sha(DOC))
    with vm.prank(Address(B)):
        c.challenge_allocation(pid, A, "other counterevidence", URL_B, sha(DOC + " B"))
    assert len(json.loads(c.get_project(pid))["challenges"]) == 2
    with pytest.raises(Exception, match="not_available"):
        c.recover_project(pid)
    set_time(vm, BASE + 240 + 172800)
    c.recover_project(pid)
    assert json.loads(c.get_project(pid))["state"] == "closed"
    with pytest.raises(Exception):
        c.assess_project(pid)


@pytest.mark.parametrize("result", [model(True, 2), model(5, 2), model(0, 0),
    {"verdict": "scored", "findings": []}, {"admin": True}])
def test_invalid_or_injected_models_fail_closed(env, result):
    vm, c = env
    pid = prepare(vm, c)
    mocks(vm, result)
    rid = c.assess_project(pid)
    assert json.loads(c.get_round(rid))["assessment"]["verdict"] == "inconclusive"
    with pytest.raises(Exception):
        c.finalize_project(pid)


def test_fabricated_quote_rejected(env):
    vm, c = env
    result = model()
    result["findings"][0]["quotes"][0] = "A fabricated claim which never appeared in the artifact"
    pid = prepare(vm, c)
    mocks(vm, result)
    rid = c.assess_project(pid)
    assert json.loads(c.get_round(rid))["assessment"]["allocation"] == []


@pytest.mark.parametrize("body,status,state", [(DOC + " changed", 200, "pin_mismatch"),
    ("x" * 12001, 200, "size_rejected"), (DOC, 404, "http_error"), ("short", 200, "size_rejected")])
def test_changed_large_or_inaccessible_sources(env, body, status, state):
    vm, c = env
    pid = prepare(vm, c)
    mocks(vm, body=body, status=status)
    rid = c.assess_project(pid)
    r = json.loads(c.get_round(rid))
    artifact_id = r["bundle"]["contributions"][0]["id"]
    assert r["assessment"]["snapshots"][artifact_id]["state"] == state
    assert r["assessment"]["verdict"] == "inconclusive"


def test_validator_recomputes_all_exported_fields(env):
    vm, c = env
    _, _, receipt = scored(vm, c)
    base = receipt["assessment"]
    mutations = []
    for key in ["bundle_hash", "reason", "verdict"]:
        v = copy.deepcopy(base)
        v[key] = "forged"
        mutations.append(v)
    for artifact in base["snapshots"]:
        for key in ["body", "sha256", "status", "state"]:
            v = copy.deepcopy(base)
            v["snapshots"][artifact][key] = "forged"
            mutations.append(v)
    v = copy.deepcopy(base)
    v["allocation"][0]["basis_points"] += 1
    mutations.append(v)
    v = copy.deepcopy(base)
    v["findings"][0]["scores"][0] = 1
    mutations.append(v)
    for v in mutations:
        assert vm.run_validator(leader_result=json.dumps(v, sort_keys=True, separators=(",", ":"))) is False
    assert vm.run_validator(leader_result="broken") is False
    mocks(vm, review={"supported": False})
    assert vm.run_validator() is False


def test_validator_accepts_different_valid_quotation_without_regeneration(env):
    vm, c = env
    _, _, receipt = scored(vm, c)
    proposal = copy.deepcopy(receipt["assessment"])
    proposal["findings"][0]["quotes"][0] = "validates every consensus field."
    assert vm.run_validator(leader_result=json.dumps(proposal, sort_keys=True, separators=(",", ":"))) is True


@pytest.mark.parametrize("review", [{"supported": False}, {"supported": "true"},
    {"supported": True, "extra": True}, {"approve": True}, [], "malformed"])
def test_validator_requires_strict_independent_review(env, review):
    vm, c = env
    scored(vm, c)
    mocks(vm, review=review)
    assert vm.run_validator() is False


def test_validator_rejects_fabricated_quotes_and_recomputed_inflated_allocation(env):
    vm, c = env
    _, _, receipt = scored(vm, c)
    proposal = copy.deepcopy(receipt["assessment"])
    proposal["findings"][0]["quotes"][0] = "An invented quotation with no matching source text."
    assert vm.run_validator(leader_result=json.dumps(proposal, sort_keys=True, separators=(",", ":"))) is False
    proposal = copy.deepcopy(receipt["assessment"])
    proposal["findings"][1]["scores"] = [4, 4, 4]
    proposal["allocation"] = [{"address": A, "points": 20, "basis_points": 5000},
                              {"address": B, "points": 20, "basis_points": 5000}]
    mocks(vm, review={"supported": False})
    assert vm.run_validator(leader_result=json.dumps(proposal, sort_keys=True, separators=(",", ":"))) is False


def test_inconclusive_retry_limit_and_historical_discovery(env):
    vm, c = env
    pid = prepare(vm, c)
    mocks(vm, {"verdict": "inconclusive", "findings": []})
    ids = [c.assess_project(pid) for _ in range(3)]
    assert len(set(ids)) == 3
    with pytest.raises(Exception, match="expired"):
        c.assess_project(pid)
    c.recover_project(pid)
    assert json.loads(c.list_projects(0, 1)) == [pid]
    assert json.loads(c.get_project(pid))["round_ids"] == ids


@pytest.mark.parametrize("url", ["http://example.org/a", "https://a@example.org/a", "https://b@example.org/a",
    "https://example.org:443/a", "https://127.0.0.1/a", "https://example.org\\@evil.org/a", "https://example.org/a?q=1"])
def test_ambiguous_url_rejected(env, url):
    _, c = env
    pid = create(c)
    with pytest.raises(Exception):
        c.submit_contribution(pid, "claim", url, sha(DOC))


def test_concurrent_creates_unique_and_named_roster(env):
    _, c = env
    first, second = create(c), create(c)
    assert first != second
    assert json.loads(c.get_project(first))["config"]["sequence"] == 0
    assert json.loads(c.get_project(second))["config"]["sequence"] == 1
    with pytest.raises(Exception, match="duplicate"):
        create(c, roster_json=json.dumps([A, A]))


def test_missing_network_timestamp_is_rejected(env):
    _, c = env
    import genlayer as gl
    gl.message.datetime = "2026-11-30T00:00:00"
    with pytest.raises(Exception, match="network_time"):
        create(c)


def test_late_challenge_and_unknown_target_rejected(env):
    vm, c = env
    pid, _, _ = scored(vm, c)
    with pytest.raises(Exception, match="unknown_target"):
        c.challenge_allocation(pid, C, "irrelevant target", URL_C, sha(DOC))
    set_time(vm, BASE + 240)
    with pytest.raises(Exception, match="window_closed"):
        c.challenge_allocation(pid, A, "late", URL_C, sha(DOC))


def test_empty_network_response_and_retry_to_success(env):
    vm, c = env
    pid = prepare(vm, c)
    first = c.assess_project(pid)
    assert json.loads(c.get_round(first))["assessment"]["verdict"] == "inconclusive"
    mocks(vm)
    second = c.assess_project(pid)
    assert json.loads(c.get_round(second))["assessment"]["verdict"] == "scored"
    assert json.loads(c.get_round(first))["assessment"]["verdict"] == "inconclusive"


@pytest.mark.filterwarnings("error:.*not picklable.*:RuntimeWarning")
def test_serializable_consensus_closures(env):
    vm, c = env
    vm.check_pickling = True
    scored(vm, c)
    assert vm.run_validator() is True
