// Builds the OpenAPI 3.1 document for the published operations (lib/apiReference.js).
// Answers are described by a real example rather than a closed schema: fields are only
// ever added, so a client must ignore the ones it does not know.
import { OPERATIONS } from './apiReference.js';

const ERROR = {
  type: 'object', required: ['ok', 'error'],
  properties: {
    ok: { const: false },
    error: { type: 'string', description: 'What went wrong, in words.' },
    code: { type: 'string', description: 'A stable code when there is one: PLAN_REQUIRED, CAP_REACHED, CREDITS_REQUIRED, NO_WORKER, KEY_SCOPE, VARIABLES_UNRESOLVED.' },
    hint: { type: 'string' },
  },
};

export function buildOpenApi({ serverUrl = 'http://localhost:5001/api', operations = OPERATIONS } = {}) {
  const paths = {};
  for (const op of operations) {
    const body = op.params.filter((p) => p.in === 'body');
    const entry = {
      operationId: op.id, summary: op.summary, description: op.description,
      ...(op.tool ? { 'x-mcp-tool': op.tool } : {}), 'x-key-kinds': op.keys,
      parameters: op.params.filter((p) => p.in !== 'body').map((p) => ({ name: p.name, in: p.in, required: !!p.required, description: p.description, schema: p.schema })),
      responses: {
        [op.successStatus || 200]: { description: 'Success', content: { 'application/json': { schema: { type: 'object', required: ['ok'], properties: { ok: { const: true } }, additionalProperties: true }, example: op.example } } },
        401: { $ref: '#/components/responses/Unauthorized' },
        default: { $ref: '#/components/responses/Error' },
      },
    };
    if (body.length) {
      entry.requestBody = { required: body.some((p) => p.required) || !!op.oneOf, content: { 'application/json': { schema: {
        type: 'object', additionalProperties: false,
        properties: Object.fromEntries(body.map((p) => [p.name, { ...p.schema, description: p.description }])),
        ...(body.some((p) => p.required) ? { required: body.filter((p) => p.required).map((p) => p.name) } : {}),
      } } } };
    }
    (paths[op.path] ||= {})[op.method.toLowerCase()] = entry;
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'Replayable API', version: '1',
      description: 'Find recorded tests, run them and read the verdict. Listed operations are stable: fields are added, never renamed or removed. Every answer is JSON with `ok`. The same operations are available to assistants as MCP tools at POST /api/mcp.',
    },
    servers: [{ url: serverUrl }],
    security: [{ bearer: [] }],
    paths,
    components: {
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer', description: 'An API key created in the dashboard under Settings, API keys. A `ci` key can read and run and nothing else; an `org` key acts as a member of the workspace.' } },
      schemas: { Error: ERROR },
      responses: {
        Unauthorized: { description: 'No key, or a key that is not valid any more.', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        Error: { description: 'A refusal or a failure. 400 bad input, 403 the key or the role does not allow it, 404 not found in this workspace, 409 nothing to run on, 422 a variable has no value, 429 too many requests.', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
      },
    },
  };
}
