# Avatar Spec brand, v1.0

Simple, technical, quiet. The avatars are the colour.

## Files
- `tokens.css`: every token as a CSS variable (`--as-*`), light + dark (system, with `[data-theme]` override), `@font-face` for the self-hosted fonts in `/brand/fonts/`.
- `mark.svg`: tile + eyes + state dot (≥20px). `mark-16.svg`: no eyes (<20px). `favicon.svg`: themed, self-contained. `apple-touch-icon.png` (180), `icon-192.png`, `icon-512.png`: the mark on the page colour.
- `social-card.png` (1200 × 630): the Open Graph and X card on every page. Templates for the card and the icons are in `site/brand-src/` (not served); edit there and re-render at the stated size.
- The name, wordmark and mark are not under CC0 or Apache-2.0: see TRADEMARKS.md.
- Fonts (SIL OFL 1.1, from @fontsource-variable 5.3.1): `atkinson-hyperlegible-mono-latin-wght-normal.woff2` (18 KB), `atkinson-hyperlegible-next-latin-wght-normal.woff2` (34 KB), plus `-italic` for Next. Ship the OFL text with them.

## Wordmark
The mark + the word `avatarspec`, set as live text: Atkinson Hyperlegible Mono, weight 650, tracking -0.04em, gap 0.38em, mark 1.05em tall, nudged up 0.02em. Lowercase in the wordmark; "Avatar Spec" in prose.

```html
<a class="brand" href="/"><svg …mark…/>avatarspec</a>
```

## Type
- Mono (voice): wordmark, headings (600, tracking -0.035em), nav, labels, state names, code.
- Sans (reading): body 16/1.6, lede 19/1.5, anything longer than a line.
- Scale: 12 · 14 · 16 · 19 · 23 · 28 · clamp(30–40) · clamp(36–60).

## Colour
| token | light | dark | use |
|---|---|---|---|
| page | #f8f8f5 | #111312 | background |
| surface | #efefea | #1a1d1b | panels, code, avatar tiles |
| ink | #16181a | #ecede8 | text (16.7 / 15.9:1) |
| ink-soft | #565a5f | #a3a7a2 | secondary (6.5 / 7.7:1) |
| ink-faint | #686c71 | #8a8e89 | captions (5.0 / 5.6:1) |
| signal | #2b3ff0 | #8f9bff | the dot, links, focus, active marker (6.4 / 7.4:1) |
| attention | #c4320a | #c4320a | the component's badge (`--as-accent`), not brand |

## Rules
1. The avatars are the colour; chrome never tints to match one.
2. Signal is not a state: ultramarine marks the brand and what you can act on (dot, links, focus, active marker). Never body text, big fills, decoration or a state colour; green, red and amber stay free for agent states.
3. Mono speaks, sans reads.
4. Lowercase wordmark; "Avatar Spec" in prose. Never "AvatarSpec" or "AS".
5. Separate with space, then tint. No hairlines, decorative borders, gradients; shadow only at a scroll edge.
6. State names are text beside every avatar shown in a state.
7. Motion explains: 100–300ms, ease-out in, ease-in out, no bounce; reduced motion stops it.
8. Never #fff/#000; AA both themes; follow the system, allow override.
9. Fonts ship with the site (font-src 'self'); no CDNs.
10. Neutral: no DorkOS or Block Buddies marks in chrome; credits only where the text needs them.

Primary button = ink on page (not signal). Focus = 2px `--as-signal`, 2px offset.
