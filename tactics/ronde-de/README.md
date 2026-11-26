# Tactics: Dark Elves round

Started 2026-11-26. Scope: Dark Elves faction guides, Renegade reviews and matchup analysis. No battle
reports and no pure list-building videos. Lessons from these videos carry `leger: "dark-elves"` when the
advice is specific to Dark Elves (a review podcast can also cover other armies; those lessons get that
army).

- `lijst.json`: the videos of this round (same shape as `tactics/ronde3/lijst.json`), processed with
  `npm run tactics:codex -- --lijst tactics/ronde-de/lijst.json`.
- `kanalen.json`: channels that were not on the sources page yet (Old World Behemoths, Bearfoot
  Miniatures, That Old World Charm). `tactics/bronnen.mjs` adds them with `ronde: 2` (the Dark Elves
  round); existing channels keep their round.

## Found but not taken

- Battle reports with Dark Elves (Mountain Miniatures, Cognition Fatigue, Creaky Gamers, Zen Fox Games
  and others, about 150 videos): out of scope.
- "Are Dark Elves GOOD now?" (Square Based, uVwJxlx2Bwc): Val walks through his own Renegade 2.0
  draft rules, change by change. That is rules design, not play advice; checked on the real transcript.
  Note: yt-dlp returned a machine-translated "en" track for this video (the video has auto-dubbing), so
  check a downloaded transcript before extraction.
- Sword And Baguette, Renegade 2.0 review (French), Nine Inch Charge "Dark Elves Units and Heroes"
  (2021, before release), Ghost Owl "Rare Units How Might They Play" (speculation), Tabletop Tyrant
  "Legacy PDF Breakdown" (rules overview), Mountain Miniatures "Let's Build a Dark Elf List" (list
  building), Kim's Talisman RTT recap (unclear army).
