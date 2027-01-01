// A whole pipeline file for a batch plan, to paste into the build system: the plan, its environment and the
// number of browsers at once are asked when the pipeline is started, with this plan's values as defaults.
// Harness: its newer YAML (`pipeline.inputs`, read as ${{inputs.x}}), checked against harness/harness-schema
// v1/pipeline.json. Names go in double-quoted YAML (JSON is valid YAML), and reach the command only through
// environment variables in double quotes, so a name can never run as a command.

import { CLI_COMMAND, CLI_FILE } from './commandLine.ts';

export const DEFAULT_PARALLEL = 2;
/** The environment choice that names none: the plan's own (its environment, or each test as recorded). */
export const AS_PLAN = 'As in the plan';

export interface PipelineFor { plan: string; environment: string | null; environments: string[]; /** The dashboard's address, as the build machine reaches it. */ server: string }

const q = (s: string) => JSON.stringify(s);
// Harness works out <+…> and ${{…}} wherever they stand, quotes or not: a name written with them could read
// a secret of the pipeline. Such an environment is left out; such a plan is not written at all.
const EXPRESSION = /<\+|\$\{\{/;
export class NameNotUsable extends Error {}

export function harnessPipeline({ plan, environment, environments, server }: PipelineFor): string {
  if (EXPRESSION.test(plan)) throw new NameNotUsable('This plan’s name has “<+” or “${{”, which Harness reads as an instruction. Rename the plan, then copy again.');
  const named = [...new Set([...(environment ? [environment] : []), ...environments])].filter(e => !EXPRESSION.test(e));
  if (environment && EXPRESSION.test(environment)) environment = null;
  const withEnv = named.length > 0;
  const envs = [AS_PLAN, ...named];
  const lines = [
    '# Runs a Replayable batch plan on the pipeline\'s own machine, not on the server\'s runner.',
    '# Pressing Run asks for the inputs below; what is not changed keeps its default.',
    '# Needs: a pipeline key (Replayable: Settings, API keys) in a Harness secret named replayable, and the',
    `# runner's file (npm run build:runner in the Replayable repository makes ${CLI_FILE})`,
    '# in the repository this pipeline checks out. QA_RUNNER_FILE may also be an https address of that file.',
    'pipeline:',
    '  name: Replayable tests',
    '  inputs:',
    '    plan:',
    '      type: string',
    '      description: Batch plan, named exactly as in Replayable',
    '      required: true',
    `      default: ${q(plan)}`,
    ...(withEnv ? [
      '    environment:',
      '      type: string',
      '      description: Replayable environment to test',
      '      required: true',
      `      default: ${q(environment || AS_PLAN)}`,
      '      enum:',
      ...envs.map(e => `        - ${q(e)}`),
    ] : []),
    '    instances:',
    '      type: string',
    '      description: Browsers open at the same time (2 suits a standard machine; each group uses one)',
    '      required: true',
    `      default: "${DEFAULT_PARALLEL}"`,
    '      enum: ["1", "2", "3", "4", "5", "6", "7", "8"]',
    '    time_limit:',
    '      type: string',
    '      description: Give up after this many minutes',
    '      default: "60"',
    '  stages:',
    '    - id: test',
    '      name: test',
    '      steps:',
    '        - id: run_replayable_tests',
    '          name: run-replayable-tests',
    '          run:',
    '            shell: bash',
    '            env:',
    '              QA_CI_KEY: <+secrets.getValue("replayable")>',
    '              QA_PLAN: ${{inputs.plan}}',
    ...(withEnv ? ['              QA_ENV: ${{inputs.environment}}'] : []),
    '              QA_PARALLEL: ${{inputs.instances}}',
    '              QA_BATCH_TIMEOUT_MINUTES: ${{inputs.time_limit}}',
    `              QA_API_URL: ${q(server.replace(/\/+$/, ''))}`,
    `              QA_RUNNER_FILE: ${q(CLI_FILE)}`,
    '              NODE_USE_ENV_PROXY: "1"',
    '            script: |',
    '              # Without the plan or the environment it stops, so it never tests the wrong one',
    '              missing() { case "${!1:-}" in ""|null|*inputs.*) return 0;; *) return 1;; esac; }',
    `              for name in QA_PLAN${withEnv ? ' QA_ENV' : ''}; do if missing $name; then echo "The input for $name did not reach this step"; exit 1; fi; done`,
    `              if missing QA_PARALLEL; then export QA_PARALLEL=${DEFAULT_PARALLEL}; fi`,
    '              if missing QA_BATCH_TIMEOUT_MINUTES; then export QA_BATCH_TIMEOUT_MINUTES=60; fi',
    `              echo "Plan: $QA_PLAN${withEnv ? ' | Environment: $QA_ENV' : ''} | Browsers at once: $QA_PARALLEL | Time limit: $QA_BATCH_TIMEOUT_MINUTES min"`,
    '              if [ -z "${QA_CI_KEY:-}" ]; then echo "The Replayable key did not reach this step (secret replayable)"; exit 1; fi',
    '              if ! command -v node >/dev/null; then echo "This machine has no Node.js: use Node.js 20 or newer"; exit 1; fi',
    `              node -e 'fetch(process.argv[1] + "/health").then(r => console.log("Replayable answers:", r.status), e => { const c = e.cause || e; console.log("Replayable cannot be reached from this machine:", c.code || "", c.message || ""); process.exit(1); })' "$QA_API_URL" || exit 1`,
    ...(withEnv ? [`              ENV_ARG=(); if [ "$QA_ENV" != "${AS_PLAN}" ]; then ENV_ARG=(--env "$QA_ENV"); fi`] : []),
    '              case "$QA_RUNNER_FILE" in',
    '                https://*) RUNNER="$QA_RUNNER_FILE";;',
    '                *) if [ ! -f "$QA_RUNNER_FILE" ]; then echo "The runner is not here: put $QA_RUNNER_FILE in the repository this pipeline checks out"; exit 1; fi',
    '                   RUNNER="$(cd "$(dirname "$QA_RUNNER_FILE")" && pwd)/$(basename "$QA_RUNNER_FILE")";;',
    '              esac',
    '              npx --yes playwright@1.62.1 install --with-deps chromium',
    // In the home folder, not globally: a build machine's user may not write there.
    '              npm install --no-audit --no-fund --prefix "$HOME/.replayable-runner" "$RUNNER" || exit 1',
    `              "$HOME/.replayable-runner/node_modules/.bin/${CLI_COMMAND}" run-batch --here --plan "$QA_PLAN"${withEnv ? ' "${ENV_ARG[@]}"' : ''} --junit results.xml`,
    '            report:',
    '              type: junit',
    '              path:',
    '                - results.xml',
    '',
  ];
  return lines.join('\n');
}
