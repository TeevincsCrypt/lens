# LENS brand

Monochrome by default. Ink and Paper carry the identity; colour appears only where it means something
(gains, losses, warnings, a live dot).

## Logo

Three overlapping lenses: an outline, a solid disc, and an outline carrying the **L**. It's drawn as
vectors (no font), so it renders the same everywhere.

| File | Use |
| --- | --- |
| `lens-mark-dark.svg` | Paper mark on an Ink square (avatars, app icons) |
| `lens-mark-light.svg` | Ink mark on a Paper square |
| `lens-mark-*-transparent.svg` | No background rectangle, for placing on matching surfaces |
| `social/lockup-dark.png`, `social/lockup-light.png` | Mark + LENS wordmark |

Keep clear space of at least one lens radius around the mark. Don't recolour, outline, add effects
or rotate it. In the web app the mark is `components/brand.tsx` (`LensMark`, `Logo`), which follows the
surface colours automatically.

## Colour

| Token | Hex | Role |
| --- | --- | --- |
| Ink | `#0A0A0A` | Primary dark surface, text on Paper |
| Paper | `#F3F1EC` | Primary light surface, text on Ink |
| Up | `#177A4E` (on Paper) / `#4CC38A` (on Ink) | Gains only |
| Down | `#B93A32` / `#F0716A` | Losses only |
| Warn | `#96610F` / `#E0B25A` | Warnings, demo labels |
| Live | `#2FA66E` | Status dot |

## Type

- **Inter Display Light** for headlines: large, tight tracking (−3.5%), sentence case.
- **Inter** Regular/Medium for UI and body. Tabular figures for every number.
- Eyebrows: Inter Medium, 11px, uppercase, +16% tracking.

Both are SIL OFL 1.1 and self-hosted in `apps/web/src/fonts`.

## Illustration

Copperplate-style engravings: an Ink sky over a Paper landscape drawn with depth-following line work,
hatching in shadow, stipple and hand-drawn grass. They're generated procedurally by
`tools/engrave.py`, so LENS owns them outright and can render new scenes (seed, peak position,
figure position):

```
python3 tools/engrave.py out.png 3000 1000 [horizon] [peak_angle] [seed] [figure_x]
```

`illustration/landscape-a-3000.png` is the main scene (peak right, figure with a spyglass, left of
centre). `landscape-b-3000.png` mirrors it (peak left). Banners put the headline in the empty sky,
top left, with an optional chip strip below it, as in the X header.

## Social

| File | Size | Use |
| --- | --- | --- |
| `social/twitter-avatar.png` (`@2x`) | 400×400 | X profile photo |
| `social/twitter-header.png` (`@2x`) | 1500×500 | X header |
| `social/og-image.png` | 1200×630 | Link previews (also wired into the site) |

`tools/compose.cjs` regenerates these with Playwright.

**Bio:** Follow Solana traders whose every trade is verified on-chain, and copy them with your own wallet and your own limits.
