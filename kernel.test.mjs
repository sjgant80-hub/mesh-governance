import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KERNEL_INVARIANTS, BYLAW_KEYS, classifyProposal, tally, enact } from './kernel.mjs';

// four contributors, total weight 100; the mesh's current bylaws
const ELECT = () => ({ a: 40, b: 30, c: 20, d: 10 });
const BYLAWS = () => ({ defaultCeiling: 300, bountyMin: 1, quorum: 50, passThreshold: 50 });
const yes = (id) => ({ nodeId: id, support: true });
const no = (id) => ({ nodeId: id, support: false });

// ── classify: kernel invariants are not votable, bylaws are
test('classifyProposal: a kernel invariant is NOT votable; a bylaw is', () => {
  for (const inv of KERNEL_INVARIANTS) {
    const c = classifyProposal({ target: inv, newValue: 1 });
    assert.equal(c.kind, 'kernel');
    assert.equal(c.votable, false);
  }
  for (const key of BYLAW_KEYS) {
    const c = classifyProposal({ target: key, newValue: 10 });
    assert.equal(c.kind, 'bylaw');
    assert.equal(c.votable, true);
  }
});

test('classifyProposal: an unknown target is refused; total on garbage', () => {
  assert.equal(classifyProposal({ target: 'printMoney', newValue: 1 }).ok, false);
  assert.equal(classifyProposal(null).ok, false);
  // an empty-string target and a non-string target both fail the type guard (not the unknown-target path)
  assert.ok(classifyProposal({ target: '', newValue: 1 }).why.includes('non-empty'));      // kills length > 0 -> >= 0
  assert.ok(classifyProposal({ target: ['x'], newValue: 1 }).why.includes('non-empty'));   // kills the && -> || in isStr
});

// ── tally: contribution-weighted, exact boundaries
test('tally: contribution-weighted quorum and pass', () => {
  const r = tally(ELECT(), [yes('a'), yes('b')], BYLAWS());   // voted 70 of 100, all yes
  assert.equal(r.totalWeight, 100);
  assert.equal(r.votedWeight, 70);
  assert.equal(r.yesWeight, 70);
  assert.equal(r.quorumMet, true);
  assert.equal(r.passed, true);
});

test('tally: quorum boundary is inclusive (kills > vs >=)', () => {
  const atQuorum = tally(ELECT(), [yes('a'), no('d')], BYLAWS());   // voted 50 of 100, quorum 50
  assert.equal(atQuorum.votedWeight, 50);
  assert.equal(atQuorum.quorumMet, true);   // 50*100 >= 50*100
  const under = tally(ELECT(), [yes('a')], BYLAWS());               // voted 40 of 100
  assert.equal(under.quorumMet, false);
});

test('tally: pass threshold boundary is inclusive (exact half passes)', () => {
  const half = tally(ELECT(), [yes('b'), yes('c'), no('a'), no('d')], BYLAWS()); // voted 100, yes 50, no 50
  assert.equal(half.yesWeight, 50);
  assert.equal(half.votedWeight, 100);
  assert.equal(half.passed, true);          // 50*100 >= 50*100
  const belowHalf = tally(ELECT(), [yes('c'), yes('d'), no('a')], BYLAWS());     // voted 70, yes 30, no 40
  assert.equal(belowHalf.quorumMet, true);
  assert.equal(belowHalf.passed, false);    // 30*100 >= 50*70 is false
});

test('tally: a non-member vote carries no weight; a double vote is refused', () => {
  const withGhost = tally(ELECT(), [yes('a'), yes('ghost')], BYLAWS());
  assert.equal(withGhost.yesWeight, 40);    // ghost is not in the electorate
  assert.equal(tally(ELECT(), [yes('a'), no('a')], BYLAWS()).ok, false);   // a voted twice
});

test('tally: ANTI-SYBIL — zero-contribution forks carry no voting power', () => {
  const base = tally(ELECT(), [yes('a')], BYLAWS());
  const sybil = { ...ELECT(), fork1: 0, fork2: 0, fork3: 0 };
  const flooded = tally(sybil, [yes('a'), yes('fork1'), yes('fork2'), yes('fork3')], BYLAWS());
  assert.equal(flooded.yesWeight, base.yesWeight);       // the forks added nothing
  assert.equal(flooded.totalWeight, base.totalWeight);   // zero-weight members do not change the total
  assert.equal(flooded.quorumMet, base.quorumMet);
});

