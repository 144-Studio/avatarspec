// Draws one stage, or two with a line between them. One renderer for every world: three's WebGPU build, which falls
// back to WebGL 2 by itself. The resolution follows the machine: if frames run late it drops a little, and climbs
// back when there is room.

import * as THREE from './vendor/three.webgpu.js';
import { Fn, context, interleavedGradientNoise, max, min, mix, mrt, normalView, pass, perspectiveDepthToViewZ, rtt, screenCoordinate, screenUV, smoothstep, step, texture, textureSize, uniform, uv, vec2, vec3, vec4 } from './vendor/three.tsl.js';
import { ao } from './vendor/GTAONode.js';
import { bloom } from './vendor/BloomNode.js';

const REACH = 0.01; // the largest blur, as a part of the picture's height
const TAPS = 36;

/**
 * A camera lens: what is nearer or farther than the focus goes soft by as much as a real one would make it, so close
 * shots of people lift off the street and wide ones stay sharp by themselves. Half size, one round of samples, and no
 * sample is taken from anything sharper than the place it is for: people do not smear into what is behind them.
 */
function createLens(main, depth, camera) {
  const focus = uniform(1);
  const power = uniform(0);
  const shape = uniform(new THREE.Vector2(1, 1)); // one pixel, as a part of the picture
  const picture = main.getTextureNode();
  const far = depth.getTextureNode('depth');
  const soft = (p) => min(perspectiveDepthToViewZ(far.sample(p).r, camera.near, camera.far).negate().max(0.05).reciprocal().sub(focus.reciprocal()).abs().mul(power), REACH);
  const options = { depthBuffer: false, resolutionScale: 0.5 };
  // Four by four pixels in one: small bright things, such as a bulb far away, then fill the gaps between the samples.
  const half = rtt(Fn(() => {
    // One that touches anything sharp counts as sharp, or the light on somebody's hair would spread into a ring. The
    // margin is five pixels because loose strands are see-through, and so missing from the depth.
    let sum = vec3(0);
    let least = soft(uv());
    for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      sum = sum.add(min(picture.sample(uv().add(shape.mul(vec2(x, y)))).rgb, vec3(16)));
      for (const far of [2, 5]) least = min(least, soft(uv().add(shape.mul(vec2(x * far, y * far)))));
    }
    return vec4(sum.div(4), least);
  })(), null, null, options);
  const blurred = rtt(Fn(() => {
    const own = half.sample(uv()).toVar();
    const r = soft(uv()).toVar();
    const clear = (a) => smoothstep(0.25, 0.8, a.div(max(r, 0.00001)));
    const sum = vec4(own.rgb, 1).mul(max(clear(own.a), 0.001)).toVar();
    const wide = vec2(shape.x.div(shape.y), 1);
    for (let i = 0; i < TAPS; i += 1) {
      const [a, d] = [i * 2.39996, Math.sqrt((i + 0.7) / TAPS)];
      const one = half.sample(uv().add(wide.mul(r).mul(vec2(Math.cos(a) * d, Math.sin(a) * d))));
      sum.addAssign(vec4(one.rgb, 1).mul(clear(one.a)));
    }
    const here = smoothstep(0.2, 0.6, r.div(shape.y));
    return vec4(sum.rgb.div(sum.a).mul(here), here);
  })(), null, null, options);
  // An edge pixel is half person and half street. Beside anything sharp the picture stays as it was drawn.
  let least = soft(screenUV);
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) least = min(least, soft(screenUV.add(shape.mul(vec2(x, y)))));
  const b = blurred.sample(screenUV);
  const color = mix(main.rgb, b.rgb.div(max(b.a, 0.001)), smoothstep(0.5, 1.6, least.div(shape.y)).mul(step(0.02, b.a)));
  return {
    color,
    /** `at`: metres to what is sharp, or nothing for all of it. A 24 mm high sensor; `aperture` is the f-number. */
    set(at, aperture, width, height) {
      const on = at > 0 && aperture > 0;
      const length = 0.012 / Math.tan((camera.fov * Math.PI) / 360);
      power.value = on ? (0.5 * length * length) / aperture / 0.024 : 0;
      if (on) focus.value = at;
      shape.value.set(1 / width, 1 / height);
      half.autoUpdate = blurred.autoUpdate = on;
    },
  };
}

/**
 * The passes that draw one stage: what is in front, how much light reaches the corners, then the picture. A stage can
 * ask for more with `finish`: { bloom: { strength, radius, threshold }, focus, aperture, occlusion }. `focus` may change
 * on every frame; `occlusion` is false or a number of samples. A stage without it is drawn as if none of this were here.
 */
