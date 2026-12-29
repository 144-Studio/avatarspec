// Shared page script for the stream-adapter demos. Two modes, picked at load:
//   1. Live / server replay: the page was served by run.mjs, which exposes an Avatar Spec SSE route at /stream.
//      The <as-avatar> element follows it through its own `stream` attribute (STREAM.md §6.1).
//   2. Static: no /stream route (the site, or any static server). The page fetches the demo's fixture, runs the
//      adapter in the browser, and drives the element with setClaims() (SPEC.md §8.6). No server is needed.
// Either way the three columns show the source events, the avatar and the resolved states. Nothing here uses
// innerHTML; every string from a fixture or a stream is set as text. Apache-2.0.

import { ADAPTERS } from '/adapters/index.mjs';

const body = document.body;
const adapterName = body.dataset.adapter;
const fixtureUrl = body.dataset.fixture;
const intervalMs = Number(body.dataset.interval ?? 350);
const hero = document.getElementById('hero');
const stateEl = document.getElementById('state');
const detailEl = document.getElementById('detail');
const modeEl = document.getElementById('mode');
const kindEl = document.getElementById('kind'); // what this page replays, in sight beside the avatar
const sourceLog = document.getElementById('source');
const framesLog = document.getElementById('frames');
const MAX = 40;

function add(list, text, cls) {
  const li = document.createElement('li');
  if (cls) li.className = cls;
  li.textContent = text;
  list.prepend(li);
  while (list.children.length > MAX) list.lastElementChild.remove();
}

hero.addEventListener('as-state', (e) => {
  const x = e.detail ?? {};
  stateEl.textContent = x.state + (x.attention ? ` · ${x.attention}` : '') + (x.cause ? ` · ${x.cause}` : '') + (x.mood && x.state === 'idle' ? ` · ${x.mood}` : '');
  stateEl.dataset.state = x.state;
  detailEl.textContent = x.detail ?? '';
});
hero.addEventListener('as-error', (e) => add(framesLog, `as-error ${e.detail.code}: ${e.detail.message}`, 'err'));

