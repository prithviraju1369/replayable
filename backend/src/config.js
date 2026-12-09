export const config = {
  port: parseInt(process.env.BACKEND_PORT || '5001'),
  databaseUrl: process.env.DATABASE_URL || 'postgresql://qa:qa@localhost:5432/replayable',
  // Read lazily so tests (and ops) can repoint the runner without re-importing.
  get runnerUrl() { return process.env.RUNNER_URL || 'http://localhost:4000'; },
  allowedOrigins: (process.env.ALLOWED_ORIGINS || 'http://localhost:3000,http://localhost:3010').split(',').map(s => s.trim()),
};
