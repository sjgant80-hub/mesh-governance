# mesh-governance

**▶ Live: https://sjgant80-hub.github.io/mesh-governance/**

How the mesh changes its own rules **without a central authority**, and **without being able to relax its
own safety rails.** The estate doctrine (§27, the scope registry): **split the kernel from the bylaws.**

- **KERNEL invariants — unvotable:** `conservation`, `no-minting`, `no-money-out`, `budget-ceiling`,
  `re-verify-to-earn`. A proposal that touches one is **refused no matter the vote — even at 100% support.**
  Governance cannot vote away conservation, and **it cannot vote the money rail open** (`no-money-out` is a
  kernel invariant). The registry cannot relax the kernel.
- **BYLAWS — votable:** `defaultCeiling`, `bountyMin`, `quorum`, `passThreshold`. Forkable parameters the
  mesh can change by a contribution-weighted vote.

Votes are weighted by **contribution** (units earned by verified work — from kcc-mesh), not one-per-identity.
So forking fresh identities grants **no voting power** (a fresh fork has zero contribution) — **anti-Sybil by
construction.** Quorum and threshold are integer percents, so every tally is exact.

## The law (`kernel.mjs`)

- `classifyProposal(proposal)` — a proposal targeting a kernel invariant is `kind: 'kernel'`, `votable: false`; a known bylaw is `votable: true`; anything else is refused.
- `tally(electorate, votes, bylaws)` — contribution-weighted: a non-member carries no weight, a double-vote is refused, quorum and threshold are exact integer-percent comparisons.
- `enact(bylaws, proposal, votes, electorate)` — the whole decision: `REFUSED_KERNEL` / `INVALID_VALUE` / `NO_QUORUM` / `FAILED` / `ENACTED`. Only `ENACTED` changes the bylaws; the kernel is never touched.

Pure and total: the kernel never throws on garbage; it returns `{ ok: false, why }`.

## Composes the estate

- [kcc-mesh](https://github.com/sjgant80-hub/kcc-mesh) — the contribution electorate (weight = units earned by verified work).
- [the-wallet](https://github.com/sjgant80-hub/the-wallet) — node identity.
- [mesh-self](https://github.com/sjgant80-hub/mesh-self) — sovereign nodes.

The money rail stays gated behind counsel — and now, structurally, **it cannot even be voted open.** This is
sididy's named next fold on kcc-mesh (a governance layer for democratic rule-updates), built.

## Proof of play

- **Mutation-gated CLEAN 25/25** — `node tools/witness.mjs mutate kernel.mjs --timeout 30000 --cap 500 --test node --test kernel.test.mjs`
- **The live page IS the gated kernel** — `make-page.mjs` injects `kernel.mjs` verbatim; CI regenerates and `git diff --exit-code`s.
- Run the tests: `node --test kernel.test.mjs`

MIT.
