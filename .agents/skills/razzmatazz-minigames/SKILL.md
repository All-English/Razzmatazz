---
name: razzmatazz-minigames
description: >-
  Create, design, build, vibe-code, modify, debug, test, or graduate Razzmatazz
  classroom mini-games (Versus intermissions, persistent multi-round games,
  Class Sprint games, Practice Mode live projector widgets, or anything inside
  packages/minigames/). Trigger whenever the user asks to add or update a game
  or mini-game in Razzmatazz.
---

# Razzmatazz Mini-Game Workflow

Every Razzmatazz mini-game is an isolated plugin folder under
`packages/minigames/src/games/<kebab-id>/` that rides the existing Socket.IO
bridge (`minigame:event`, `minigame:playerAction`, `minigame:hostAction`) and
ships inside the single Docker container.

This skill is the concise checklist. Keep full API signatures and starter
templates in `MINIGAME_SDK.md` — do not duplicate them here.

## Step 1: Read the SDK & Reference Template First

Before writing any code:
1. Read `MINIGAME_SDK.md`:
   - Sections 1–3 (overview, folder layout, SDK types & lifecycle)
   - The matching starter in Section 4 (choice/tap, 20 Hz Canvas arcade, team/co-op, or Practice widget)
   - Sections 4.5–4.8 (`drawAvatar`, projector-only music & SFX, Nano Banana artwork / no-emoji rule, and full-screen `PlayerView` & touch-anywhere controls)
   - Section 5 (build & runtime guardrails)
2. Inspect `packages/minigames/src/games/_template/` (`manifest.ts`, `server.ts`, `client.tsx`) for exact repo conventions.

## Step 2: Follow Razzmatazz Classroom Design Rules

- **Equal-footing rule (non-negotiable):** Quiz points, accuracy, and speed
  NEVER grant extra speed, ammo, damage, head starts, or extra blocks/pieces
  inside a mini-game. In **Persistent Builder** games, completing the quiz
  phase unlocks the round and **every student receives the exact same fixed
  allotment per round** (e.g., 5 blocks or 3 puzzle pieces). Quiz stats and
  mini-game awards are celebrated separately.
- **Choose the right archetype & round pacing:**
  - **Escalating Campaign** (`kind: "persistent"`, **~45s/visit** — Robot
    Run style): 1 escalating round or 2 quick ~20–22s heats per quiz cycle,
    scaling smoothly across **Rounds 1–6** via `ctx.roundNumber` (e.g., R1
    Warmup → R6 Finale) so 3/5/7/10m soft timers build steadily. For **Round
    7+**, hold at **Tier 6 max difficulty** with fresh map, layout, hazard
    pattern, or obstacle variations (tracking recent picks in `sessionState` to
    avoid back-to-back repeats). Keep cumulative state in `sessionState`.
  - **Persistent Builder** (`kind: "persistent"`, **15–30s/visit**, up to ~45s
    safety timer — Tallest Tower / Chill Art style): every student receives the
    exact same fixed allotment per round to add onto their persistent tower or
    shared class mural stored in `sessionState`.
  - **Quick Arcade** (`kind: "intermission"`, **45–60s/visit** — Party Mix
    style): fresh standalone round each visit (`partyMixEligible: true` by
    default). Shows the quick round-winner `MINIGAME_SUMMARY` after each round.
  - **Mid-game vs. final winners:** Live classroom sessions automatically skip
    `MINIGAME_SUMMARY` for `kind: "persistent"` games (advancing directly to
    the next question/sprint mid-session, or directly to the final Award
    Ceremony at session end; Sandbox still displays round summaries). For
    persistent games, hold a brief 2–3s in-canvas wrap beat before calling
    `ctx.endRound({ awards: [], playerStats })`, and return all final winners
    & badges from `getSessionAwards(sessionState, players)`. Avoid cramming 3–5
    heats/turns into one 80–95s `intermission` when ~45s persistent rounds fit
    better. (Race mode is a standalone speed-quiz mode without mini-games.)
