"use strict";

// Serialize writes per collection without allowing one failed write to poison
// every later write. The returned promise still rejects so awaited callers can
// report persistence failures to their API clients.
function createQueuedWriter(write, onError = () => {}) {
  const queues = new Map();

  return function enqueue(key, payload) {
    const previous = queues.get(key) || Promise.resolve();
    const pending = previous
      .catch(() => {})
      .then(() => write(key, payload));

    queues.set(key, pending);
    pending.catch(error => {
      try {
        onError(key, error);
      } catch {
        // Logging/reporting must never create another unhandled rejection.
      }
    });

    return pending;
  };
}

module.exports = { createQueuedWriter };
