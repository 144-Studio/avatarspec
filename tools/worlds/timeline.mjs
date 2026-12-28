// Prints who does what and when in a performance file, for editing a script.
//   node tools/worlds/timeline.mjs [file]

import { readFileSync } from 'node:fs';
import { openPerformance } from '../../demo/worlds/runtime/performance.js';

const show = openPerformance(readFileSync(process.argv[2] || new URL('../../demo/worlds/performances/courtyard-walk.ndjson', import.meta.url), 'utf8'));
for (const e of show.events) {
  if (e.type !== 'act.intent') continue;
  const ends = show.events.find((r) => r.type === 'act.result' && r.agent === e.agent && r.data.id === e.data.id && !['accepted', 'running'].includes(r.data.status));
  const p = show.poseAt(e.agent, e.at / 1000);
  if (e.data.verb === 'look-at' && !process.argv.includes('--all')) continue;
  console.log(`${(e.at / 1000).toFixed(1).padStart(5)} → ${ends ? (ends.at / 1000).toFixed(1).padStart(5) : '  ?  '}  ${e.agent.padEnd(8)} ${e.data.verb} ${JSON.stringify(e.data.target ?? null)}  from ${p.x.toFixed(1)}, ${p.z.toFixed(1)}${ends?.data.reason ? `  ${ends.data.status}: ${ends.data.reason}` : ''}`);
}
