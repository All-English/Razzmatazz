---
name: razzmatazz-avatars
description: >-
  Generate, cut out, inspect, and register new built-in player character avatars
  for Razzmatazz using Nano Banana so the entire roster stays stylistically
  consistent and avoids duplicate character concepts. Trigger whenever the user
  asks to create, add, expand, replace, or audit Razzmatazz player characters or
  avatars.
---

# Razzmatazz Character Avatar Workflow

All Razzmatazz avatars are **built-in Nano Banana illustrated PNG cutouts** stored in
`packages/web/public/avatars/<id>.png`, tracked in `packages/common/src/avatars/prompts.json`,
and registered in `packages/common/src/avatars/catalog.ts`.

Never add external stock packs or ad-hoc emojis. Keeping every avatar generated
with the single locked style prompt keeps the whole classroom roster cohesive.

## Step 1: Audit Existing & Planned Characters FIRST

Read `packages/common/src/avatars/prompts.json` before generating anything:
- Check `characters` (already live) and `plannedCharacters` (queued, if any).
- Make sure your new character `id`, species, silhouette, and color palette do
  not accidentally duplicate an existing character (unless the user explicitly
  asks for a variant).
- If generating characters from `plannedCharacters`, reuse their exact
  `subjectPrompt` and move them into `characters` once saved.

## Step 2: Generate the Raw Image with Nano Banana

Use the `image-generator` subagent with the **EXACT `stylePrompt`** copied verbatim
from `packages/common/src/avatars/prompts.json`, followed by:

```text
Subject — "<Name>" (<Category>):
<1-3 sentences describing a cheerful, quirky, classroom-friendly HEAD ONLY mascot.
Specify distinct colors, eyes, mouth, and silhouette features. End with: "NOT scary.">
```

Tips:
- Always default to the built-in `image-generator` subagent (zero API billing).
- **NEVER call `gemini-api` without explicit user permission.** If `image-generator` returns `HTTP 503 UNAVAILABLE`, stop, save any ungenerated prompts under `plannedCharacters` in `prompts.json`, and ask the user whether they want to wait or explicitly authorize a `gemini-api` run.
- Generate **1 character at a time** (or a single 2×2 grid sheet on solid `#F1F5F9`
  with NO dividers/borders if capacity allows) to avoid hitting HTTP 503 capacity limits.
- Never include arms, legs, necks, bodies, text, or frames — Razzmatazz adds
  animated limbs and Kahoot-style accessories procedurally around the head box.

## Step 3: Cut Out the Background to a 256×256 Transparent PNG

Run the bundled Pillow cutout script (strips the solid `#F1F5F9` backdrop and
JPEG ringing halo without erasing interior white eyes or teeth):

```bash
python3 .agents/skills/razzmatazz-avatars/scripts/process_avatar.py \
  <raw_image_path> \
  packages/web/public/avatars/<id>.png
```

## Step 4: Visually Inspect the Cutout

Always open `packages/web/public/avatars/<id>.png` (ideally composited on a dark
`#1E293B` background and a checkerboard) using `read_file` to verify:
- Zero grey halo around the dark-navy `#1E293B` outline
- Interior whites (eyes, teeth, cream fur) are completely intact
- Character head is centered with ~10% breathing margin
- Matches the classroom-friendly style (not scary, zero text, no limbs)

## Step 5: Register in Both Source-of-Truth Files

1. **`packages/common/src/avatars/catalog.ts`** — add an entry to `BUILTIN_AVATARS`:
   ```ts
   {
     id: "<id>",
     name: "<Display Name>",
     category: "alien" | "odd" | "classic",
     imageUrl: "/avatars/<id>.png",
     bodyColor: "#HEX",   // matches primary head color (used for procedural limbs)
     accentColor: "#HEX", // matches hands/feet tip color
     anchors: {           // calibrated 0..128 head-box coordinates for accessories
       top: { x: 64, y: 32, scaleX: 1 },
       eyes: { x: 64, y: 59, scaleX: 1, scaleY: 1 },
       lower: { x: 64, y: 80, scaleX: 1 },
       chin: { x: 64, y: 106, scaleX: 1 },
       sides: { x: 64, y: 66, scaleX: 1, scaleY: 1 },
     },
   },
   ```
   (Only register IDs whose `.png` actually exists on disk! Calibrate `anchors`
   in `0..128` head-box space so hats, glasses, mustaches, bowties, and
   headphones sit cleanly on the character's head and face.)
2. **`packages/common/src/avatars/prompts.json`** — add the matching entry to
   `characters` with the exact `subjectPrompt` and `createdAt` date (`YYYY-MM-DD`).

## Step 6: Verify

```bash
pnpm test packages/common/src/avatars/catalog.test.ts
pnpm -r --parallel run types
pnpm build
```

All tests must confirm:
- Unique IDs across `BUILTIN_AVATARS` and `prompts.json`
- Every `BUILTIN_AVATARS` entry has a matching `prompts.json` record AND an
  existing `.png` file in `packages/web/public/avatars/`
- Zero regressions across the web and socket builds.