function createLayer(stage, wanted) {
  const { finish } = stage;
  const occlusion = wanted && finish?.occlusion !== false;
  const camera = new THREE.PerspectiveCamera(stage.camera.fov, 1, stage.camera.near, stage.camera.far);
  const main = pass(stage.scene, camera, { samples: 4 });
  const passes = [main];
  let depth = main;
  if (occlusion) {
    const before = pass(stage.scene, camera);
    before.transparent = false;
    depth = before;
    passes.unshift(before);
    before.setMRT(mrt({ output: normalView }));
    const shade = ao(before.getTextureNode('depth'), before.getTextureNode(), camera);
    shade.resolutionScale = 0.5;
    shade.radius.value = 0.34;
    shade.samples.value = finish?.occlusion ?? 12;
    // The raw result repeats a 5 by 5 pattern, so the average of exactly 5 by 5 removes it. Nine samples placed
    // between pixels read all 25.
    // The materials read the finished picture as a plain texture. Given the effect itself, every material would rebuild
    // it, and draw the pass before it again, while the shaders are being made: three times the wait on a first visit.
    const tex = texture(shade.getTextureNode().value);
    const texel = vec2(1).div(vec2(textureSize(tex)));
    let sum = null;
    for (const [x, wx] of [[-1.5, 2], [0, 1], [1.5, 2]]) for (const [y, wy] of [[-1.5, 2], [0, 1], [1.5, 2]]) {
      const s = tex.sample(screenUV.add(texel.mul(vec2(x, y)))).r.mul(wx * wy);
      sum = sum ? sum.add(s) : s;
    }
    main.contextNode = context(null, { ao: sum.div(25), drawnFirst: shade.getTextureNode() }); // naming the effect here keeps the order: it is drawn before this pass
  }
  const layer = { stage, camera, passes, color: main.rgb.mul(stage.exposure ?? 1), lens: null, over: 8, side: null };
  if (finish?.aperture) {
    layer.lens = createLens(main, depth, camera);
    layer.color = layer.lens.color.mul(stage.exposure ?? 1);
  }
  if (finish?.bloom) { // only from its own side of the line: beyond it the pass may still hold an older picture
    const { strength, radius, threshold } = finish.bloom;
    layer.side = uniform(new THREE.Vector2(0, 1));
    const own = step(layer.side.x, uv().x).mul(step(uv().x, layer.side.y));
    const glow = bloom(vec4(min(main.getTextureNode().sample(uv()).rgb.mul(stage.exposure ?? 1), vec3(8)).mul(own), 1), strength, radius, threshold);
    glow.smoothWidth.value = 1.2;
    glow.setResolutionScale(0.3); // it is all soft, so it can be small
    layer.color = layer.color.add(glow.rgb);
  }
  return layer;
}

/** Thrown by compile() when WebGPU cannot build a shader. The scene has to start again, in WebGL. See open.js. */
export class NoPipeline extends Error { name = 'NoPipeline'; }

/**
 * Watches every pipeline a WebGPU device builds. Three only writes a failed one to the console and leaves out what it
 * would have drawn: a street where nobody has a head. `failed` rejects at the first one; settled() waits for the rest.
 */
function watchPipelines(device) {
  const open = new Set();
  let fail;
  const failed = new Promise((_, reject) => { fail = (e) => reject(new NoPipeline(e.message)); });
  failed.catch(() => {}); // whoever cares races against it
  const watch = (made) => { const p = made.then((e) => { if (e) fail(e); }, fail).finally(() => open.delete(p)); open.add(p); };
  const later = device.createRenderPipelineAsync.bind(device);
  const now = device.createRenderPipeline.bind(device);
  device.createRenderPipelineAsync = (d) => { const made = later(d); watch(made.then(() => null)); return made; };
  device.createRenderPipeline = (d) => { // this one never throws: what went wrong is only in the error scopes
    for (const kind of ['validation', 'internal']) device.pushErrorScope(kind);
    const made = now(d);
    for (let i = 0; i < 2; i += 1) watch(device.popErrorScope());
    return made;
  };
  return { failed, async settled() { while (open.size) await Promise.all(open); await Promise.race([failed, null]); } };
}

/**
 * Decides how sharp to draw: 1 is full, 0.5 the least. Call it with the time of every frame; true when `scale` changed.
 * Some screens simply show 50 or 30 pictures a second, and a smaller one is no faster there. So if the smallest does not
 * help, it goes back to full and takes that pace as usual.
 */
export function createPace() {
  let scale = 1;
  let late = 0;
  let early = 0;
  let usual = 16.7; // ms
  let before = 0; // how long frames took when it began to draw less
  const recent = [];
  const middle = () => [...recent].sort((a, b) => a - b)[recent.length >> 1];
  return {
    get scale() { return scale; },
    tick(ms) {
      recent.push(ms);
      if (recent.length > 25) recent.shift();
      if (ms > usual * 1.17) { late += 1; early = 0; } else { early += 1; late = Math.max(late - 0.25, 0); }
      if (late > 24) {
        late = 0;
        if (scale === 1) before = middle();
        if (scale > 0.5) { scale -= 0.125; return true; }
        if (before < 42 && middle() > before * 0.9) { usual = before; scale = 1; return true; } // slower than that is a slow machine, see open.js
      }
      if (early > 1200 && scale < 1) { scale += 0.125; early = 0; return true; }
      return false;
    },
  };
}