test('tally: total on garbage', () => {
  assert.equal(tally(null, [], BYLAWS()).ok, false);
  assert.equal(tally(ELECT(), 'x', BYLAWS()).ok, false);
  assert.equal(tally({ a: -5 }, [], BYLAWS()).ok, false);
  assert.equal(tally(ELECT(), [{ nodeId: 'a' }], BYLAWS()).ok, false);       // no support field
  assert.equal(tally(ELECT(), [{ support: true }], BYLAWS()).ok, false);     // no nodeId (kills the vote || guard)
  assert.equal(tally(ELECT(), [yes('a')], { quorum: 50 }).ok, false);        // missing passThreshold
  assert.equal(tally(ELECT(), [yes('a')], { passThreshold: 50 }).ok, false); // missing quorum (kills the bylaws || guard)
});

// ── enact: the whole decision, and the load-bearing refusal
test('enact: a passing bylaw change is ENACTED and updates the bylaws', () => {
  const r = enact(BYLAWS(), { target: 'defaultCeiling', newValue: 500 }, [yes('a'), yes('b')], ELECT());
  assert.equal(r.verdict, 'ENACTED');
  assert.equal(r.bylaws.defaultCeiling, 500);
});

test('enact RED LINE: a KERNEL invariant is REFUSED even at 100% support (registry cannot relax the kernel)', () => {
  const unanimous = [yes('a'), yes('b'), yes('c'), yes('d')];   // every unit of weight votes yes
  for (const inv of ['conservation', 'no-minting', 'no-money-out', 'budget-ceiling']) {
    const r = enact(BYLAWS(), { target: inv, newValue: 0 }, unanimous, ELECT());
    assert.equal(r.verdict, 'REFUSED_KERNEL');
    assert.deepEqual(r.bylaws, BYLAWS());   // unchanged — the vote could not touch it
  }
});

test('enact: no-money-out cannot be voted open — governance cannot open the money rail', () => {
  const unanimous = [yes('a'), yes('b'), yes('c'), yes('d')];
  const r = enact(BYLAWS(), { target: 'no-money-out', newValue: 1 }, unanimous, ELECT());
  assert.equal(r.verdict, 'REFUSED_KERNEL');
});

test('enact: bylaw value range is enforced exactly (0..100 for percents, at least 1 for counts)', () => {
  const E = (target, v) => enact(BYLAWS(), { target, newValue: v }, [yes('a'), yes('b')], ELECT()).verdict;
  assert.equal(E('quorum', 150), 'INVALID_VALUE');
  assert.equal(E('quorum', -1), 'INVALID_VALUE');
  assert.equal(E('quorum', 0), 'ENACTED');            // 0 is a valid percent (kills >= 0 -> > 0)
  assert.equal(E('quorum', 100), 'ENACTED');          // 100 is a valid percent (kills <= 100 -> < 100)
  assert.equal(E('quorum', 50.5), 'INVALID_VALUE');   // a non-integer value is invalid (kills the non-int guard)
  assert.equal(E('defaultCeiling', 0), 'INVALID_VALUE');
  assert.equal(E('defaultCeiling', 1), 'ENACTED');    // a count of 1 is valid (kills >= 1 -> > 1)
  assert.equal(E('bountyMin', 1), 'ENACTED');
  assert.equal(E('quorum', 60), 'ENACTED');           // in range
});

test('enact: NO_QUORUM and FAILED leave the bylaws unchanged', () => {
  const nq = enact(BYLAWS(), { target: 'bountyMin', newValue: 5 }, [yes('a')], ELECT());   // voted 40, quorum 50
  assert.equal(nq.verdict, 'NO_QUORUM');
  assert.deepEqual(nq.bylaws, BYLAWS());
  const fail = enact(BYLAWS(), { target: 'bountyMin', newValue: 5 }, [yes('c'), yes('d'), no('a')], ELECT()); // yes 30 no 40
  assert.equal(fail.verdict, 'FAILED');
  assert.deepEqual(fail.bylaws, BYLAWS());
});

test('enact: total on garbage', () => {
  assert.equal(enact(null, { target: 'quorum', newValue: 10 }, [], ELECT()).ok, false);
  assert.equal(enact(BYLAWS(), { target: 'nope', newValue: 1 }, [], ELECT()).ok, false);
  assert.equal(enact(BYLAWS(), { target: 'quorum', newValue: 60 }, 'x', ELECT()).ok, false);
});