- **Use the built-in player avatar system:** Every `MinigamePlayer` carries
  `avatar` and `accessory`.
  - **Moving HTML5 Canvas games** (e.g., side-scrollers, runners, arenas):
    import `drawAvatar` and `preloadAvatarAssets` from
    `../../sdk/client-types` (never from `server.ts`!), call
    `preloadAvatarAssets(...)` on mount, and render players with `drawAvatar()`
    so they show their chosen Nano Banana head, accessory, and chunky animated
    limbs (`run`, `jump`, `duck`, `stumble`, `celebrate`, `idle`).
  - **Static HTML/React UI:** do not draw stick arms/legs; keep static UI
    portraits head + accessory only.
- **No emojis — use Nano Banana artwork:** NEVER use Unicode emojis in
  mini-game UI, Canvas art, buttons, HUD, banners, props, or effects. Generate
  needed game art, props, badges, and custom icons via the built-in
  `image-generator` subagent first, and automatically fall back to the
  `gemini-api` CLI (`gemini-api-cli` skill) whenever `image-generator` hits
  quota/capacity limits or stops working (e.g., HTTP 429/503/unavailable)
  without waiting for user permission. Default props/icons sitting right next to avatars to the chunky
  cel-shaded `#1E293B`-outlined style of `packages/common/src/avatars/prompts.json`,
  while giving each game freedom to use its own cohesive theme for worlds and
  backgrounds (e.g., retro sci-fi lab, storybook island, chunky pixel arcade) as
  long as avatars stay high-contrast and readable with no photorealistic or busy
  clutter behind them (see Section 4.7 of `MINIGAME_SDK.md`). Cut out isolated
  sprites from `#F1F5F9` to compact transparent PNGs in
  `packages/web/public/images/<game-id>/` and visually inspect with
  `read_file`. Use `lucide-react` or crisp SVG only for simple utility controls
  (mute, close, arrows). Use `"/images/<game-id>/<badge>.png"` for `award.icon`
  (rendered via `AwardBadgeIcon`), and keep `manifest.icon` empty `""` rather
  than emojis or raw image paths (native `<select>` options render it as text).
