// The site's look for <as-talk>, used by the demos. Colours come from /brand/tokens.css and fonts from /type/type.css, and fall back without them.

const look = new CSSStyleSheet();
look.replaceSync(`
.caption { margin: 12px auto 10px; max-width: 44ch; background: #16181a; color: #f8f8f5; }
.caption b { color: #aeb7ff; }
button { border: 0; padding: 0 18px; border-radius: var(--as-radius, 10px); background: var(--as-surface, #f1efea); color: var(--as-ink, #1c1c1e); font: 600 var(--as-text-sm, 14px)/1 var(--as-font-text, system-ui, sans-serif); }
button:hover { background: var(--as-surface-2, #e4e1da); }
button:focus-visible { outline: 2px solid var(--as-signal, #2a50b8); }
button.main { background: var(--as-signal, #2a50b8); color: var(--as-on-signal, #fff); }
button.main:hover { background: color-mix(in oklab, var(--as-signal, #2a50b8) 88%, var(--as-ink, #1c1c1e)); }
.note { color: var(--as-ink-soft, #5d5f66); font-size: var(--as-text-sm, 14px); }
`);

export const dress = (talk) => { talk.shadowRoot.adoptedStyleSheets.push(look); };
