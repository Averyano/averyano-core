# v0.1 program: progress ledger

STATUS: DONE

## Next
(none: program done; remaining items are in Awaiting user)

## Done
- A1 Tooling: 0.1.0-dev package (ESM, exports, no deps), vitest 5 + happy-dom 21, old src/dist removed.
- A2 Emitter: on→off, once, off, emit over a copy, listenerCount, clear (9 tests).
- A3 Component: query on mount (0.0.x selector rules, nested keys fixed), lifecycle mount/destroy idempotent + remountable, static vs dynamic children, listen/onCleanup/$on/$once/$emit auto-cleaned, walk (37 tests).
- A4 App: raf or custom ticker (gsap.ticker-shaped), delta clamped [0,maxDelta], update walk (persistent then page), coalesced/debounced resize, add/remove, destroy; Page base with async show/hide/onRoute (49 tests).
- A5 Router core: compiled patterns (:p, :p?, *, multi-path, trailing slash, decode, other origin → null), locales strip/localize, serialized queue (latest waiting wins, superseded resolves), pipelines initial / other page (load ∥ leave → commit → enter) / same page (commit → onRoute) / hash / same, reuse rule (route.reuse ?? adapter.reuse ?? !adapter.load), lazy pages, title, fail + error paths, staticRouter default (71 tests).
- A6 historyRouter: one delegated click listener, link rules (modifiers, target, download, rel=external, other origin, non-http, same-page hash, data-router-ignore, selector option), data-router-history=replace, popstate with back/forward from a history.state index, URL kept in step when popstate lands mid-navigation, hash scroll, scroll:'top' (96 tests).
- B1 fetchRouter: fetch (Accept html, same-origin creds), LRU cache + hover/touch prefetch, redirect keeps final URL, container swap + wrapper data-page + ctx.template, head swap (title, description, robots, theme-color, og, twitter, canonical, hreflang, html lang/dir), manual scroll restoration saved in history.state, top/hash scroll, fail → location.assign (popstate → reload), NavigationError (111 tests).
- Review A (reviewer agent, 4 bugs + 9 risks, all fixed with regression tests): queue marked running before the task starts (beforeLeave → app.go no longer runs two navigations), try/finally unlock + error hook guarded, replace option, page resolved alongside load (lazy chunk failure → fail, not blank page), destroy aborts in-flight navigation, navigate after destroy cancelled, initial notfound event, href="#" left to browser, popstate onto stateless entries keeps index, emit skips listeners removed mid-emit, listen/onCleanup after destroy, $on off drops its cleanup, App destroy is final, encoded static segments, missing root → null elements (123 tests).
- B2 examples/site (vite MPA, clean URLs in dev + preview): fetchRouter site (home/about/cases with WAAPI fade pages, persistent canvas Orb) + /states historyRouter demo (onRoute WAAPI moves, deep links). B3 scripts/check/site.mjs (bun run check; playwright-core + system Chrome against vite preview): 26/26 twice — persistent update loop, head swap, no document reload, scroll top/restore, hash target, fresh page instances without duplicate listeners, back mid-transition consistent, rapid clicks, cmd-click new tab, 60 navigations add no window/document/bus listeners (CDP), deep links, states onRoute/back/spam, data-router-ignore full load, 0 console errors.
- B4 examples/adapters/barba.js (externally driven adapter; not exercised by checks), README (full API, adapters, contract, vue-router sketch, 0.0.x migration table), CLAUDE.md rewritten for v0.1, CHANGELOG 0.1.0 entry.
- Review B (reviewer agent, 3 bugs + 7 risks, fixed with tests): scroll saved while scrolling (debounced) and on beforeLeave; cross-origin redirect → full load; redirect re-matched (other page → full load, same page → route follows); popstate aborts an in-flight navigation before it commits (no corrupted entries); native hash entries count as new entries (index+1); cache validates the container before storing + maxAge (5 min default); hash-only back restores scroll; data-page set on first page and cleared when a page has no template; barba example falls back to Barba-free full loads for unmatched URLs. Framework: resize sync option (133 unit, 26/26 browser).
- C1+C2 portfolio on @averyano/core: main.js → config/viewport/theme/settings/view/frame/peek/input/cursor/resume/dom/util + gl/* + components (Stage, Cursor, Input, Chrome, Render) on App (maxDelta 0.05, resize sync). Cause of peek flakiness: renderer.render ran before the cursor update; Render component last fixes it (peek 42/42 ×3). swipe 22/22, switch 70/70, gui 31/33 (= baseline), perf 0 slow frames, orient r 0.999, smoke 0 errors. Portfolio CLAUDE.md code map.
- Review C (reviewer agent: 0 bugs, 2 risks): first frame delta now counts from start (framework fix + test); loop-keeps-running-after-error documented as intended. D1 /projects/:id: ProjectsPage + showProject promises (router waits), goProject for every input path, deep link openNow, unknown id → /projects, titles; dev/preview rewrite; routes.mjs 20/20. D2/D3 build writes dist/projects/<id>.html (title/description/og:url), wrangler dev curl matrix + routes-dist.mjs 7/7; regression peek 42/42, swipe 22/22, switch 70/70, gui 31/33; docs (portfolio CLAUDE.md Routes + Verifying, README URLs).
- Review D (reviewer agent: 4 risks, fixed): off-screen cover snap on Back, escaped build titles, preview serves real project files, dev rewrite any id, unknown-id guard (routes 21/21). E: extras/preloader (no gsap, 137 unit tests), image hover left as site code, prepublishOnly test gate, npm pack 15 files / 16 kB; framework browser checks 26/26.

## Decisions (taken without the user)
- 2026-12-11 Branches: `v0.1` in @avery (from master c6daef1), `framework` in the portfolio (from master 5fb06da).
- 2026-12-11 npm copy `../averyano-core` deleted (identical to @avery/src).
- 2026-12-11 Old modules (Loader, CustomRouter, GlobalHandler, GlobalAnalytics, Preloader, image hover, webp/idle utils) removed from v0.1; extras may return in Phase E.
- 2026-12-11 Framework CLAUDE.md (untracked user file) gets rewritten for v0.1 and committed.
- 2026-12-11 Reuse rule: same page ref keeps the instance (onRoute) when the adapter doesn't load documents; fetch-style adapters remount unless route.reuse: true.
- 2026-12-11 Page template is set before mount: route.name, else the adapter's ctx.template (fetch: data-template of the swapped container), else the page element's data-template.
- 2026-12-11 Component lifecycle keeps declared children mounting before the parent's create(); PLAN.md updated (reviewer flagged the mismatch).
- 2026-12-11 Portfolio links the framework with bun link (package.json "link:@averyano/core"); switch to the npm version once 0.1.0 is published.
- 2026-12-11 Portfolio module state uses ES live bindings owned by one module each (no central store), so the old function names and logic stay as they were.
- 2026-12-11 Image hover effect not ported into the core: site-specific (gsap + ScrollTrigger), averyano-website keeps its own copy.

## Awaiting user
- Barba adapter is an untested example (no @barba/core installed); verify before relying on it.
- Portfolio depends on @averyano/core via bun link (machine-local). Publish 0.1.0 to npm (your call) and replace with a version range before building elsewhere (Workers Builds).
- Back / Forward between two projects plays the forward switch animation (no reverse yet); every Next pushes a history entry. Keep, or reverse on back / replace instead of push?

## Log
- 2026-12-11 Program started; plan, rules, ledger written.
- 2026-12-11 A1 done (bun run test green).
- 2026-12-11 A2 done.
- 2026-12-11 A3 done.
- 2026-12-11 A4 done.
- 2026-12-11 A5 done.
- 2026-12-11 A6 done.
- 2026-12-11 B1 done.
- 2026-12-11 Review A done.
- 2026-12-11 B2+B3 done.
- 2026-12-11 B4 done.
- 2026-12-11 Review B done; portfolio baseline checks: peek 42/42, switch 70/70, swipe 21/22 (landscape short flick), gui 31/33 (row box/gutter expect old frame defaults).
- 2026-12-11 C2 WIP committed on framework branch: main.js split into modules + Stage/Cursor/Input/Chrome components on App; build ok, smoke 0 errors, swipe 22/22, switch 70/70, gui 31/33 (= baseline), peek flaky. Usage limit reached here.
- 2026-12-11 C2 done (portfolio c8722d5).
- 2026-12-11 D1-D3 done (portfolio 19974a0, 94b6155).
- 2026-12-11 Review D + E done.
- 2026-12-11 Program done: final perf on routed dist 0 frames > 20ms, 0 long tasks. Resume cron deleted.
