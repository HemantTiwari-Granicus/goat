#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { c5Input } from './c5-input.mjs';
import { renderBrief } from '../render.mjs';

const outPath = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), 'c5-rendered.md');
writeFileSync(outPath, renderBrief(c5Input));
process.stdout.write(`${outPath}\n`);
