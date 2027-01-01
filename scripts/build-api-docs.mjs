#!/usr/bin/env node
// Writes site/docs.html (the server's /docs page) from the published operations in
// backend/src/lib/apiReference.js, the same list the OpenAPI document and the MCP tools
// come from. The page has no build step, so it is generated here and committed:
//   node scripts/build-api-docs.mjs           write it
//   node scripts/build-api-docs.mjs --check   fail when the committed page is out of date
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OPERATIONS } from '../backend/src/lib/apiReference.js';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'site', 'docs.html');
// The address of a server on this computer; another server's is its own address plus /api.
const API = 'http://localhost:5001/api';
const DASHBOARD = 'http://localhost:3000';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// `code` spans in descriptions are written with backticks.
const prose = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
const typeOf = (p) => (p.schema.enum ? p.schema.enum.map((v) => `<code>${esc(v)}</code>`).join(' | ') : p.schema.type === 'boolean' ? '<code>true</code> | <code>false</code>' : p.schema.type === 'array' ? 'list of ids' : p.schema.format === 'uuid' ? 'id' : 'text');
const KEY_NAMES = { org: 'organization', ci: 'CI', worker: 'worker' };

function operation(op) {
  // The body of the example call: the required fields, or the operation's own example where none is required by itself (`exampleBody`).
  const curlBody = op.exampleBody ? JSON.stringify(op.exampleBody).slice(1, -1) : op.params.filter((p) => p.in === 'body' && p.required).map((p) => `"${p.name}":"…"`).join(',');
  const curlPath = op.path + (op.params.some((p) => p.in === 'query' && p.required) ? `?${op.params.filter((p) => p.in === 'query' && p.required).map((p) => `${p.name}=…`).join('&')}` : '');
  const curl = `curl ${op.method === 'GET' ? '' : `-X ${op.method} `}${API}${curlPath} \\\n  -H "Authorization: Bearer $REPLAYABLE_KEY"${op.method === 'GET' || op.method === 'DELETE' ? '' : ` \\\n  -H "Content-Type: application/json" -d '{${curlBody}}'`}`;
  const rows = op.params.map((p) => `<tr><th scope="row"><code>${esc(p.name)}</code></th><td>${p.in}</td><td>${typeOf(p)}</td><td>${p.required ? 'Required. ' : ''}${prose(p.description)}${p.schema.default ? ` Default <code>${esc(p.schema.default)}</code>.` : ''}</td></tr>`).join('\n            ');
  return `
      <article class="op" id="${esc(op.tool || op.id)}">
        <h3>${esc(op.summary)}</h3>
        <p class="op-line"><span class="method method-${op.method.toLowerCase()}">${op.method}</span> <code>${esc(op.path)}</code> ${op.tool ? `<span class="op-tool">MCP tool <code>${esc(op.tool)}</code></span>` : '<span class="op-tool">API only</span>'}</p>
        <p>${prose(op.description)}</p>
        <p class="op-keys">Keys that may call it: ${op.keys.map((k) => KEY_NAMES[k]).join(', ')}.${op.oneOf ? ` Give exactly one of ${op.oneOf.map((n) => `<code>${n}</code>`).join(', ').replace(/, (?=[^,]*$)/, ' and ')}.` : ''}</p>${op.params.length ? `
        <div class="table-wrap"><table>
          <thead><tr><th scope="col">Parameter</th><th scope="col">In</th><th scope="col">Type</th><th scope="col">Meaning</th></tr></thead>
          <tbody>
            ${rows}
          </tbody>
        </table></div>` : ''}
        <pre class="spec">${esc(curl)}</pre>
        <details><summary>Example answer</summary><pre class="spec">${esc(JSON.stringify(op.example, null, 2))}</pre></details>
      </article>`;
}

