#!/usr/bin/env node
import { run } from './main.mjs';

const result = run(process.argv.slice(2));
process.stdout.write(result.out);
process.stderr.write(result.err);
process.exitCode = result.code; // not exit(), which can cut off text that goes to a pipe
