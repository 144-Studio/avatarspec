import { join } from 'node:path';
import type { NextConfig } from 'next';

export default {
  output: 'export',
  trailingSlash: true,
  // A fixed id, so two builds of one commit are the same file for file.
  generateBuildId: () => 'site',
  // The pages and their rules come from the repository, two folders up.
  turbopack: { root: join(import.meta.dirname, '../..') },
} satisfies NextConfig;
