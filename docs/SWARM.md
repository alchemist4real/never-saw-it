# House rules for everyone working in this repo

Read `docs/DESIGN.md`, `src/contracts.ts`, `src/sim/types.ts` first. They are the spec.

- **Stay in your lane.** Only create/edit files in the paths you own. `src/sim`, `src/contracts.ts`, `src/app`, `package.json`,
  `vite.config.ts` belong to the lead. Need a change there? Finish everything else, then say so in your final report (or message `main` if truly blocked).
- **Do not run git commit / push / stash / checkout.** The lead commits. Other people's half-finished files will be in the tree: ignore their type errors.
- **No new npm dependencies** unless your brief allows it.
- **Lazy by default.** three.js, audio, net, each screen, each fighter mesh: own chunk behind dynamic `import()`. Nothing heavy at module top level of an entry.
- **Shared machine: 4 cores, no GPU, ~8 people.** WebGL is SwiftShader. Screenshot at small sizes (e.g. 640x360 / 390x844, deviceScaleFactor 1), close browsers,
  kill only servers you started, use your own port. Playwright: `NODE_PATH=$(npm root -g)`, `require('playwright')`, launch args
  `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`. Put shots in `.shots/<yourname>/` and LOOK at them with Read.
- **The visual law**: greyscale world; red `#ff2b1c` / blue `#1f5bff` appear only as belief.
- **Performance target**: 60 fps on a mid-range Android phone in a WebView. No per-frame allocation in hot paths, few draw calls, DPR capped.
- **Taste**: this has to survive a boxing fan and a designer. Look at your output, be harsh, iterate until you would post it. Real boxing form
  (chin down, hands home, hips turning, weight transfer).
- Copy: plain, dry, ringside voice. Short. No emoji, no exclamation marks, no em dashes.
- Comments explain why, sparingly. Types strict, no `any` where avoidable.
- Final report: under 250 words. What exists, exported API, what you verified and how, known problems, requests for the lead. Honest about anything not verified.
- **LANDSCAPE ONLY.** See "Orientation" in DESIGN.md. Check 844x390, 667x375, 1180x820 and 1440x900. Ignore any portrait layout asks in your brief.
