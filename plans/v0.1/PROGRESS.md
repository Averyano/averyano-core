# v0.1 program: progress ledger

STATUS: RUNNING

## Next
A5 Router core (matching, queue, pipelines, null adapter) inside App

## Done
- A1 Tooling: 0.1.0-dev package (ESM, exports, no deps), vitest 5 + happy-dom 21, old src/dist removed.
- A2 Emitter: on→off, once, off, emit over a copy, listenerCount, clear (9 tests).
- A3 Component: query on mount (0.0.x selector rules, nested keys fixed), lifecycle mount/destroy idempotent + remountable, static vs dynamic children, listen/onCleanup/$on/$once/$emit auto-cleaned, walk (37 tests).
- A4 App: raf or custom ticker (gsap.ticker-shaped), delta clamped [0,maxDelta], update walk (persistent then page), coalesced/debounced resize, add/remove, destroy; Page base with async show/hide/onRoute (49 tests).

## Decisions (taken without the user)
- 2026-12-11 Branches: `v0.1` in @avery (from master c6daef1), `framework` in the portfolio (from master 5fb06da).
- 2026-12-11 npm copy `../averyano-core` deleted (identical to @avery/src).
- 2026-12-11 Old modules (Loader, CustomRouter, GlobalHandler, GlobalAnalytics, Preloader, image hover, webp/idle utils) removed from v0.1; extras may return in Phase E.
- 2026-12-11 Framework CLAUDE.md (untracked user file) gets rewritten for v0.1 and committed.

## Awaiting user
(none)

## Log
- 2026-12-11 Program started; plan, rules, ledger written.
- 2026-12-11 A1 done (bun run test green).
- 2026-12-11 A2 done.
- 2026-12-11 A3 done.
- 2026-12-11 A4 done.