- **Projector + Student Device split:**
  - `HostView`: designed for a classroom projector (high contrast, large HUD,
    readable from the back of the room). `MinigameHost` provides
    `min-h-0 w-full max-w-[1680px] flex-1` (`px-3 pt-0 pb-3 sm:px-5`), so
    arena/canvas `HostView`s should expand to fill
    `flex h-full min-h-0 w-full flex-1 flex-col` without cramped
    `max-w-5xl` / `max-w-6xl` wrapper caps or vertical scrolling (keep inner
    max-widths only on pure text/card panels if stretching hurts readability).
  - `PlayerView`: designed primarily for **tablets in landscape orientation**
    (4:3 / wide touch layout, minimal text, scroll-safe / `touch-action`
    friendly, while remaining responsive on phones). Enforce the rules from
    Section 4.8 of `MINIGAME_SDK.md`:
    - **Full-screen edge-to-edge:** fill `h-full min-h-0 w-full flex-1` with
      an opaque background/canvas — NEVER wrap the root in a centered
      `max-w-*` card, outer `rounded-*`, outer `border`, or margin that lets
      the Razzmatazz background peek through.
    - **Canonical touch-anywhere joystick:** if a game needs a virtual
      joystick, thumbstick, or directional drag, **always** import
      `useVirtualThumbstick` and `VirtualThumbstickOverlay` from
      `../../sdk/client-types` (never hand-roll a custom stick). It renders a
      translucent circular joystick (frosted white outer ring with 4 triangles,
      recessed dark socket, purple knob) that sits at bottom-center when idle,
      disappears there and anchors at the first touch point while dragging
      with the same translucency, and returns to bottom-center on release —
      identical across all games. Keep `event.stopPropagation()` on secondary
      overlay buttons so they do not hijack movement.
    - **Tap-anywhere instead of single-purpose buttons:** if a game only needs
      a single tap/click/hold action, bind `onPointerDown` across the entire
      play surface (with `Space`/`Enter` desktop fallback) rather than drawing
      a dedicated click button — only use visible buttons when they serve a
      real distinct purpose (multiple choices, lanes, ingredients, or
      secondary actions).
    - **Full-map camera zoom (map/arena games):** when players run around a
      map (like `floor-is-lava` or `crown-chase`), fit and center the entire
      map on screen whenever the viewport allows a readable scale (e.g., on
      landscape tablets); only zoom in and follow the player (clamped to map
      bounds) on smaller screens where showing the whole map would make avatars
      too small to read.
    - **Projector mini-tutorial & touch-first variety:** define
      `manifest.tutorial` with as many slides as needed (typically 2–4, max
      4), each with a one-sentence `text` explanation and a **real 16:9
      in-game screenshot** captured from `/manager/sandbox` (`960×540`
      compressed `.webp` or `.jpg`, target ≤ 150 KB each, optionally with
      clean callout arrows/rings) under `packages/web/public/images/<game-id>/`
      — never use AI-generated illustrations for gameplay mechanics (only an
      optional Slide 1 pure theme/story opener may use generated art). Shown
      automatically on the projector before Round 1 with Previous / Next /
      Start Game / Skip tutorial. Consider swipe, flick, drag-target, or
      whole-screen one-tap before defaulting to a joystick.
    - **Classroom forgiveness & sharp Retina Canvas:** add ~100–150 ms input
      buffering, brief coyote time, and generous player-favoring hitboxes for
      tablets over classroom Wi-Fi. Size Canvas backing stores by
      `Math.min(window.devicePixelRatio || 1, 2)` and call
      `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)` so visuals stay crisp on iPads
      and projectors without bogging down older tablets.
- **Host-owned soft session timer:** The lobby handles overall session time
  limits (`Unlimited / 3m / 5m / 7m / 10m`) for both Versus and Practice modes
  and wraps up after the active round ends. Only manage your game's per-round
  duration (`ctx.setTimer` → `ctx.endRound`); do not add a separate session
  timer or hard-coded total round cap.
- **Shared avatar outfit closet & custom outfits:** Canvas games use
  `drawAvatar()` with core outfits (`"casual"`, `"spacesuit"`, `"sporty"`),
  shared closet presets from `packages/minigames/src/sdk/outfits.ts`
  (`SHARED_OUTFITS`: `"chef"`, `"miner"`, `"explorer"`, `"knight"`, `"hero"`,
  `"pirate"`), or inline `customOutfit` definitions (`base`, `torsoStyle`,
  `colors`, and `render: { behindBody, torsoOverlay, inFront }` hooks). Add
  new reusable themes to `sdk/outfits.ts` so other games can share them; use
  `showLimbs: false` for vehicle-mounted sprites.
- **Per-game lobby settings (optional):** Declare `settings` (`select`,
  `boolean`, or `number` fields) on `manifest.ts` to have the lobby
  automatically render controls when that game is chosen directly (Party Mix
  uses defaults). Read sanitized values via `ctx.settings` on the server.
- **Projector-only music & SFX (optional):** Put assets in
  `packages/web/public/sounds/<game-id>/` (`bgm.mp3` + short SFX,
  loudness-normalized & compact with `ffmpeg`, using `acrossfade` for seamless
  BGM loops since VitePWA precaches `**/*.mp3`). Play audio **only** in
  `HostView` via native `HTMLAudioElement` synced with
  `localStorage["razzia_audio_settings"]` + a HUD mute toggle (keep
  `PlayerView` silent; in `PracticeHostView`, avoid looping BGM since
  `PracticeDashboard` already plays music). Briefly duck BGM (~8–10 dB for
  ~0.2 s) on major alerts/wins, cap simultaneous copies of the same SFX, and
  prioritize warnings/fanfares over minor ticks. Generate BGM via Suno or
  Gemini API music generation (`gemini-api-cli` skill) and SFX via ElevenLabs
  (`sound-effects` skill), confirming with the user before spending paid
  credits if not already approved.
