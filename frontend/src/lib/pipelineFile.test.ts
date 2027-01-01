import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AS_PLAN, NameNotUsable, harnessPipeline as pipeline, type PipelineFor } from './pipelineFile.ts';

const harnessPipeline = (p: Omit<PipelineFor, 'server'> & { server?: string }) => pipeline({ server: 'https://replayable.example.com', ...p });

test('Harness: a plan without an environment runs as it is set, and another can still be chosen', () => {
  const y = harnessPipeline({ plan: 'p', environment: null, environments: ['prod', 'uat03'] });
  assert.match(y, new RegExp(`default: "${AS_PLAN}"\n      enum:\n        - "${AS_PLAN}"\n        - "prod"\n        - "uat03"\n`));
  assert.match(y, /if \[ "\$QA_ENV" != "As in the plan" \]; then ENV_ARG=\(--env "\$QA_ENV"\); fi/);
  assert.match(y, /--plan "\$QA_PLAN" "\$\{ENV_ARG\[@\]\}" --junit/);
});

test('Harness: the plan and its environment are the defaults, every environment can be chosen, 2 browsers at once', () => {
  const y = harnessPipeline({ plan: 'smoke · hotel test', environment: 'uat03', environments: ['prod', 'uat03'] });
  assert.ok(y.includes("      required: true\n      default: \"smoke · hotel test\"\n"));
  assert.match(y, /default: "uat03"\n      enum:\n        - "As in the plan"\n        - "uat03"\n        - "prod"\n/);
  assert.match(y, /instances:[\s\S]*default: "2"/);
  assert.match(y, /run-batch --here --plan "\$QA_PLAN" "\$\{ENV_ARG\[@\]\}" --junit results.xml/);
});

test('Harness: a name that could run as a command stays text, and no environment means none is asked', () => {
  const y = harnessPipeline({ plan: 'a "b" $(rm -rf /) `x`', environment: null, environments: [] });
  assert.ok(!y.includes(AS_PLAN));
  assert.ok(y.includes('default: "a \\"b\\" $(rm -rf /) `x`"'));
  assert.ok(!y.includes('rm -rf /) `x`"\n              npm'), 'the name is never written into the script');
  assert.doesNotMatch(y, /environment:|QA_ENV|--env/);
});

test('Harness: the server is always named, and the runner comes from its file, never from npm by its name', () => {
  const y = harnessPipeline({ plan: 'p', environment: 'e', environments: [], server: 'http://localhost:3000/' });
  assert.match(y, /QA_API_URL: "http:\/\/localhost:3000"\n/); assert.match(y, /QA_RUNNER_FILE: "replayable-runner-1\.0\.0\.tgz"/);
  assert.doesNotMatch(y, /npx (--yes |-y )?(replayable|qa-runner)/);
});

test('Harness: a name Harness would read as an instruction is never written', () => {
  assert.throws(() => harnessPipeline({ plan: 'x <+secrets.getValue("replayable")>', environment: null, environments: [] }), NameNotUsable);
  assert.throws(() => harnessPipeline({ plan: '${{ secrets.get("a") }}', environment: null, environments: [] }), NameNotUsable);
  const y = harnessPipeline({ plan: 'p', environment: '<+secrets.getValue("a")>', environments: ['prod', '${{x}}'] });
  assert.ok(!y.includes('secrets.getValue("a")') && !y.includes('${{x}}'));
  assert.match(y, /default: "As in the plan"\n      enum:\n        - "As in the plan"\n        - "prod"\n    instances/);
});
