// Calls another service and tries again if the failure looks temporary.
const ATTEMPTS = 3;
const FIRST_WAIT_MS = 200;

// The request never reached the other service, so sending it again cannot do it twice
function notDelivered(err) {
  return ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'].includes(err.code);
}

// No answer (down or timeout) or a server error. Only for calls that are safe to repeat.
function temporary(err) {
  return !err.response || err.response.status >= 500;
}

async function withRetry(name, call, shouldRetry) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await call();
    } catch (err) {
      if (attempt === ATTEMPTS || !shouldRetry(err)) throw err;
      const wait = FIRST_WAIT_MS * 2 ** (attempt - 1);
      console.error(`${name} failed (${err.message}), attempt ${attempt} of ${ATTEMPTS}, retry in ${wait} ms`);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

module.exports = { withRetry, notDelivered, temporary };
