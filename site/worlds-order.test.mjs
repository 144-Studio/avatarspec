// On the site the 3D world stands first, with its title and text below. Tab follows the page's source, so the links have to come after the world there too (#84).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

for (const path of ['demo/worlds/index.html', 'demo/worlds/corner/index.html']) {
  test(`${path}: every link comes after the scene's buttons`, () => {
    const body = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').split('<main>')[1];
    assert.ok(body.includes('<button') && body.includes('<a '));
    assert.ok(body.indexOf('<a ') > body.lastIndexOf('</button>'));
  });
}
