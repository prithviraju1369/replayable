import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { shellWord } from './shellWord.ts';

test('a name in a copied command reaches the command as it is written, and never runs', () => {
  assert.equal(shellWord('Hotel search · UAT03'), '"Hotel search · UAT03"');
  for (const name of ['Hotel search', '$(echo ran)', '`echo ran`', `it's "quoted"`, '$HOME', 'a\\', 'a; echo ran', 'wow!', "'; echo ran; '", 'two\nlines']) {
    assert.equal(execFileSync('sh', ['-c', `printf %s ${shellWord(name)}`], { encoding: 'utf8' }), name);
  }
});
