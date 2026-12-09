#!/usr/bin/env node
// The feature guide (frontend/src/lib/featureGuide.ts, the dashboard's /guide page) as
// Markdown, for a document or an email:
//   node --experimental-strip-types --no-warnings scripts/print-feature-guide.mjs > guide.md
import { FEATURE_GUIDE } from '../frontend/src/lib/featureGuide.ts';

const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const out = [];
for (const s of FEATURE_GUIDE) {
  out.push(`### ${s.title}`, '', `Where: ${s.where}.`, '', s.intro, '', '| What | What it does | How |', '| --- | --- | --- |');
  for (const i of s.items) {
    const does = [i.does, i.example ? `In a test it reads: ${i.example}.` : '', i.more || ''].filter(Boolean).join(' ');
    const how = i.how.length === 1 ? i.how[0] : i.how.map((h, k) => `${k + 1}. ${h}`).join(' ');
    out.push(`| **${cell(i.name)}** | ${cell(does)} | ${cell(how)} |`);
  }
  out.push('');
}
process.stdout.write(out.join('\n'));
