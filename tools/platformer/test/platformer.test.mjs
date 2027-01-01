// The side-scrolling example (demo/platformer/): the game's rules, which picture it asks a package for, the recorded
// keys with the pictures they must give, and the two character packages.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { BODY, RULES, TICKS, TILE, createWorld, movement, parseLevel, step } from '../../../demo/platformer/game.js';
import { ROWS } from '../../../demo/platformer/level.js';
import { FALL, JUMP, LAND, clipFor } from '../../../demo/platformer/pose.js';
import { createReplay, withoutJumpClips } from '../../../demo/platformer/replay.js';
import { LIMITS, pngSize } from '../../../demo/sprite/atlas.js';
import { CELL, PACKAGES, build } from '../draw.mjs';
import { CHARACTERS, ROOT, loadPackage } from '../load.mjs';
import { read as readPng } from '../png.mjs';
import { SCRIPT, record } from '../record.mjs';

const json = (path) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
const recording = json('demo/platformer/recording.json');
const pocket = loadPackage('pocket');
const courier = loadPackage('pocket-courier');
const none = { x: 0, run: false, jump: false };

// ---------- the level and the rules ----------

test('the level is a rectangle with one start, one mailbox and five letters', () => {
  assert.ok(ROWS.every((row) => row.length === ROWS[0].length), 'every row is as long as the first');
  const count = (c) => ROWS.join('').split(c).length - 1;
  assert.equal(count('S'), 1);
  assert.equal(count('M'), 1);
  assert.equal(count('L'), 5);
  assert.match(ROWS.join(''), /^[.#B=LMS]+$/);
});

test('the level can be finished: every gap is narrower than a jump, and the wide one needs a run', () => {
  // How far a full jump carries at a steady speed, in tiles, on flat ground.
  const carry = (speed) => {
    let vy = -RULES.jump; let y = 0; let ticks = 0;
    do { vy = Math.min(vy + RULES.gravity, RULES.maxFall); y += vy; ticks += 1; } while (y < 0);
    return (speed * ticks) / TILE;
  };
  const ground = ROWS.at(-1);
  const gaps = [...ground.matchAll(/\.+/g)].map((m) => m[0].length);
  assert.ok(gaps.length >= 3, 'the level has gaps to jump');
  const widest = Math.max(...gaps);
  const body = BODY.w / TILE; // the body may hang over each edge by part of its width
  assert.ok(carry(RULES.run) + body > widest + 0.5, `a running jump (${carry(RULES.run).toFixed(1)} tiles) clears the widest gap (${widest})`);
  assert.ok(carry(RULES.walk) + body < widest, 'a walking jump does not clear the widest gap');
  for (const gap of gaps.filter((g) => g < widest)) assert.ok(carry(RULES.walk) > gap, `a walking jump clears a gap of ${gap}`);
});

test('the same keys always give the same game', () => {
  const play = () => {
    const replay = createReplay(SCRIPT, ROWS, pocket);
    const seen = [];
    for (let now = replay.next(); now; now = replay.next()) seen.push(`${replay.world.player.x},${replay.world.player.y},${now.picture.frame}`);
    return seen.join('|');
  };
  assert.equal(play(), play());
});

test('standing, walking, running, jumping, falling and landing are each reported', () => {
  const world = createWorld(parseLevel(ROWS));
  const run = (ticks, input) => { const did = []; for (let i = 0; i < ticks; i++) did.push(...step(world, { ...none, ...input })); return did; };
  run(30, {}); // settle on the ground
  assert.deepEqual({ ...movement(world), speed: 0 }, { air: null, landing: false, speed: 0, facing: 'e' });
  run(40, { x: 1 });
  const walking = movement(world).speed;
  assert.ok(Math.abs(walking - (RULES.walk * TICKS) / 48) < 0.01, 'walking speed is the rule, in metres a second');
  run(40, { x: 1, run: true });
  assert.ok(movement(world).speed > walking, 'running is faster than walking');
  run(60, {});
  assert.equal(movement(world).speed, 0);
  assert.deepEqual(run(1, { jump: true }), ['jump']);
  run(3, { jump: true });
  assert.equal(movement(world).air, 'up');
  let did = [];
  while (movement(world).air === 'up') did = run(1, { jump: true });
  assert.equal(movement(world).air, 'down');
  while (movement(world).air) did = run(1, {});
  assert.deepEqual(did, ['land']);
  assert.equal(movement(world).landing, true);
  run(RULES.land + 1, {});
  assert.equal(movement(world).landing, false);
});

test('letting go of jump early makes a lower jump', () => {
  const top = (held) => {
    const world = createWorld(parseLevel(ROWS));
    for (let i = 0; i < 30; i++) step(world, none);
    const floor = world.player.y;
    let best = 0;
    for (let i = 0; i < 80; i++) { step(world, { ...none, jump: i < held }); best = Math.max(best, floor - world.player.y); }
    return best;
  };
  assert.ok(top(3) < top(40) - TILE, `a tap (${top(3).toFixed(0)} px) is at least a tile lower than a held jump (${top(40).toFixed(0)} px)`);
});

test('facing follows sideways travel and is kept when going straight up or down', () => {
  const world = createWorld(parseLevel(ROWS));
  const run = (ticks, input) => { for (let i = 0; i < ticks; i++) step(world, { ...none, ...input }); };
  run(30, {});
  run(20, { x: 1 });
  run(30, { x: -1 });
  assert.equal(movement(world).facing, 'w');
  run(40, {});
  run(8, { jump: true });
  assert.equal(movement(world).air, 'up');
  assert.equal(movement(world).facing, 'w', 'a jump straight up does not turn the character round');
});

// ---------- which clip the game asks for ----------

const still = { air: null, landing: false, speed: 0, facing: 'e' };

test('on the ground and moving, the moving clip plays whatever the agent is doing', () => {
  for (const state of ['idle', 'thinking', 'needs-you', 'offline']) {
    assert.equal(clipFor({ ...still, speed: 1.9 }, state, pocket.body).clip, 'locomotion.walk');
    assert.equal(clipFor({ ...still, speed: 3.2 }, state, pocket.body).clip, 'locomotion.run');
  }
});

test('standing still, the agent\'s state chooses the clip', () => {
  for (const state of ['idle', 'listening', 'thinking', 'working', 'speaking', 'needs-you', 'error', 'offline']) {
    const pose = clipFor(still, state, pocket.body);
    assert.equal(pose.clip, state);
    assert.equal(pose.from, 'state');
  }
  assert.equal(clipFor(still, 'org.example:dancing', pocket.body).clip, 'idle', 'a state the package has no clip for shows idle');
});

test('in the air the game asks for its own namespaced clips, and a package without them stands', () => {
  for (const name of [JUMP, FALL, LAND]) assert.match(name, /^org\.avatarspec\.examples:[a-z]+$/);
  assert.equal(clipFor({ ...still, air: 'up' }, 'thinking', pocket.body).clip, JUMP);
  assert.equal(clipFor({ ...still, air: 'down' }, 'thinking', pocket.body).clip, FALL);
  assert.equal(clipFor({ ...still, landing: true }, 'thinking', pocket.body).clip, LAND);
  const plain = withoutJumpClips(pocket.body);
  assert.deepEqual(Object.keys(plain.clips).filter((k) => k.includes(':')), []);
  for (const air of ['up', 'down']) {
    const pose = clipFor({ ...still, air }, 'thinking', plain);
    assert.equal(pose.clip, 'locomotion.idle');
    assert.equal(pose.from, 'fallback');
  }
  assert.equal(clipFor({ ...still, landing: true }, 'thinking', plain).clip, 'thinking', 'with no landing clip, landing is skipped');
});

test('a package with no run clip walks, and one with no clips at all still gets an answer', () => {
  const { 'locomotion.run': _run, ...clips } = pocket.body.clips;
  assert.equal(clipFor({ ...still, speed: 3.2 }, 'idle', { ...pocket.body, clips }).clip, 'locomotion.walk');
  assert.equal(clipFor(still, 'working', { ...pocket.body, clips: { 'locomotion.idle': ['idle'] } }).clip, 'locomotion.idle');
});

// ---------- the recording ----------

test('recording.json is what the game plays now', () => {
  assert.deepEqual(recording, JSON.parse(JSON.stringify(record())), 'run node tools/platformer/record.mjs and read the difference');
});

// The recording's expected pictures are filled in by running the game, so these say in words what several must be.
const at = (variant, tick) => recording.expected[variant][recording.checkpoints.findIndex((c) => c.tick === tick)];

test('the recording shows every kind of movement', () => {
  const clips = new Set(recording.expected.pocket.map((p) => p.clip));
  for (const clip of ['idle', 'locomotion.walk', 'locomotion.run', JUMP, FALL, LAND, 'thinking', 'working', 'needs-you']) assert.ok(clips.has(clip), clip);
  assert.ok(recording.checkpoints.some((c) => c.facing === 'w') && recording.checkpoints.some((c) => c.facing === 'e'));
});

test('moving and the agent\'s state are independent in the recording', () => {
  const point = (tick) => recording.checkpoints.find((c) => c.tick === tick);
  assert.equal(point(146).state, 'thinking');
  assert.deepEqual(at('pocket', 146), { clip: 'locomotion.run', frame: at('pocket', 146).frame, flip: false });
  assert.equal(point(160).state, 'thinking');
  assert.deepEqual(at('pocket', 160), { clip: JUMP, frame: 'jump-1', flip: false });
  assert.equal(at('pocket', 112).clip, 'thinking');
  assert.equal(at('pocket', 236).clip, 'working');
  assert.equal(point(450).state, 'needs-you');
  assert.equal(at('pocket', 450).clip, 'locomotion.walk');
});

test('a jump straight up keeps facing left: mirrored for one package, drawn for the other', () => {
  const point = recording.checkpoints.find((c) => c.tick === 340);
  assert.equal(point.facing, 'w');
  assert.deepEqual(at('pocket', 340), { clip: JUMP, frame: 'jump-1', flip: true });
  assert.deepEqual(at('pocket-courier', 340), { clip: JUMP, frame: 'jump-w-1', flip: false });
});

test('the package with left and right drawn apart is never flipped', () => {
  recording.expected['pocket-courier'].forEach((p, i) => {
    assert.equal(p.flip, false);
    assert.ok(p.frame.includes(`-${recording.checkpoints[i].facing}-`), `${p.frame} faces ${recording.checkpoints[i].facing}`);
  });
  recording.expected.pocket.forEach((p, i) => assert.equal(p.flip, recording.checkpoints[i].facing === 'w'));
});

test('without the jump clips the character stands in the air and nothing else changes', () => {
  recording.expected['pocket, without the jump clips'].forEach((p, i) => {
    const full = recording.expected.pocket[i];
    if ([JUMP, FALL].includes(full.clip)) assert.deepEqual(p, { clip: 'locomotion.idle', frame: 'idle-0', flip: full.flip });
    // The same clip otherwise. Its frame may differ: with no landing clip the next clip starts a little sooner.
    else if (full.clip !== LAND) assert.deepEqual([p.clip, p.flip], [full.clip, full.flip]);
    assert.ok(!p.clip.includes(':'));
  });
});

test('under reduced motion every picture is the first frame of its clip, and walking does not cycle', () => {
  recording.expected['pocket, reduced motion'].forEach((p) => {
    assert.match(p.frame, /-0$/);
    assert.ok(!['locomotion.walk', 'locomotion.run', LAND].includes(p.clip), p.clip);
  });
  assert.equal(at('pocket, reduced motion', 160).clip, JUMP, 'a jump still shows, as one still picture');
});

// ---------- the two packages ----------

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
const fits = ajv.compile(json('schema/0.1/avatar.json'));

for (const [dir, pkg] of [['pocket', pocket], ['pocket-courier', courier]]) {
  const folder = join(CHARACTERS, dir);
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(folder.length + 1).replaceAll('\\', '/'));

  test(`${dir}: avatar.json fits the 0.1 schema`, () => {
    assert.ok(fits(pkg.manifest), JSON.stringify(fits.errors));
    assert.deepEqual(pkg.manifest.levels, ['L0', 'L1', 'L2']);
    assert.equal(pkg.manifest.license.art, 'CC0-1.0');
  });

  test(`${dir}: every file is hashed in the manifest and every hash is right`, () => {
    const hashed = Object.keys(pkg.manifest.integrity).sort();
    assert.deepEqual(hashed, files.filter((f) => !['avatar.json', 'LICENCES.md'].includes(f)).sort());
    for (const path of hashed) {
      const sri = `sha256-${createHash('sha256').update(readFileSync(join(folder, path))).digest('base64')}`;
      assert.equal(pkg.manifest.integrity[path], sri, path);
    }
  });

  test(`${dir}: a still and a loop for each of the eight states`, () => {
    for (const state of json('schema/0.1/avatar.json').$defs.coreState.enum) {
      assert.ok(files.includes(pkg.manifest.assets.L0.files[state]), `still for ${state}`);
      assert.ok(files.includes(pkg.manifest.assets.L1.files[state]), `loop for ${state}`);
      assert.deepEqual(pngSize(readFileSync(join(folder, pkg.manifest.assets.L0.files[state]))), { w: 256, h: 256 });
    }
  });

  test(`${dir}: the body names a clip for standing, walking, running, each state and the three jump clips`, () => {
    const keys = Object.keys(pkg.body.clips);
    for (const key of ['locomotion.idle', 'locomotion.walk', 'locomotion.run', JUMP, FALL, LAND, ...json('schema/0.1/avatar.json').$defs.coreState.enum]) assert.ok(keys.includes(key), key);
    assert.ok(keys.length <= LIMITS.clips);
    assert.equal(pkg.body.fps, 12);
  });

  test(`${dir}: every clip has its animation in the atlas for every facing, and every frame is on the sheet`, () => {
    const suffixes = pkg.body.mirror === 'horizontal' ? [''] : pkg.body.order.map((f) => `-${f}`);
    for (const [key, [animation]] of Object.entries(pkg.body.clips)) {
      for (const suffix of suffixes) {
        const frames = pkg.atlas.anims.get(`${animation}${suffix}`);
        assert.ok(frames?.length, `${key}: ${animation}${suffix}`);
      }
    }
    const sheet = pngSize(readFileSync(join(folder, pkg.body.atlas.image)));
    assert.ok(sheet.w <= LIMITS.side && sheet.h <= LIMITS.side, 'the sheet is inside the budget');
    assert.ok(CELL <= LIMITS.frame);
    assert.equal(new Set(pkg.names).size, pkg.names.length, 'frame names are unique');
  });

  test(`${dir}: the pictures in the repository are the ones tools/platformer/draw.mjs draws`, () => {
    const { files: drawn } = build(PACKAGES.find((p) => p.dir === dir));
    assert.deepEqual([...drawn.keys()].sort(), [...files].sort());
    for (const [path, bytes] of drawn) {
      const kept = readFileSync(join(folder, path));
      if (path.endsWith('.png')) assert.ok(Buffer.from(readPng(kept).rgba).equals(Buffer.from(readPng(bytes).rgba)), `${path}: pixels`);
      else if (path.endsWith('.json') || path.endsWith('.md')) assert.equal(kept.toString('utf8'), bytes.toString('utf8'), path);
      else assert.ok(kept.equals(bytes), path);
    }
  });
}

test('no frame is cut off by the edge of its cell', () => {
  const LINE = [0x23, 0x21, 0x3a, 0xff];
  const k = CELL / 48; // sheet px per art px
  for (const pkg of PACKAGES) {
    const { sheet, files } = build(pkg);
    const atlas = JSON.parse(files.get('body/sheet.json').toString('utf8'));
    for (const { filename, frame } of atlas.frames) {
      // One art pixel of the frame, as [r, g, b, a].
      const at = (ax, ay) => { const i = ((frame.y + ay * k) * sheet.w + frame.x + ax * k) * 4; return [...sheet.rgba.subarray(i, i + 4)]; };
      for (let n = 0; n < 48; n++) {
        // Anything that touches an edge must be the dark outline: colour there means the outline fell outside.
        for (const [x, y, edge] of [[n, 0, 'top'], [0, n, 'left'], [47, n, 'right']]) {
          const c = at(x, y);
          if (c[3]) assert.deepEqual(c, LINE, `${pkg.dir} ${filename}: colour on the ${edge} edge at ${x}, ${y}`);
        }
        assert.equal(at(n, 47)[3], 0, `${pkg.dir} ${filename}: something under the feet at ${n}, 47`);
      }
    }
  }
});

test('a picture that is mirrored carries no letters, which would read backwards', () => {
  const frames = (dir) => { const { sheet, files } = build(PACKAGES.find((p) => p.dir === dir)); return { sheet, atlas: JSON.parse(files.get('body/sheet.json').toString('utf8')) }; };
  const cut = ({ sheet, atlas }, name) => {
    const { frame } = atlas.frames.find((f) => f.filename === name);
    const rows = [];
    for (let y = 0; y < frame.h; y++) rows.push(Buffer.from(sheet.rgba.subarray(((frame.y + y) * sheet.w + frame.x) * 4, ((frame.y + y) * sheet.w + frame.x + frame.w) * 4)));
    return Buffer.concat(rows);
  };
  const mirrored = frames('pocket');
  assert.ok(cut(mirrored, 'sleep-0').equals(cut(mirrored, 'sleep-1')), 'the mirrored package has no "z" to tell its two sleep frames apart');
  const drawn = frames('pocket-courier');
  assert.ok(!cut(drawn, 'sleep-w-0').equals(cut(drawn, 'sleep-w-1')), 'the package drawn both ways keeps its "z"');
});

test('the ends of the level stop the body a tile short, so its picture is never cut off', () => {
  const world = createWorld(parseLevel(ROWS));
  for (let i = 0; i < 200; i++) step(world, { ...none, x: -1, run: true });
  assert.equal(world.player.x, TILE);
});

test('the two drawings differ only where they should: one set of frames mirrored, or both sides drawn', () => {
  assert.deepEqual([pocket.body.order, pocket.body.mirror], [['e'], 'horizontal']);
  assert.deepEqual([courier.body.order, courier.body.mirror], [['e', 'w'], 'none']);
  assert.equal(courier.names.length, pocket.names.length * 2);
  assert.notEqual(pocket.manifest.id, courier.manifest.id);
});

test('nothing in the example reaches outside its own site', () => {
  const page = readFileSync(join(ROOT, 'demo/platformer/index.html'), 'utf8');
  assert.match(page, /default-src 'none'/);
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/.test(page), 'no inline script');
  assert.ok(!/\sstyle=/.test(page), 'no inline style');
  for (const file of readdirSync(join(ROOT, 'demo/platformer')).filter((f) => f.endsWith('.js'))) {
    const code = readFileSync(join(ROOT, 'demo/platformer', file), 'utf8');
    assert.ok(!/https?:\/\//.test(code.replace(/^\s*\/\/.*$/gm, '')), `${file} names no outside address`);
  }
});
