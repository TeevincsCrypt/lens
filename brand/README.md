# LENS brand

Deep navy night, a violet aurora, white and lavender for content. Violet is the accent: primary
actions, emphasis in headlines, and the centre lens of the mark. Green, red and amber appear only
for gains, losses and warnings.

## Logo

Three overlapping lenses: an outline, a violet disc, and an outline carrying the **L**. It's drawn as
vectors (no font), so it renders the same everywhere.

| File | Use |
| --- | --- |
| `lens-mark-light.svg` | Navy outlines + violet disc on white. The default, and the X profile photo |
| `lens-mark-dark.svg` | White outlines + violet disc on navy |
| `lens-mark-*-transparent.svg` | No background rectangle, for placing on matching surfaces |
| `social/lockup-light.png`, `social/lockup-dark.png` | Mark + LENS wordmark |

Keep clear space of at least one lens radius around the mark. Don't recolour the disc, outline,
add effects or rotate it. In the web app the mark is `components/brand.tsx` (`LensMark`, `Logo`),
which follows the surface colours automatically.

## Colour

| Name | Hex | Role |
| --- | --- | --- |
| Night | `#0B0B26` | Header, hero, footer |
| Ink | `#0E0D2B` | Text on light surfaces |
| Violet | `#5B3FF3` | Buttons, links, headline emphasis, the mark's centre disc |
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

Layout: night background, aurora sweeping up from bottom-left, headline top-left (second line in
violet), white product-UI cards floating on the light. The cards show product behaviour (settings,
verification, a skipped copy), never performance numbers.

| File | Size | Use |
| --- | --- | --- |
| `social/twitter-avatar.png` (`@2x`) | 400×400 | X profile photo (light mode) |
| `social/twitter-avatar-dark.png` (`@2x`) | 400×400 | Dark alternative |
| `social/twitter-header.png` (`@2x`) | 1500×500 | X header |
| `social/og-image.png` | 1200×630 | Link previews (also wired into the site) |

Regenerate with `node brand/tools/compose.cjs` from the repo root (needs Playwright).

**Bio:** Follow Solana traders whose every trade is verified on-chain, and copy them with your own wallet and your own limits.
