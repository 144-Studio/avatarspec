// Avatar Spec renderer-bridge demo module (avatarspec-renderer/0.1). Apache-2.0.
// A disc with one eye that changes with the state. It runs inside the host's
// sandboxed frame (SPEC.md §8.3): it receives only the public profile, sends
// SVG strings the host shows as an image, and never touches the document.
// Its bytes reach the frame over the port (`code`), and the host's hash-pinned
// bootstrap verifies them, makes a blob: URL inside the frame and imports it.
const COLOURS = {
  idle: '#4a90d9', listening: '#56b4e9', thinking: '#f0c419', working: '#e69f00',
  speaking: '#009e73', 'needs-you': '#d55e00', error: '#cc0000', offline: '#999999'
};
const EYE = { thinking: [26, 20], working: [32, 36], listening: [40, 30], offline: null };
let port = null;
let size = { w: 64, h: 64, dpr: 1 };
let state = 'idle';

function svg() {
  const c = COLOURS[state] || COLOURS.idle;
  const eye = EYE[state] === null ? '' : (() => {
    const [x, y] = EYE[state] || [32, 30];
    return `<circle cx="${x}" cy="${y}" r="6" fill="#111"/>`;
  })();
  const lid = state === 'offline' ? '<rect x="22" y="28" width="20" height="3" fill="#111"/>' : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size.w}" height="${size.h}">` +
    `<circle cx="32" cy="32" r="30" fill="${c}"/>${eye}${lid}</svg>`;
}

function send(method, params) {
  port.postMessage({ jsonrpc: '2.0', method, params });
}

function onMessage(event) {
  const m = event.data;
  if (!m || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return;
  switch (m.method) {
    case 'init':
      if (m.params && m.params.size) size = m.params.size;
      send('ready', { capabilities: ['svg'], levels: ['L0', 'L1'] });
      send('frame', { svg: svg() });
      break;
    case 'set':
      state = (m.params && m.params.expression && m.params.expression.state) || 'idle';
      send('frame', { svg: svg() });
      send('a11y', { label: state, politeness: 'off' });
      break;
    case 'resize':
      if (m.params) size = m.params;
      send('frame', { svg: svg() });
      break;
    case 'teardown':
      port.close();
      port = null;
      break;
    default:
      break; // assets, theme-changed, visibility, tick: nothing to do here
  }
}

// The bootstrap calls connect(port) with the MessagePort the host transferred
// after the hello exchange, once this module has been imported (SPEC.md §8.3).
export function connect(p) {
  port = p;
  port.onmessage = onMessage;
}
