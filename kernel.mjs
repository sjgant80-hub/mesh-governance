// mesh-governance — how the mesh changes its own rules WITHOUT a central authority, and WITHOUT being
// able to relax its own safety rails. The estate doctrine (§27, openkonomi, the scope registry): split the
// KERNEL (invariants that CANNOT be voted on — conservation, no-minting, no-money-out, the budget ceiling,
// re-verify-to-earn) from the BYLAWS (forkable parameters the mesh CAN vote to change — default ceiling,
// minimum bounty, quorum, pass threshold).
//
// THE LOAD-BEARING PROPERTY: governance can change a BYLAW, but a proposal that touches a KERNEL invariant
// is REFUSED no matter the vote — even at 100% support. Governance cannot vote away conservation, and it
// cannot vote OPEN THE MONEY RAIL (no-money-out is a kernel invariant). The registry cannot relax the kernel.
//
// Votes are weighted by CONTRIBUTION (units earned by verified work — from kcc-mesh), not one-per-identity.
// So forking fresh identities grants NO voting power (a fresh fork has zero contribution) — anti-Sybil by
// construction. Quorum and threshold are integer percents, so every tally is exact (no float boundaries).
//
// Pure and total; guards one-per-line. Composes kcc-mesh (the contribution electorate) + the-wallet (node
// identity) + mesh-self (sovereign nodes). Governance touches BYLAWS only; the money rail stays gated.

// the invariants a vote can NEVER change — the safety rails, including the money-rail wall
export const KERNEL_INVARIANTS = Object.freeze(['conservation', 'no-minting', 'no-money-out', 'budget-ceiling', 're-verify-to-earn', 'kernel-unvotable']);
// the parameters a vote CAN change, and their valid ranges
export const BYLAW_KEYS = Object.freeze(['defaultCeiling', 'bountyMin', 'quorum', 'passThreshold']);

const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v) => Number.isInteger(v);
const isStr = (v) => typeof v === 'string' && v.length > 0;
const isBool = (v) => typeof v === 'boolean';

// a bylaw's valid range: percents are 0..100, counts are at least 1
function bylawValid(key, value) {
  if (!isInt(value)) return false;
  if (key === 'quorum' || key === 'passThreshold') return value >= 0 && value <= 100;
  return value >= 1;   // defaultCeiling, bountyMin
}

/**
 * classifyProposal(proposal) — proposal = { target, newValue }. A proposal that targets a KERNEL invariant
 * is kind 'kernel' and NOT votable (the registry cannot relax the kernel). A proposal that targets a known
 * BYLAW is 'bylaw' and votable. Anything else is refused — you cannot propose an arbitrary parameter.
 */
export function classifyProposal(proposal) {
  if (!isObj(proposal)) return { ok: false, why: 'a proposal is { target, newValue }' };
  if (!isStr(proposal.target)) return { ok: false, why: 'proposal.target must be a non-empty string' };
  if (KERNEL_INVARIANTS.includes(proposal.target)) {
    return { ok: true, kind: 'kernel', votable: false, why: 'a kernel invariant cannot be voted on — the registry cannot relax the kernel' };
  }
  if (BYLAW_KEYS.includes(proposal.target)) {
    return { ok: true, kind: 'bylaw', votable: true, why: 'a forkable bylaw' };
  }
  return { ok: false, why: 'unknown target — a proposal must target a known bylaw' };
}

/**
 * tally(electorate, votes, bylaws) — contribution-weighted. electorate = { nodeId: contribution } (a node's
 * earned units); votes = [{ nodeId, support }]. A voter not in the electorate is ignored (no contribution,
 * no weight). Quorum: the voting weight is at least bylaws.quorum percent of the total weight. Passed:
 * the yes-weight is at least bylaws.passThreshold percent of the weight that voted. Integer-exact.
 */
export function tally(electorate, votes, bylaws) {
  if (!isObj(electorate)) return { ok: false, why: 'electorate must be an object of node to contribution' };
  if (!Array.isArray(votes)) return { ok: false, why: 'votes must be an array of { nodeId, support }' };
  if (!isObj(bylaws) || !isInt(bylaws.quorum) || !isInt(bylaws.passThreshold)) return { ok: false, why: 'bylaws must carry integer quorum and passThreshold percents' };
  let totalWeight = 0;
  for (const id of Object.keys(electorate)) {
    if (!isInt(electorate[id]) || electorate[id] < 0) return { ok: false, why: 'each contribution must be a non-negative integer' };
    totalWeight += electorate[id];
  }
  const counted = new Set();
  let yesWeight = 0;
  let noWeight = 0;
  for (const v of votes) {
    if (!isObj(v) || !isStr(v.nodeId) || !isBool(v.support)) return { ok: false, why: 'each vote is { nodeId, support: boolean }' };
    if (!(v.nodeId in electorate)) continue;     // a non-member carries no weight
    if (counted.has(v.nodeId)) return { ok: false, why: 'a node voted twice: ' + v.nodeId };
    counted.add(v.nodeId);
    if (v.support) yesWeight += electorate[v.nodeId];
    else noWeight += electorate[v.nodeId];
  }
  const votedWeight = yesWeight + noWeight;
  const quorumMet = votedWeight * 100 >= bylaws.quorum * totalWeight;
  const passed = quorumMet && yesWeight * 100 >= bylaws.passThreshold * votedWeight;
  return { ok: true, totalWeight, yesWeight, noWeight, votedWeight, quorumMet, passed };
}

/**
 * enact(bylaws, proposal, votes, electorate) — the whole decision.
 *   REFUSED_KERNEL  the proposal targets a kernel invariant — refused whatever the vote (bylaws unchanged).
 *   INVALID_VALUE   the proposed bylaw value is out of its valid range.
 *   NO_QUORUM       not enough contribution-weight voted.
 *   FAILED          quorum met, but support below the threshold.
 *   ENACTED         a bylaw change passed — the updated bylaws are returned.
 * Returns the (possibly unchanged) bylaws so the caller carries state forward.
 */
export function enact(bylaws, proposal, votes, electorate) {
  if (!isObj(bylaws)) return { ok: false, why: 'bylaws must be an object' };
  const c = classifyProposal(proposal);
  if (!c.ok) return { ok: false, why: 'proposal: ' + c.why };
  if (!c.votable) {
    return { ok: true, verdict: 'REFUSED_KERNEL', bylaws, reasons: [c.why] };
  }
  if (!bylawValid(proposal.target, proposal.newValue)) {
    return { ok: true, verdict: 'INVALID_VALUE', bylaws, reasons: ['the proposed value is outside the valid range for ' + proposal.target] };
  }
  const t = tally(electorate, votes, bylaws);
  if (!t.ok) return { ok: false, why: 'tally: ' + t.why };
  if (!t.quorumMet) {
    return { ok: true, verdict: 'NO_QUORUM', bylaws, reasons: ['the voting weight did not reach quorum'], tally: t };
  }
  if (!t.passed) {
    return { ok: true, verdict: 'FAILED', bylaws, reasons: ['quorum met, but support was below the threshold'], tally: t };
  }
  const next = { ...bylaws, [proposal.target]: proposal.newValue };
  return { ok: true, verdict: 'ENACTED', bylaws: next, reasons: [], tally: t };
}
