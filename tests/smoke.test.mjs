// End to end: build the page from a clean tree and check it is one self-contained file that parses.
import { test } from 'node:test';
import assert from 'node:assert';
import { cpSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { build, duplicateNames } from '../scripts/build.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('build makes one self-contained page', () => {
  const root = mkdtempSync(join(tmpdir(), 'bj-'));
  cpSync(join(ROOT, 'src'), join(root, 'src'), { recursive: true });
  const html = readFileSync(build(root), 'utf8');
  assert.match(html, /<title>Blackjack<\/title>/);
  assert.ok(!html.includes('/*STYLE*/') && !html.includes('/*SCRIPT*/'));
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href=|@import|url\(\s*['"]?https?:/i, 'nothing fetched from elsewhere');
  const js = html.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.doesNotMatch(js, /^\s*(import|export)\s/m, 'modules were bundled');
  assert.doesNotMatch(html, /sprint-public/i);
  new vm.Script(js);
});

test('the build refuses two modules that share a name', () => {
  assert.deepEqual(duplicateNames(['export function draw() {}\nconst a = 1;', 'async function draw() {}\n  const a = 2;']), ['draw']);
});
