#!/bin/sh
# Supervise Xvfb + node. If either dies, exit so Docker's restart policy brings us back clean.
set -u

# A stop signal goes to node and nothing else: node finishes or hands back its runs, removes
# its rows from the pool and exits by itself (runner/src/index.js), and the loop below then
# ends the container with node's status. A second signal is forwarded too: node takes it as
# "hand back now". Xvfb stays up until node is gone (it used to be killed at the same time).
forward() {
  kill -TERM "$NODE_PID" 2>/dev/null || true
}
trap forward INT TERM

# Remove any stale X lock from a previous crash.
rm -f /tmp/.X99-lock /tmp/.X11-unix/X99

Xvfb :99 -screen 0 1920x1080x24 -nolisten tcp -ac &
XVFB_PID=$!

# Wait briefly for X socket to appear before starting node.
for _ in 1 2 3 4 5 6 7 8 9 10; do
  [ -e /tmp/.X11-unix/X99 ] && break
  sleep 0.2
done

node src/index.js &
NODE_PID=$!

# Poll both processes; whichever exits first, propagate its status.
while true; do
  if ! kill -0 "$XVFB_PID" 2>/dev/null; then
    echo "Xvfb exited unexpectedly — container will restart" >&2
    kill "$NODE_PID" 2>/dev/null || true
    exit 1
  fi
  if ! kill -0 "$NODE_PID" 2>/dev/null; then
    wait "$NODE_PID"
    NODE_EXIT=$?
    echo "node exited with status $NODE_EXIT" >&2
    kill "$XVFB_PID" 2>/dev/null || true
    exit "$NODE_EXIT"
  fi
  # In the background and waited for, so a signal is forwarded at once instead of after
  # the sleep ends.
  sleep 1 &
  wait $! 2>/dev/null || true
done