export function render(operations = OPERATIONS) {
  const toc = operations.map((op) => `<tr><th scope="row"><a href="#${esc(op.tool || op.id)}">${esc(op.summary)}</a></th><td><span class="method method-${op.method.toLowerCase()}">${op.method}</span> <code>${esc(op.path)}</code></td><td>${op.tool ? `<code>${esc(op.tool)}</code>` : 'API only'}</td></tr>`).join('\n            ');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Replayable: install, API and MCP server</title>
  <meta name="description" content="How to install the Replayable recorder and desktop app, and how to run recorded tests and read results from scripts, CI pipelines or AI assistants.">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="alternate" type="application/json" href="${API}/openapi.json" title="OpenAPI document">
  <style>
    :root { color-scheme: light dark; --ink: #1d2430; --muted: #5b6577; --line: #dde2ea; --bg: #ffffff; --raised: #f5f7fa; --brand: #3654d1; }
    @media (prefers-color-scheme: dark) { :root { --ink: #e6e9ef; --muted: #a3acbb; --line: #2c3340; --bg: #14181f; --raised: #1b2029; --brand: #8ea2ff; } }
    body { margin: 0; font: 16px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--ink); background: var(--bg); }
    a { color: var(--brand); }
    .wrap { max-width: 980px; margin: 0 auto; padding: 0 20px; }
    header.top { border-bottom: 1px solid var(--line); padding: 14px 0; }
    header.top .wrap { display: flex; gap: 18px; align-items: center; flex-wrap: wrap; }
    header.top b { font-size: 18px; margin-right: auto; }
    h1 { font-size: 34px; line-height: 1.2; margin: 36px 0 8px; }
    h2 { margin-top: 48px; padding-top: 8px; border-top: 1px solid var(--line); }
    .lead { color: var(--muted); font-size: 18px; }
    code { font: 14px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; background: var(--raised); padding: 1px 4px; border-radius: 4px; }
    pre.spec { background: var(--raised); border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; overflow-x: auto; font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; }
    .table-wrap { overflow-x: auto; }
    table { border-collapse: collapse; width: 100%; font-size: 14px; }
    th, td { text-align: left; vertical-align: top; padding: 6px 8px; border-bottom: 1px solid var(--line); }
    .op { border-top: 1px dashed var(--line); padding-top: 8px; }
    .method { font: 12px ui-monospace, monospace; font-weight: 700; padding: 1px 6px; border-radius: 4px; background: var(--raised); border: 1px solid var(--line); }
    .op-tool, .op-keys { color: var(--muted); font-size: 14px; }
    nav.jump a { margin-right: 14px; }
    footer { margin: 60px 0 30px; color: var(--muted); font-size: 14px; }
  </style>
</head>
<body>
<!-- Generated by scripts/build-api-docs.mjs from backend/src/lib/apiReference.js. Do not edit by hand. -->
<header class="top"><div class="wrap"><b>Replayable</b><a href="/">Dashboard</a><a href="/demo">Practice shop</a></div></header>

<main id="main">
  <div class="wrap">
    <h1>Install, API and MCP</h1>
    <p class="lead">Get the Chrome recorder and the desktop app, then find your recorded tests, run them and read the verdict from a script, a pipeline or an AI assistant.</p>
    <nav class="jump" aria-label="Sections">
      <a href="#install-recorder">Recorder</a>
      <a href="#install-desktop">Desktop app</a>
      <a href="#start">API</a>
      <a href="#mcp">MCP server</a>
      <a href="#rules">How the API behaves</a>
      <a href="#operations">Operations</a>
    </nav>
  </div>

  <div class="wrap">
    <div class="docs">
      <section id="install-recorder">
        <h2>The recorder for Chrome</h2>
        <p>Tests are recorded with the Replayable recorder, a Chrome extension built from its own repository (<code>replayable-recorder</code>). It is not in the Chrome Web Store: you build it and load it yourself.</p>
        <ol class="steps">
          <li>In the recorder's folder: <code>npm install</code>, then <code>npm run build</code>. The extension is written to <code>dist/</code>.</li>
          <li>In Chrome, open <code>chrome://extensions</code>, turn on Developer mode, choose Load unpacked and pick <code>dist/</code>.</li>
          <li>Click its icon and sign in: it opens this dashboard, where you confirm the code it shows.</li>
        </ol>
        <p>It talks to <code>http://localhost:5001</code> and a dashboard at <code>${DASHBOARD}</code>. For another server, build it with <code>REPLAY_API_URL=https://your-server npm run build</code> (and <code>REPLAY_DASHBOARD_URL=…</code> when the dashboard is at another address than the API).</p>
      </section>

      <section id="install-desktop">
        <h2>The desktop app</h2>
        <p>The desktop app runs tests on your own computer, keeps schedules and runs the AI agent. It is built from the <code>desktop</code> folder of this repository and is not signed by Apple or Microsoft.</p>
        <ol class="steps">
          <li>From the repository's root: <code>npm install</code>, then <code>npm run dist:mac</code>, <code>dist:win</code> or <code>dist:linux</code> with <code>-w @replayable/desktop</code>, on that kind of computer. The installers are written to <code>desktop/release/</code>.</li>
          <li>macOS: the first time, right-click the app and choose Open (an unsigned app is otherwise refused). Windows: choose More info, then Run anyway.</li>
          <li>Sign in from the app: it opens this dashboard in your browser, where you confirm the code it shows.</li>
        </ol>
        <p>To run it without building an installer: <code>npm run start -w @replayable/desktop</code>.</p>
      </section>

      <section id="start">
        <h2>API</h2>
        <ol class="steps">
          <li>Sign in to the <a href="/">dashboard</a>, open Settings, then API keys, and create a key. Creating keys needs the owner or admin role.</li>
          <li>Send it with every request as <code>Authorization: Bearer &lt;key&gt;</code>.</li>
          <li>Call <a href="#whoami"><code>GET /auth/me</code></a> to check it works.</li>
        </ol>
        <pre class="spec">${esc(`export REPLAYABLE_KEY=qa_org_…\ncurl ${API}/auth/me -H "Authorization: Bearer $REPLAYABLE_KEY"`)}</pre>
        <div class="table-wrap"><table>
          <thead><tr><th scope="col">Key kind</th><th scope="col">What it can do</th></tr></thead>
          <tbody>
            <tr><th scope="row">CI</th><td>Read projects, tests, runs and results; start runs and batches. Nothing else: it cannot change a test or see people or keys. The right key for a pipeline or an assistant.</td></tr>
            <tr><th scope="row">Organization</th><td>Everything a member of the organization can do through the API, changes included. Keep it for tools you trust with that.</td></tr>
            <tr><th scope="row">Worker</th><td>Run tests on one of your own machines and report the results.</td></tr>
          </tbody>
        </table></div>
      </section>

      <section id="mcp">
        <h2>MCP server for AI assistants</h2>
        <p>Assistants that speak the Model Context Protocol can use Replayable directly. The server offers the operations on this page as tools, apart from those marked "API only", and nothing else: an assistant can find tests, run them and read results, stories and bugs, and cannot edit, delete or invite people, whichever key it holds.</p>
        <div class="table-wrap"><table>
          <tbody>
            <tr><th scope="row">Address</th><td><code>${API}/mcp</code></td></tr>
            <tr><th scope="row">Transport</th><td>Streamable HTTP (JSON answers, no session)</td></tr>
            <tr><th scope="row">Authentication</th><td>Sign in from the assistant (OAuth 2.1 with PKCE, the app registers itself), or the header <code>Authorization: Bearer &lt;key&gt;</code> with a CI or an organization key</td></tr>
          </tbody>
        </table></div>
        <h3>Connect by signing in</h3>
        <p>In an assistant that takes a connector or MCP server by address, add the address above. Your browser opens Replayable: sign in, check the name of the app and where it sends you back to, choose the organization and allow. No key is created or pasted. The assistant then acts for you in that organization with the tools on this page only. Remove it at any time in the dashboard under Settings, Connected apps; it also stops when you leave the organization.</p>
        <p>Claude Code:</p>
        <pre class="spec">${esc(`claude mcp add --transport http replayable ${API}/mcp`)}</pre>
        <p>then <code>/mcp</code> in Claude Code and choose to authenticate. Clients configured with a JSON file:</p>
        <pre class="spec">${esc(JSON.stringify({ mcpServers: { replayable: { type: 'http', url: `${API}/mcp` } } }, null, 2))}</pre>
        <p>Cursor and VS Code, by hand: add a server with only the address (<code>"url"</code> in Cursor's <code>mcp.json</code>; <code>"type": "http"</code> and <code>"url"</code> under <code>"servers"</code> in VS Code's). ChatGPT: add a custom MCP server with the address and choose OAuth.</p>
        <p>For app builders: a request without a token is answered 401 with <code>WWW-Authenticate: Bearer resource_metadata="…"</code>; the metadata is at <code>${API.replace(/\/api$/, '')}/.well-known/oauth-protected-resource/api/mcp</code> and <code>/.well-known/oauth-authorization-server</code>. Dynamic client registration is open, PKCE with S256 is required, access tokens last an hour and refresh tokens are replaced at each use.</p>
        <h3>Connect with a key</h3>
        <p>For a pipeline or a script with nobody to sign in, send a key instead. Claude Code:</p>
        <pre class="spec">${esc(`claude mcp add --transport http replayable ${API}/mcp \\\n  --header "Authorization: Bearer $REPLAYABLE_KEY"`)}</pre>
        <p>Clients configured with a JSON file:</p>
        <pre class="spec">${esc(JSON.stringify({ mcpServers: { replayable: { type: 'http', url: `${API}/mcp`, headers: { Authorization: 'Bearer qa_ci_…' } } } }, null, 2))}</pre>
        <p>A typical exchange: <code>list_projects</code>, <code>list_tests</code>, then <code>run_test</code>, which only starts the run and answers at once with its id and a link. The assistant reports that the run has started; when you ask how it went, <code>get_run</code> answers, and for a finished run its answer includes the verdict and the steps that failed. <code>get_run_results</code> lists every step. Batches work the same way with <code>run_batch</code> and <code>get_batch</code>. Starting a hosted run can use paid minutes; <code>get_plan_and_usage</code> shows what is left.</p>
      </section>

      <section id="rules">
        <h2>How the API behaves</h2>
        <ul class="ticks">
          <li>Base address <code>${API}</code> on a server on this computer; elsewhere, the server's own address plus <code>/api</code>. Requests and answers are JSON. A machine-readable description is at <a href="${API}/openapi.json"><code>/openapi.json</code></a> (OpenAPI 3.1).</li>
          <li>Every answer has <code>ok</code>. A refusal has <code>ok: false</code>, an <code>error</code> in words and often a <code>code</code>: <code>NO_WORKER</code>, <code>KEY_SCOPE</code>, <code>VARIABLES_UNRESOLVED</code>.</li>
          <li>Status codes: 400 bad input, 401 no valid key, 403 the key or the role does not allow it, 404 not found in your organization, 409 nothing to run on, 422 a variable has no value, 429 too many requests.</li>
          <li>A key only ever sees its own organization. An id from another organization answers 404.</li>
          <li>Starting a run answers at once. Read the run until its status is <code>completed</code> or <code>failed</code>; a few seconds between reads is enough.</li>
          <li>A run is <code>completed</code> when every step reported and none failed: the test passed. It is <code>failed</code> when a step failed or the run itself broke; the results say which step and why.</li>
          <li>Stability: the operations on this page keep working. Fields are added, never renamed or removed, so ignore the ones you do not know. Other routes the dashboard uses are not part of this promise.</li>
          <li>Limit: 1,000 requests in 5 minutes for each address.</li>
        </ul>
      </section>

      <section id="operations">
        <h2>Operations</h2>
        <div class="table-wrap"><table>
          <thead><tr><th scope="col">Operation</th><th scope="col">Request</th><th scope="col">MCP tool</th></tr></thead>
          <tbody>
            ${toc}
          </tbody>
        </table></div>
${operations.map(operation).join('\n')}
      </section>
    </div>
  </div>
</main>

<footer><div class="wrap">Replayable is free software under the GNU Affero General Public License, version 3.</div></footer>
</body>
</html>
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const html = render();
  if (process.argv.includes('--check')) {
    const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    if (current !== html) { console.error('site/docs.html is out of date: run node scripts/build-api-docs.mjs'); process.exit(1); }
    console.log('site/docs.html is up to date');
  } else { fs.writeFileSync(OUT, html); console.log(`wrote ${OUT}`); }
}