- **Start in Sandbox mode:** Set `devOnly: true` and `minPlayers: 1` (unless
  the user explicitly asks to publish live immediately) so the teacher can test
  solo or with bots in `/manager/sandbox` before flipping `devOnly` to `false`.
- **Zero extra npm packages** by default (`pnpm-workspace.yaml` enforces
  `minimumReleaseAge` and `blockExoticSubdeps`). Stick to TypeScript, React 19,
  Tailwind CSS, and HTML5 Canvas.

## Step 3: Create Plugin Folder & Register in Both Registries

1. Create `packages/minigames/src/games/<kebab-id>/`:
   - `manifest.ts` — metadata (`id`, `name`, `description`, `icon`, `kind`, `supportsVersus`, `supportsPractice`, `minPlayers`, `defaultDurationSec`, optional `partyMixEligible` defaulting to `kind === "intermission"`, optional `tutorial` up to 4 projector slides, `devOnly`)
   - `server.ts` — pure Node/TypeScript game logic (`MinigameServerPlugin`)
   - `client.tsx` — React views (`HostView`, `PlayerView`, optional `PracticeHostView`)
   - Optional pure-TS helper modules and `*.test.ts` server unit tests
2. Register the plugin in **both** registries:
   - `packages/minigames/src/server-registry.ts` using `eraseServerPlugin(...)`
   - `packages/minigames/src/client-registry.ts`
3. Keep `manifest.id` identical across `manifest.ts`, `server.ts`, and `client.tsx`.
4. Do NOT add custom Socket.IO events to `packages/common` or `packages/socket`
   — use `ctx.emitToHost`, `ctx.emitToPlayer`, `ctx.broadcast`, and
   `playerAction` / `hostAction`.
5. If you ever modify shared UI strings outside the plugin folder, update all
   7 locales (`en`, `de`, `es`, `fr`, `it`, `ja`, `ko`) and run
   `pnpm check-locales`.

## Step 4: Hard Technical Guardrails

- **Strict Node vs. Browser split:** NEVER import React, `.tsx`,
  `client-registry.ts`, `avatar-canvas.ts`, or `thumbstick.tsx` from
  `server.ts` or `server-registry.ts`. `@razzia/socket` bundles with esbuild
  for Node.
- **Managed timers only:** NEVER call raw `setInterval` or `setTimeout` inside
  `server.ts`. Always use `ctx.startLoop`, `ctx.setTimer`, and `ctx.setTimeout`
  so timers clean up cleanly on end, skip, or sandbox reset.
- **Guaranteed termination:** Every Versus mini-game must call
  `ctx.endRound(...)` from a `ctx.setTimer(...)` callback or win condition so
  students can never get stuck on `MINIGAME_ACTIVE`.
- **Validate & clamp `action.payload`:** Treat payloads from student devices
  as untrusted `unknown`. Check field types with `typeof` and clamp numbers.
- **Reconnect safety:** Implement `onPlayerReconnect` (send snapshot to
  `player.id`) and `onHostReconnect` (send snapshot via `ctx.emitToHost`).
