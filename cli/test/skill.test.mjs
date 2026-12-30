// The skill follows the Agent Skills format, is the only one here, and says the same as the guide and the tool.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { lstatSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { schema } from '../../conformance/manifest-schema.mjs';

const ROOT = join(import.meta.dirname, '../..'), SKILL = join(ROOT, 'skills/make-an-avatar');
const text = readFileSync(join(SKILL, 'SKILL.md'), 'utf8');
const [, front, body] = /^---\n([^]*?)\n---\n([^]*)$/.exec(text);
const fields = Object.fromEntries(front.split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 2)]));
const rows = (md) => Object.fromEntries([...md.matchAll(/^\| `([a-z-]+)(?:\.svg)?` \| (.*) \|$/gm)].map((m) => [m[1], m[2].replaceAll('’', "'")]));

test('SKILL.md has the fields and the size that agents expect', () => {
  assert.deepEqual(Object.keys(fields), ['name', 'description', 'license', 'compatibility']); // no allowed-tools: the person decides
  assert.equal(fields.name, 'make-an-avatar');
  assert.ok(fields.description.length <= 1024 && fields.compatibility.length <= 500 && body.split('\n').length < 500);
  for (const v of Object.values(fields)) assert.doesNotMatch(v, /: |\s#/, 'plain YAML text');
});
test('the skill names every state, with the guide’s own words', () => {
  const guide = rows(readFileSync(join(ROOT, 'site/content/authors.md'), 'utf8')), mine = rows(body);
  assert.deepEqual(Object.keys(mine), schema.$defs.coreState.enum);
  for (const [state, words] of Object.entries(mine)) assert.ok(guide[state].startsWith(words), state);
});
test('there is one SKILL.md in this repository and its packages, because an installer offers every one', () => {
  const found = [];
  const visit = (dir) => {
    for (const name of readdirSync(join(ROOT, dir))) {
      if (['node_modules', '.git', '.temp', 'dist', 'joined'].includes(name)) continue;
      const p = dir ? `${dir}/${name}` : name, st = lstatSync(join(ROOT, p));
      if (st.isDirectory()) visit(p); else if (name === 'SKILL.md') found.push(p);
    }
  };
  visit('');
  assert.deepEqual(found, ['skills/make-an-avatar/SKILL.md']);
});
test('the skill’s copy of the tool is the same file, and its commands work from the skill’s folder', () => {
  assert.ok(readFileSync(join(SKILL, 'scripts/avatar.mjs')).equals(readFileSync(join(ROOT, 'cli/avatar.mjs'))));
  const box = mkdtempSync(join(tmpdir(), 'avatar-skill-'));
  try {
    const run = (...args) => spawnSync(process.execPath, ['scripts/avatar.mjs', ...args], { cwd: SKILL, encoding: 'utf8' }).status;
    assert.equal(run('new', join(box, 'a')), 0);
    assert.equal(run('check', join(box, 'a')), 0);
    for (const [, command] of body.matchAll(/node scripts\/avatar\.mjs ([a-z]+)/g)) assert.ok(['new', 'build', 'preview', 'check', 'help'].includes(command), command);
  } finally { rmSync(box, { recursive: true, force: true }); }
});
