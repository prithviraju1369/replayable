#!/usr/bin/env node
// The guide (frontend/src/lib/featureGuide.ts, the dashboard's /guide page) as Markdown,
// for a document or an email, in the page's own order:
//   node --experimental-strip-types --no-warnings scripts/print-feature-guide.mjs > guide.md
import { FEATURE_GUIDE, HOW_IT_WORKS, WHAT_IS_FREE, WHO_MAY, GUIDE_PARTS, FIRST_TESTS, FIRST_TESTS_NEXT, CAN_TEST, NOT_FOR, WORKS_WITH, SET_UP, QA_WORDS } from '../frontend/src/lib/featureGuide.ts';

const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const out = ['# How to use Replayable', ''];

out.push('## How it works', '');
HOW_IT_WORKS.forEach((h, n) => out.push(`${n + 1}. **${h.title}** (${h.where}). ${h.text}`));
out.push('', WHAT_IS_FREE, '');

out.push('## The parts of Replayable, and what each is for', '');
for (const p of GUIDE_PARTS) out.push(`### ${p.name} (${p.when})`, '', p.forWhat, '', ...p.does.map(d => `- ${d}`), '', `How to get it: ${p.get}`, '');

out.push('## Your first five tests', '');
for (const t of FIRST_TESTS) out.push(`### ${t.title}`, '', ...t.record.map(r => `- Record: ${r}`), ...t.check.map(r => `- Check: ${r}`), ...(t.tip ? ['', t.tip] : []), '');
out.push(FIRST_TESTS_NEXT, '');

out.push('## What you can test', '', '| You want to be sure that… | Use |', '| --- | --- |');
for (const c of CAN_TEST) out.push(`| **${cell(c.want)}** | ${cell(c.use)} |`);
out.push('', NOT_FOR, '');

out.push('## Everything a test can do', '');
for (const s of FEATURE_GUIDE) {
  out.push(`### ${s.title}`, '', `Where: ${s.where}.`, '', s.intro, '', '| What | What it does | How |', '| --- | --- | --- |');
  for (const i of s.items) {
    const does = [i.does, i.example ? `In a test it reads: ${i.example}.` : '', i.more || ''].filter(Boolean).join(' ');
    const how = i.how.length === 1 ? i.how[0] : i.how.map((h, k) => `${k + 1}. ${h}`).join(' ');
    out.push(`| **${cell(i.name)}** | ${cell(does)} | ${cell(how)} |`);
  }
  out.push('');
}

out.push('## Works with your other tools', '', '| Tool, and what you get | Where it is set up, and who may | Where you use it |', '| --- | --- | --- |');
for (const w of WORKS_WITH) out.push(`| **${cell(w.name)}** ${cell(w.gives)} | ${cell(w.setUp)} ${cell(w.who)} | ${cell(w.use)} |`);
out.push('');

out.push('## Where things are set up', '', WHO_MAY, '');
for (const g of SET_UP) {
  out.push(`### ${g.title}`, '', g.intro, '', '| What | Where |', '| --- | --- |');
  for (const r of g.rows) out.push(`| ${cell(r.what)} | ${cell(r.where)}${r.who ? ` (${cell(r.who)})` : ''} |`);
  out.push('');
}

out.push('## Words a tester may know', '', '| The word you know | Here it is called | Where |', '| --- | --- | --- |');
for (const w of QA_WORDS) out.push(`| ${cell(w.term)} | ${cell(w.here)} | ${cell(w.where)} |`);
out.push('');
process.stdout.write(out.join('\n'));
