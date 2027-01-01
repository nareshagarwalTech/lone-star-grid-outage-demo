@AGENTS.md

# Lone Star Grid: web app

These rules are here, not in the root `CLAUDE.md`, because that file is part of the Ask knowledge base: a change
to it changes the stored corpus (`api/domain/assistant_corpus.json`).

## Interface: Standard UI

Every screen follows the Standard UI design system. Use the `standard-ui` skill for any interface work.

- Colours, radii, shadows and type sizes come from tokens: `bg-card`, `text-muted-foreground`, `border-border`,
  `var(--primary)`. Never a raw colour or a Tailwind palette class such as `bg-blue-600`.
- `standard-ui/` is a copy of https://github.com/nareshagarwalTech/standard-ui. Do not edit it: change the design
  there and run its `scripts/sync.mjs`.
- The page is light. The sidebar, the architecture stage, the walkthrough player and the Ask header are dark surfaces: their root element carries `class="dark"`, and everything inside uses the same token names.
- The risk scale on the map (`BAND_COLORS[...].hex`) is data drawn on a canvas, so it stays as hex values.
- `lib/databricksConcepts.ts` is part of the Ask knowledge base, so it is left exactly as it was and `lint` skips it. The
  atlas colours are in `lib/conceptColours.ts`. The next time the corpus is rebuilt, move them over the old `tone`,
  `pill` and `dot` values and drop the `--skip`.
- `npm run lint` lists anything that is not a token. Keep it at 0 errors.