export async function createView(canvas, stages, { webgl = false, occlusion = true, ratio = null } = {}) {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL: webgl, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  await renderer.init();
  const pipelines = renderer.backend.device ? watchPipelines(renderer.backend.device) : null;

  /**
   * Runs `draw` without waiting for shaders. Whatever has none yet is left out of the picture, and all of them are built at
   * the same time. A plain first drawing builds them one after another: on a first visit, three times the wait.
   */
  async function rehearse(draw) {
    const { backend } = renderer;
    const { createRenderPipeline: build } = backend;
    const waits = [];
    backend.createRenderPipeline = (object, promises) => build.call(backend, object, promises ?? waits);
    try { await draw(); } finally { delete backend.createRenderPipeline; }
    await Promise.all(waits);
  }

  const layers = [];
  for (const stage of [].concat(stages)) { await stage.environment?.(renderer, rehearse); layers.push(createLayer(stage, occlusion)); }
  const pipe = (color) => { const p = new THREE.RenderPipeline(renderer); p.outputNode = vec4(color.add(color.max(0).sqrt().mul(interleavedGradientNoise(screenCoordinate.xy).sub(0.5)).mul(2 / 255)), 1); // a grain too fine to see, so smooth shades do not fall into bands
     return p; };
  const alone = layers.map((l) => pipe(l.color));
  const line = uniform(1);
  const both = layers.length > 1 ? pipe(screenUV.x.lessThan(line).select(layers[0].color, layers[1].color)) : null;

  const limit = ratio ?? Math.min(window.devicePixelRatio || 1, 2);
  const buffer = new THREE.Vector2();
  const pace = createPace();
  let split = 1; // the first world fills the picture up to here, the second one the rest

  /** Each world is drawn only on its own side of the line, so two cost about as much as one and a half. */
  function crop() {
    renderer.getDrawingBufferSize(buffer);
    const x = Math.round(buffer.x * split);
    const cut = both && split > 0 && split < 1;
    layers.forEach((layer, i) => {
      const over = layer.lens ? Math.ceil(REACH * buffer.y) + 8 : layer.over; // a little over, for the soft shade at the edge and what the lens gathers
      layer.side?.value.set(cut && i === 1 ? split : 0, cut && i === 0 ? split : 1);
      for (const p of layer.passes) {
        if (!cut) p.setScissor(null);
        else if (i === 0) p.setScissor(0, 0, Math.min(x + over, buffer.x), buffer.y);
        else p.setScissor(Math.max(x - over, 0), 0, buffer.x - Math.max(x - over, 0), buffer.y);
      }
    });
  }

  function resize() {
    if (!canvas.parentElement) return; // the page has given up on the scene
    const { clientWidth: w, clientHeight: h } = canvas.parentElement;
    if (!w || !h) return;
    renderer.setPixelRatio(limit * pace.scale);
    renderer.setSize(w, h, false);
    for (const { camera } of layers) { camera.aspect = w / h; camera.updateProjectionMatrix(); }
    crop();
  }
  resize();

  function draw() {
    renderer.getDrawingBufferSize(buffer);
    for (const { stage, lens } of layers) lens?.set(stage.finish.focus, stage.finish.aperture, buffer.x, buffer.y);
    (split >= 1 || !both ? alone[0] : split <= 0 ? alone[1] : both).render();
  }

  let built = false; // once it has played, nothing starts it again
  async function build() {
    const culled = [];
    for (const { stage } of layers) stage.scene.traverse((o) => { if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; } });
    const everything = () => { draw(); for (const p of [...alone, ...(both ? [both] : [])]) p.render(); }; // draw() first: the lens needs to know its size
    await rehearse(async () => {
      await Promise.all(layers.flatMap((layer) => layer.passes.map((p) => p.compileAsync(renderer)))); // people and places, and what the wet road mirrors
      everything(); // the shadows and the full-screen steps
    });
    everything();
    for (const o of culled) o.frustumCulled = true;
    await renderer.backend.device?.queue?.onSubmittedWorkDone(); // WebGPU builds those behind our back; wait, or the first seconds freeze
  }

  return {
    renderer, layers, resize, draw,
    camera: layers[0].camera,
    backend: renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2',
    /**
     * Builds every shader before the first picture, for people who are still out of view too. Otherwise the picture
     * stops for a moment when somebody new walks in.
     */
    async compile() {
      const all = build();
      if (!pipelines || built) return all;
      try { await Promise.race([all, pipelines.failed]); await pipelines.settled(); built = true; } catch (e) {
        if (e instanceof NoPipeline) all.catch(() => {}).then(() => { renderer.dispose(); renderer.backend.device.destroy(); }); // it is still building the rest
        throw e;
      }
    },

    /** Where the line between the two worlds is, from 0 to 1. At either end only one world is drawn. */
    set split(x) { split = Math.min(Math.max(x, 0), 1); line.value = split; crop(); },
    get split() { return split; },

    /** Call once per frame with the time since the last one. */
    pace(ms) { if (!ratio && pace.tick(ms)) resize(); },
    get scale() { return pace.scale; },
  };
}
