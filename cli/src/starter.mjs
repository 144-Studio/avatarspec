// The starter's eight pictures, by state. cli/build.mjs puts them inside the one-file tool.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { schema } from '../../conformance/manifest-schema.mjs';

export const starter = Object.fromEntries(schema.$defs.coreState.enum.map((s) => [s, readFileSync(join(import.meta.dirname, '../starter', `${s}.svg`), 'utf8')]));
