# LENS brand

Deep navy night, a violet aurora, white and lavender for content. Violet is the accent: primary
actions and emphasis in headlines. The mark's centre lens is deep blue. Green, red and amber appear only
for gains, losses and warnings.

## Logo

Three overlapping lenses: an outline, a deep-blue disc, and an outline carrying the **L**. It's drawn as
vectors (no font), so it renders the same everywhere.

| File | Use |
| --- | --- |
| `lens-mark-navy.svg` | Navy outlines + deep-blue lens, transparent. For light surfaces; the X profile photo |
| `lens-mark-white.svg` | White outlines + deep-blue lens, transparent. For navy and photographic surfaces |
| `social/lockup-light.png`, `social/lockup-dark.png` | Mark + LENS wordmark |

The mark has no background: the ring interiors are empty, and the overlaps are cut out of the
geometry (the left ring stops behind the violet lens; the violet lens is cut where the right lens
sits in front). Never place it on a filled tile or badge to make it read; pick the navy or white
version for the surface instead. The favicon (`apps/web/src/app/icon.svg`) is transparent too and
switches to white outlines on dark browser tabs.

Keep clear space of at least one lens radius around the mark. Don't recolour the disc, outline,
add effects or rotate it. In the web app the mark is `components/brand.tsx` (`LensMark`, `Logo`),
which follows the surface colours automatically.

## Colour

| Name | Hex | Role |
| --- | --- | --- |
| Night | `#0B0B26` | Header, hero, footer |
| Ink | `#0E0D2B` | Text on light surfaces |
| Deep blue | `#1B33E0` | The mark's centre lens (logo only) |
| Violet | `#5B3FF3` | Buttons, links, headline emphasis |
| Violet strong | `#4527E3` | Hover / pressed |
| Lavender | `#F6F5FF` | Feature cards, secondary surfaces |
| White | `#FFFFFF` | Page background |
| Up / Down / Warn | `#12875A` / `#D0384A` / `#A66300` | Gains, losses, warnings only |

**Aurora:** a diagonal sweep across the night, `#2F22B8` → `#5B4CFF` → `#8F84FF` → `#D9D5FF` →
white, heavily blurred. It sits behind the hero product shot and in banners; see `.aurora` in
`apps/web/src/app/globals.css`.

## Type

- **Inter Display Medium** for headlines: tight tracking (−3%), sentence case. Emphasise key words in
  violet ("**Discover**, **verify** and **copy** with limits you set").
- **Inter** Regular/Medium for UI and body. Tabular figures for every number.
- Eyebrows: Inter Medium, 11–12px, uppercase, +16% tracking.

Both are SIL OFL 1.1 and self-hosted in `apps/web/src/fonts`.

## Banners and social

The X header turns the mark into the scene: the three lenses float over a tilted ledger of Solana
swaps. The left lens is a thin outline behind; the deep-blue centre lens is glass that magnifies the
swaps beneath it into focus; the right lens, carrying the L, is frosted glass in front, as in the mark.
Rows are illustrative examples, never performance claims. Keep the bottom-left quarter clear: the
profile photo sits there.

| File | Size | Use |
| --- | --- | --- |
| `social/twitter-avatar.png` (`@2x`) | 400×400 | X profile photo (light mode) |
| `social/twitter-avatar-dark.png` (`@2x`) | 400×400 | Dark alternative |
| `social/twitter-header.png` (`@2x`) | 1500×500 | X header |
| `social/og-image.png` | 1200×630 | Link previews (also wired into the site) |

Regenerate with `node brand/tools/compose.cjs` from the repo root (needs Playwright).

**Bio:** Follow Solana traders whose every trade is verified on-chain, and copy them with your own wallet and your own limits.