/** A short, display-safe line for a source event (never the full payload). */
function summarise(ev) {
  if (!ev || typeof ev !== 'object') return String(ev);
  const out = [ev.type ?? ev.object ?? ev.hook_event_name ?? ev.name ?? ev.kind ?? '(no type)'];
  const push = (k, v) => { if (v !== undefined && v !== null && v !== '') out.push(`${k}=${v}`); };
  push('subtype', ev.subtype); if (ev.type && ev.name) push('name', ev.name); push('notification_type', ev.notification_type);
  push('event', ev.event?.type); push('delta', ev.event?.delta?.type); push('block', ev.event?.content_block?.type);
  push('stop_reason', ev.event?.delta?.stop_reason ?? ev.delta?.stop_reason); push('status', ev.status); push('state', ev.state);
  push('finishReason', ev.finishReason); push('toolName', ev.toolName); push('item', ev.item?.type); push('tool_name', ev.tool_name);
  push('block', ev.content_block?.type); push('delta', ev.delta?.type);
  const c = Array.isArray(ev.choices) ? ev.choices[0] : null;
  if (c) { push('finish_reason', c.finish_reason); if (c.delta?.content) push('delta', 'content'); if (c.delta?.tool_calls) push('delta', 'tool_calls'); }
  if (ev.error) push('error', ev.error.code ?? 'yes');
  if (ev.__host) { out[0] = `host:${ev.__host}`; push('tool', ev.tool); push('allowed', ev.allowed); push('interruptions', ev.interruptions); push('approved', ev.approved); }
  return out.join('  ');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- mode 1: a server with the Avatar Spec SSE route
// The server's printed URL carries `?stream=/stream`; a page opened without it is static. No probe, so a static
// host never sees a failed request. Only a same-origin path is accepted.
function tryServerMode() {
  const raw = new URLSearchParams(location.search).get('stream');
  if (!raw) return false;
  // Same origin, decided after the browser's own URL parsing (which strips tabs and newlines), never by regex on
  // the raw text. Only the path is kept, so the stream URL cannot carry a query or fragment of its own.
  let u;
  try { u = new URL(raw, location.href); } catch { return false; }
  if (u.origin !== location.origin || u.username || u.password) return false;
  // Absolute, with the page's own origin in front: a path that itself starts with // would otherwise be read as
  // another host by EventSource. No query or fragment is carried.
  const streamUrl = u.origin + u.pathname;
  modeEl.textContent = kindEl.textContent = 'Following the server’s stream.'; // it may be live, so never “Recorded”
  hero.setAttribute('stream', streamUrl);
  const frames = new EventSource(streamUrl);
  for (const t of ['snapshot', 'state.changed', 'mood.set', 'mood.cleared', 'event', 'agent.added', 'agent.removed', 'heartbeat']) {
    frames.addEventListener(`org.avatarspec.${t}`, (ev) => {
      let f; try { f = JSON.parse(ev.data); } catch { return; }
      const d = f.data ?? {};
      let text = `#${f.seq} ${t}`;
      if (t === 'state.changed') text += ` → ${d.state}${d.attention ? ' · ' + d.attention : ''}${d.cause ? ' · ' + d.cause : ''}${d.detail ? ' (' + d.detail + ')' : ''}`;
      else if (t === 'snapshot') text += ` · ${(d.agents ?? []).map((a) => `${a.agent}: ${a.expression?.state}`).join(', ')}`;
      else if (t === 'event') text += ` → ${d.event}${d.target ? ' → ' + d.target : ''}`;
      else if (t === 'heartbeat') text += ` · ${(d.agents ?? []).length} renewed`;
      add(framesLog, text, t === 'state.changed' ? `s-${d.state}` : 'muted');
    });
  }
  const source = new EventSource('/source');
  // The server already summarised each event: print its members as they are.
  source.addEventListener('source', (ev) => {
    let s; try { s = JSON.parse(ev.data); } catch { return; }
    if (!s || typeof s !== 'object') return;
    const head = s.__host ? `host:${s.__host}` : String(s.type ?? '(no type)');
    const rest = Object.entries(s).filter(([k]) => k !== 'type' && k !== '__host').map(([k, v]) => `${k}=${v}`);
    add(sourceLog, [head, ...rest].join('  '), s.__host ? 'host' : undefined);
  });
  return true;
}

// ---- mode 2: static; the adapter runs here and drives the element directly
async function staticMode() {
  modeEl.textContent = 'Replaying a saved stream in this page.';
  const text = await (await fetch(fixtureUrl, { credentials: 'same-origin' })).text();
  const lines = text.split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  let seq = 0;
  let current = null; // the standing state claim (resolver shape)
  let mood = null;
  const apply = () => hero.setClaims([current, mood].filter(Boolean));
  const emit = (claim) => {
    const now = Date.now();
    if (claim.event) {
      hero.setClaims([current, mood, { kind: 'event', value: claim.event, since: now, source: 'runtime' }].filter(Boolean));
      add(framesLog, `#${++seq} event → ${claim.event}${claim.target ? ' → ' + claim.target : ''}`, 'muted');
      return;
    }
    if (claim.mood) { mood = { kind: 'mood', value: claim.mood, reason: claim.reason ?? claim.mood, since: now, source: 'agent', ttl: claim.ttl }; apply(); return; }
    const same = current && current.value === claim.state && (current.attention ?? null) === (claim.attention ?? null) && (current.cause ?? null) === (claim.cause ?? null);
    if (same) { current = { ...current, since: now }; apply(); return; } // renewal: no new frame (STREAM.md §5)
    current = { kind: 'state', value: claim.state, since: now, source: claim.source ?? 'runtime', ...(claim.attention ? { attention: claim.attention } : {}), ...(claim.cause ? { cause: claim.cause } : {}), ...(claim.detail ? { detail: claim.detail } : {}), ...(claim.ttl ? { ttl: claim.ttl } : {}) };
    apply();
    add(framesLog, `#${++seq} state.changed → ${claim.state}${claim.attention ? ' · ' + claim.attention : ''}${claim.cause ? ' · ' + claim.cause : ''}${claim.detail ? ' (' + claim.detail + ')' : ''}`, `s-${claim.state}`);
  };
  for (;;) {
    const adapter = ADAPTERS[adapterName](emit);
    for (const ev of lines) {
      if ('__wait' in ev) { await sleep(Number(ev.__wait)); continue; }
      if ('__host' in ev) { hostCall(adapter, ev); add(sourceLog, summarise(ev), 'host'); await sleep(intervalMs); continue; }
      add(sourceLog, summarise(ev));
      adapter.feed(ev);
      await sleep(intervalMs);
    }
    await sleep(3000);
    emit({ state: 'idle' });
    await sleep(2000);
  }
}

export function hostCall(adapter, ev) {
  const fn = {
    permissionRequest: () => adapter.onPermissionRequest?.(ev.tool),
    permissionResolved: () => adapter.onPermissionResolved?.(ev.allowed !== false),
    question: () => adapter.onQuestion?.(ev.kind),
    completed: () => adapter.onCompleted?.(Array.from({ length: Number(ev.interruptions ?? 0) }, (_, i) => i)),
    resumed: () => adapter.onResumed?.(ev.approved !== false),
    error: () => adapter.onError?.({ name: ev.name ?? 'Error' }),
    approvalResolved: () => adapter.onApprovalResolved?.(),
  }[ev.__host];
  if (fn) fn();
}

if (!(await tryServerMode())) staticMode();
