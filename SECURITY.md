# Security

Please do not report security problems in public issues.

Use GitHub's private vulnerability reporting on this repository (Security → Report a
vulnerability). Say what an attacker can do, how to reproduce it, and which version or commit
you tested. You will get an answer as soon as a maintainer has looked at it.

If you run Replayable for other people, read the production notes in `.env.example`
(`NODE_ENV=production` makes the server refuse to start with an unsafe configuration; check a
settings file first with `npm run check:production -w @replayable/backend`).