- **Performance guardrails (20 Hz server & 60 fps Canvas):**
  - Never call `emitFrame(ctx)` inside `onPlayerAction` when the game runs a
    `ctx.startLoop(...)` frame loop; send tiny targeted feedback (`hitResult`,
    `sliceFx`, `player-state`) and let the loop coalesce full room frames.
  - Snapshot `const { players } = ctx` once per tick (never inside inner loops)
    and use an advancing cursor index for chronological arrays (notes,
    obstacles, waves).
  - Never call React `setFrame(payload)` on every 20 Hz frame; use
    `useThrottledFrame` from `../../sdk/client-types` (immediate `onFrame` ref
    update for 60 fps Canvas, 250 ms throttled React HUD state).
  - Cache static Canvas backgrounds (floors, tile walls, vignettes, tank
    frames) onto offscreen `<canvas>` elements, batch grid/tile lines into one
    `beginPath()` + `stroke()`, avoid per-entity `ctx.shadowBlur` in 60 fps
    loops, and hoist `Intl.Collator` / cache derived layouts per
    `(snapshot, players)`.
  - Pass padded camera `cullBounds` when zooming `PlayerView` on maps, and cap
    crowded `HostView` avatar draws with a `+{N}` overflow badge.
  - Never hand-roll dual `onPointerMove` + `window` drag listeners (always use
    `useVirtualThumbstick`).
- **Strict TypeScript & `.oxlintrc.json` rules:**
  - `verbatimModuleSyntax` (`import type` for type-only imports)
  - `erasableSyntaxOnly` (no `enum` or constructor parameter properties)
  - `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`
  - Double quotes, no semicolons, Unix line endings
  - `max-params: 3`, `max-nested-callbacks: 3`
  - No `any`, no `!` non-null assertions, no `i++` (use `i += 1`)
  - Braces `{}` on all `if`/`for` bodies, prefer `??` over `||`
  - Comments on their own line above code, starting with a capital letter

## Step 5: Verify & Sandbox Handoff

1. Add Vitest unit tests (`packages/minigames/src/games/<id>/server.test.ts`)
   covering state init, payload validation/clamping, scoring/win conditions,
   multi-round persistence (for `kind: "persistent"`), and a fast headless
   full-round simulation with 3 bot archetypes (`random` to catch crashes/dead
   ends, `greedy` to expose exploits/runaway scores, `careful` to prove
   winnability).
2. Run verification from the repo root:
   ```bash
   pnpm exec oxlint packages/minigames/src/games/<id> packages/minigames/src/server-registry.ts packages/minigames/src/client-registry.ts
   pnpm -r --parallel run types
   pnpm test
   pnpm build
   ```
   (Root `pnpm lint` currently has pre-existing errors in untouched legacy
   files, so check 0 warnings/errors on all touched files. Run
   `pnpm check-locales` too if any locale JSON changed. `pnpm build` must pass
   for both `@razzia/web` Vite and `@razzia/socket/dist/index.cjs` esbuild.)
3. Point the user to `/manager/sandbox` to test:
   - Spawn 4–8 bots and inspect `HostView` + `PlayerView` side by side
   - Multi-round persistence & **Reset Session** (if `kind: "persistent"`)
   - Practice answer simulation (if `supportsPractice: true`)
   - **Preview Awards** layout and tie handling
   - Real tablet/phone join via the Sandbox PIN/QR code (and check the landscape tablet preview in Sandbox)
   - **Post-Build Blind Polish Loop (runs while `devOnly: true`):** after the
     initial build passes tests, keep `devOnly: true` and follow Section 6 of
     `MINIGAME_SDK.md` — capture live `/manager/sandbox` `HostView` +
     landscape-tablet `PlayerView` screenshots (4–6 bots), run up to 3 Review →
     Fix → Verify cycles with fresh, strictly-blind read-only subagents (never
     share cycle number, prior scores, fix lists, or the `>= 9/10` target),
     always apply fixes for `< 9` categories (including after Cycle 3), run one
     final blind re-score pass, and stop the dev server cleanly afterward. Only
     flip `devOnly: false` when the user asks to graduate the game.
   - Performance guardrails check: confirm the Event Log does not spam full `"frame"` packets on every player tap, Canvas/HUD stays smooth with bots (`useThrottledFrame` throttling React state, static backdrops cached, zoomed cameras culled)
   Once verified, flip `devOnly: true` to `false` (or remove it) and rebuild.
4. **Repo hygiene:** Never stage or commit the pre-existing untracked
   `skills.md` file at repo root. Only run `./deploy.sh` (HTPC deploy) or
   `git push` when the user explicitly asks.
