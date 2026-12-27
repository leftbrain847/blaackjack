#!/usr/bin/env node
// Build Blackjack as one self-contained page: dist/blackjack.html (CSS and JS inlined, nothing fetched).
//   node scripts/build.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const BUILD = { src: 'src', out: 'dist/blackjack.html', modules: ['config.mjs', 'cards.mjs', 'ev.mjs', 'strategy.mjs', 'tables.data.mjs', 'settings.mjs', 'game.mjs', 'coach.mjs', 'report.mjs', 'ui.mjs'] };

// Turns the ES modules into one classic script: drops local imports and `export` keywords, wraps it in a scope.
export function bundle(sources) {
  const body = sources
    .map((s) => s.replace(/^import\s[^;]+from\s+['"]\.\/[^'"]+['"];?\s*$/gm, '').replace(/^export\s+(?=(const|function|let|class|async)\b)/gm, ''))
    .join('\n');
  return `(() => {\n'use strict';\n${body}\n})();`;
}

// One shared scope means a second function of the same name would silently replace the first, so that fails the build.
export function duplicateNames(sources) {
  const seen = new Set();
  const twice = new Set();
  for (const s of sources)
    for (const [, name] of s.matchAll(/^(?:export\s+)?(?:async\s+)?(?:const|let|class|function)\s+([\w$]+)/gm)) (seen.has(name) ? twice : seen).add(name);
  return [...twice];
}

export function build(root) {
  const src = (f) => readFileSync(join(root, BUILD.src, f), 'utf8');
  const sources = BUILD.modules.map(src);
  const twice = duplicateNames(sources);
  if (twice.length) throw new Error(`the same top-level name is used in two modules: ${twice.join(', ')}`);
  const script = bundle(sources);
  if (script.includes('</script')) throw new Error('script text contains </script');
  const html = src('page.html').replace('/*STYLE*/', () => src('style.css').trim()).replace('/*SCRIPT*/', () => script);
  const out = join(root, BUILD.out);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  console.log(`built: ${build(root)}`);
}
