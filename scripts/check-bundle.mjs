#!/usr/bin/env node
/**
 * Bundle-size budget gate (#44). Fails when a produced chunk exceeds its
 * raw-size budget. Budgets are set from the measured build (2026-12-10,
 * after the manualChunks split in vite.config.ts) with headroom for normal
 * growth — raise a budget deliberately in the same PR that needs it, with
 * a reason in the PR description.
 *
 * Measured at budget-setting time (raw / gzip):
 *   three  669.84 kB / 172.86 kB   (three.js core)
 *   react  140.88 kB /  45.26 kB   (react + react-dom)
 *   index  248.34 kB /  80.09 kB   (app code + zustand + @react-three/*)
 *
 * Usage: npm run build && npm run check:bundle
 */
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const DIST = 'dist/assets';

/** Raw-size budget per chunk in kB; matched by filename prefix (hash stripped). */
const BUDGETS_KB = {
  three: 750,
  react: 175,
  default: 300, // app chunk + any future vendor split (bump consciously)
};

const files = readdirSync(DIST).filter((f) => f.endsWith('.js'));
if (files.length === 0) {
  console.error('check-bundle: no JS chunks in dist/assets — run `npm run build` first.');
  process.exit(1);
}

const kb = (n) => (n / 1024).toFixed(1);
const pad = (s, n) => String(s).padEnd(n);

let failed = false;
const rows = [];
for (const f of files.sort()) {
  const buf = readFileSync(join(DIST, f));
  const chunk = f.replace(/-[A-Za-z0-9_]{8}\.js$/, '').replace(/\.js$/, '');
  const budgetKb = BUDGETS_KB[chunk] ?? BUDGETS_KB.default;
  const over = buf.length > budgetKb * 1024;
  if (over) failed = true;
  rows.push({ chunk, file: f, raw: buf.length, gz: gzipSync(buf, { level: 6 }).length, budgetKb, over });
}

console.log(pad('chunk', 12), pad('raw', 12), pad('gzip', 12), pad('budget', 10), 'status');
for (const r of rows) {
  console.log(pad(r.chunk, 12), pad(`${kb(r.raw)} kB`, 12), pad(`${kb(r.gz)} kB`, 12), pad(`${r.budgetKb} kB`, 10), r.over ? 'OVER BUDGET' : 'ok');
}

if (failed) {
  console.error('\ncheck-bundle: chunk(s) over budget. Reduce the size, or raise the budget deliberately in this PR with a reason.');
  process.exit(1);
}
console.log('\ncheck-bundle: all chunks within budget.');