# This image ships Chromium, Firefox AND WebKit for exactly this Playwright version, which
# is what makes the built-in Firefox and WebKit runs (job.engine) work on the hosted pool
# with nothing to install. Keep the tag equal to the `playwright` version in package.json:
# a different one and every launch fails with "Executable doesn't exist".
FROM mcr.microsoft.com/playwright:v1.62.1-noble
WORKDIR /app
COPY package.json ./
RUN npm install --production
COPY src/ ./src/
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
EXPOSE 4000
ENV DISPLAY=:99
# This image runs as root, where Chromium cannot start its sandbox. To keep the sandbox,
# run the container as the image's non-root user (pwuser) with Playwright's seccomp
# profile and remove this line; see https://playwright.dev/docs/docker.
# The flag is passed to Chromium only (testExecutor.js launchOptionsFor); Firefox and
# WebKit take no flags of ours.
ENV RUNNER_NO_SANDBOX=1
CMD ["/entrypoint.sh"]
