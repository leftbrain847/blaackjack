#!/usr/bin/env node
// Rebuild src/tables.data.mjs: basic strategy and edge by true count for every rule set the settings offer.
//   node tools/gen_tables.mjs          (about 2 minutes)
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { rulesKey } from '../src/config.mjs';
import { SETTINGS } from '../src/settings.mjs';
import { makeChart, makeEdges } from '../src/strategy.mjs';

const tables = {};
for (const { value: decks } of SETTINGS.choices.decks.options)
  for (const h17 of [true, false])
    for (const surrender of [true, false]) {
      const rules = { decks, h17, surrender };
      tables[rulesKey(rules)] = { ...makeChart(rules), edge: makeEdges(rules) };
      console.log(rulesKey(rules));
    }
const body = Object.entries(tables).map(([k, t]) => `  '${k}': ${JSON.stringify(t)},`).join('\n');
writeFileSync(
  fileURLToPath(new URL('../src/tables.data.mjs', import.meta.url)),
  `// Made by tools/gen_tables.mjs from the solver in ev.mjs. Don't edit by hand.\n// Key: decks, H/S = dealer hits/stands on soft 17, R/N = late surrender or not. Cells are explained in strategy.mjs.\nexport const TABLES = {\n${body}\n};\n`,
);
