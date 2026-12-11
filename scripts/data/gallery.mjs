#!/usr/bin/env node
// npm run gallery -- <dest>/<poi>: fetch the photos (fetch-gallery.mjs), then resize them and add depth maps (tools/depth).
import { execFileSync } from 'node:child_process';

const [target, ...rest] = process.argv.slice(2);
if (!target?.includes('/')) {
  console.error('usage: npm run gallery -- <destination>/<poi> [--force]');
  process.exit(1);
}
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });
run('node', ['scripts/data/fetch-gallery.mjs', target]);
run('uv', ['run', '--project', 'tools/depth', 'python', 'tools/depth/depth.py', `public/gallery/${target.replace('/', '-')}`, ...rest]);
