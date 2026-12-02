"""v2 milestone: execute real contract consent/finalization transitions in Direct Mode."""
import hashlib
import json
import pytest
from test_direct import env, scored, mocks, model, set_time, create, approve_as, approve_all, A, B, C, BASE, URL_C, DOC, sha


def canonical(x):
    return json.dumps(x, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def test_each_contributor_must_explicitly_approve_current_round(env):
    vm, c = env
    pid, rid, _ = scored(vm, c)
    set_time(vm, BASE + 240)
    with pytest.raises(Exception, match="all_contributor"):
        c.finalize_project(pid)
    first = c.set_approval(pid, rid, True)
    with pytest.raises(Exception, match="all_contributor"):
        c.finalize_project(pid)
    second = approve_as(vm, c, pid, rid, B, True)
    final = c.finalize_project(pid)
    p = json.loads(c.get_project(pid))
    r = json.loads(c.get_round(rid))
    assert p["final_approval_ids"] == [first, second]
    assert final == sha(canonical({"domain":"creditsplit.v2/final", "chain_id":p["config"]["chain_id"],
        "contract":p["config"]["contract"],"project_id":pid,"config_hash":p["config_hash"],
        "round_id":rid,"approval_ids":[first,second],"allocation":r["assessment"]["allocation"]}))


def test_revocation_blocks_finalization_and_events_are_preserved(env):
    vm, c = env
    pid, rid, _ = scored(vm, c)
    ids = approve_all(vm, c, pid)
    revoke = approve_as(vm, c, pid, rid, B, False)
    set_time(vm, BASE + 240)
    with pytest.raises(Exception, match="all_contributor"):
        c.finalize_project(pid)
    reapprove = approve_as(vm, c, pid, rid, B, True)
    c.finalize_project(pid)
    p = json.loads(c.get_project(pid))
    assert [e["id"] for e in p["approval_events"]] == ids + [revoke, reapprove]
    assert p["final_approval_ids"] == [ids[0], reapprove]
    for event in p["approval_events"]:
        body = {k:v for k,v in event.items() if k != "id"}
        assert event["id"] == "csa_" + sha(canonical(body))
        assert body["config_hash"] == p["config_hash"]


def test_challenge_and_reassessment_invalidate_old_consents(env):
    vm, c = env
    pid, old, original = scored(vm, c)
    old_ids = approve_all(vm, c, pid)
    c.challenge_allocation(pid, B, "Review credit evidence", URL_C, sha(DOC))
    with pytest.raises(Exception, match="approval_not_open"):
        c.set_approval(pid, old, False)
    mocks(vm, model(2, 4))
    new = c.assess_project(pid)
    assert vm.run_validator() is True
    assert new != old
    with pytest.raises(Exception, match="current_round"):
        c.set_approval(pid, old, True)
    set_time(vm, BASE + 240)
    with pytest.raises(Exception, match="all_contributor"):
        c.finalize_project(pid)
    new_ids = approve_all(vm, c, pid)
    c.finalize_project(pid)
    p = json.loads(c.get_project(pid))
    assert p["final_approval_ids"] == new_ids
    assert all(i not in old_ids for i in new_ids)
    assert json.loads(c.get_round(old)) == original


def test_outsider_cannot_approve_even_if_creator(env):
    vm, c = env
    pid, rid, _ = scored(vm, c)
    with pytest.raises(Exception, match="named_contributor"):
        approve_as(vm, c, pid, rid, C, True)


def test_duplicate_unknown_round_and_non_boolean_approvals(env):
    vm, c = env
    pid, rid, _ = scored(vm, c)
    with pytest.raises(Exception, match="current_round"):
        c.set_approval(pid, "csr_" + "0" * 64, True)
    with pytest.raises(Exception, match="boolean_approval"):
        c.set_approval(pid, rid, 1)
    c.set_approval(pid, rid, True)
    with pytest.raises(Exception, match="already_in_state"):
        c.set_approval(pid, rid, True)


def test_confirmations_cannot_shorten_challenge_window(env):
    vm, c = env
    pid, _, _ = scored(vm, c)
    approve_all(vm, c, pid)
    with pytest.raises(Exception, match="challenge_window"):
        c.finalize_project(pid)


@pytest.mark.parametrize("unanimous", [False, True])
def test_expired_unfinalized_proposal_has_permissionless_close(env, unanimous):
    vm, c = env
    pid, rid, _ = scored(vm, c)
    if unanimous:
        approve_all(vm, c, pid)
    p = json.loads(c.get_project(pid))
    set_time(vm, p["approval_deadline"])
    with pytest.raises(Exception, match="approval_not_open"):
        c.set_approval(pid, rid, not unanimous)
    with pytest.raises(Exception, match="expired"):
        c.finalize_project(pid)
    from genlayer import Address
    with vm.prank(Address(C)):
        c.recover_project(pid)
    assert json.loads(c.get_project(pid))["state"] == "closed"


def test_bounded_confirmation_changes_and_terminal_immutability(env):
    vm, c = env
    pid, rid, _ = scored(vm, c)
    for choice in [True, False, True, False]:
        c.set_approval(pid, rid, choice)
    before = c.get_project(pid)
    with pytest.raises(Exception, match="change_limit"):
        c.set_approval(pid, rid, True)
    assert c.get_project(pid) == before


def test_approval_cannot_be_replayed_on_other_project(env):
    vm, c = env
    pid, rid, _ = scored(vm, c)
    second = create(c, submission_deadline=BASE + 400)
    with pytest.raises(Exception, match="approval_not_open"):
        c.set_approval(second, rid, True)
    assert json.loads(c.get_project(second))["approval_events"] == []


def test_terminal_project_cannot_revoke_or_reassess(env):
    vm, c = env
    pid, rid, _ = scored(vm, c)
    approve_all(vm, c, pid)
    set_time(vm, BASE + 240)
    c.finalize_project(pid)
    before = c.get_project(pid)
    with pytest.raises(Exception, match="approval_not_open"):
        c.set_approval(pid, rid, False)
    with pytest.raises(Exception, match="assessment_not_open"):
        c.assess_project(pid)
    assert c.get_project(pid) == before
