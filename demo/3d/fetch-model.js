// Fetches the 3D demo's model with a size cap, a time limit and a hash check. No library and no DOM, so
// tools/3d/test/ can run it in Node.

// The `lite` tier's download limit (SPEC §8.4). Polybot is about 1 MB.
export const MAX_BYTES = 5_000_000;
// For the whole download, headers and body.
export const TIMEOUT_MS = 60_000;

/**
 * Fetch a model from this site and return its bytes, or throw without returning any.
 *
 * @param {string} url
 * @param {object} [opts]
 * @param {string | null} [opts.integrity] the file's entry in the manifest's `integrity`, `sha256-…`; null skips the check
 * @param {number} [opts.maxBytes]
 * @param {number} [opts.timeoutMs]
 * @returns {Promise<ArrayBuffer>}
 */
export async function fetchModel(url, { integrity = null, maxBytes = MAX_BYTES, timeoutMs = TIMEOUT_MS } = {}) {
  if (integrity !== null && !/^sha256-[A-Za-z0-9+/]{43}=$/.test(integrity)) throw new Error('the model has no usable sha256 hash');
  const signal = AbortSignal.timeout(timeoutMs);
  let bytes;
  try {
    // From this site only, with its own sign-in cookies so the page also works behind a login wall: no other
    // origin, no redirects, no referrer.
    const res = await fetch(url, { credentials: 'same-origin', mode: 'same-origin', redirect: 'error', referrerPolicy: 'no-referrer', signal });
    if (!res.ok) throw new Error(`model fetch failed (${res.status})`);
    bytes = await read(res, maxBytes);
  } catch (err) {
    if (signal.aborted) throw new Error(`the model took more than ${timeoutMs / 1000} s to load`);
    throw err;
  }
  if (integrity !== null && await sha256(bytes) !== integrity) throw new Error('the model does not match its hash in the manifest');
  return bytes.buffer;
}

// Counts the bytes as they arrive, because Content-Length can be missing or wrong.
async function read(res, maxBytes) {
  const tooBig = () => new Error(`the model is larger than ${maxBytes / 1_000_000} MB`);
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  if (Number(res.headers.get('content-length')) > maxBytes) {
    await reader.cancel();
    throw tooBig();
  }
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw tooBig();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}

async function sha256(bytes) {
  // Browsers offer crypto.subtle only on https: and localhost. Without it the model cannot be checked, so it is refused.
  if (!globalThis.crypto?.subtle) throw new Error('the model can only be checked on https or localhost');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return `sha256-${btoa(String.fromCharCode(...digest))}`;
}
