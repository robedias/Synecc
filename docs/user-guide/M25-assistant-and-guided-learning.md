<!-- GENERATED:START (from synecc-catalog.json; do not edit inside) -->
# M25 Assistant and guided learning

Teach SyNECC inside SyNECC: guided walk-throughs on the real screens, video tutorials recorded from the same scripts, and an assistant that offers them when someone struggles.

*Phase P3 · Priority MVP*

## What you can do

- **Guided walk-throughs** (Built): Administration > Help > Learn SyNECC, or F1 on any screen, then Show me. Esc stops a walk-through.
- **Video tutorials** (Built): Learn SyNECC > Watch. Rebuild the videos after screen changes with pnpm run tutorials:record (Dev web app running).
- **Assistant** (Built): The assistant appears at the bottom right when something seems hard. Turn it off in the profile menu (person icon) > Assistant suggestions.

## Where the data comes from

- **Documentation and help**: Tours and videos appear in the help drawer (F1) and the Help centre.
- **Platform shell and experience**: Stable data-tour targets on the shell, grid and drawer.

## Before you start

- Help and guides (M20)

## Terms

Tour script (single source for walk-through and video), Friction signals (repeated clicks, empty searches, abandoned records, hesitation), Captions (WebVTT).
<!-- GENERATED:END -->

## How-to

### Follow a walk-through (M25.1)

1. Press **F1** on any screen and pick **Show me** under "Show me how", or open **Administration > Help > Learn SyNECC** for every walk-through.
2. SyNECC opens the right screen and highlights one element at a time with a short explanation. Use **Next** and **Back** (or the arrow keys); **Esc** stops at any time.
3. Some steps act for you, for example opening the first record, so you see what happens next.
4. Finished walk-throughs get a tick in this browser.

### Watch a video (M25.2)

Videos show the same tasks on the demo data, with captions (the CC button turns them off). Open them from Learn SyNECC (**Watch**), the help drawer or the assistant. Walk-throughs that need sign-in (sites, findings, data sources, reports) have no video yet.

### The assistant (M25.3)

When something seems hard, a small panel appears at the bottom right with one suggestion: after several clicks on the same thing, a search with no result, a record closed without saving, Help opened, or a long pause on a screen you are new to. Click **Show me** or **Watch the video**, **Not now** (for this session) or **Don't suggest this again**. Turn it off in the profile menu (person icon) > **Assistant suggestions**. Nothing about these signals leaves your browser.

### Rebuild the videos (administrators, Dev)

With the Dev web app running (`pnpm run dev:web`), run `pnpm run tutorials:record` (or `-- --only export` for one). It uses the Edge or Chrome already installed, records each demo walk-through and writes the videos and captions to `apps/web/public/media/tutorials/`.
