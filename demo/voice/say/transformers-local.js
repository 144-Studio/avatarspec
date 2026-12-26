// Transformers.js, told to use only the files next to this page.
export * from '../vendor/transformers/transformers.min.js';
import { env } from '../vendor/transformers/transformers.min.js';

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = new URL('../vendor/models/', import.meta.url).pathname;
env.useBrowserCache = false;
env.backends.onnx.wasm.wasmPaths = new URL('../vendor/transformers/', import.meta.url).href;
// HeadTTS's worker leaves a failed start as an unhandled rejection; pass it on, so the page can say so.
globalThis.addEventListener('unhandledrejection', (e) => globalThis.postMessage({ type: 'error', data: { error: 'The voice files are missing or damaged.' }, detail: String(e.reason) }));
if (!globalThis.crossOriginIsolated) env.backends.onnx.wasm.numThreads = 1;
