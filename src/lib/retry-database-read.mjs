// Shared with the standalone Node migration runner. Only retry idempotent
// reads, never a write, migration, password check or transaction.
const transient = new Set([
  "ETIMEDOUT", "CONNECT_TIMEOUT", "57P03", "ECONNREFUSED", "ECONNRESET", "CONNECTION_CLOSED", "CONNECTION_ENDED",
]);

function isStartingUp(error) {
  // Drizzle wraps postgres.js errors in a query error.
  for (let depth = 0; depth < 4 && error && typeof error === "object"; depth++) {
    if ("code" in error && typeof error.code === "string" && transient.has(error.code)) return true;
    error = "cause" in error ? error.cause : undefined;
  }
  return false;
}

export async function retryDatabaseRead(read) {
  // A sleeping Postgres instance can take several seconds to accept connections.
  const delays = [200, 400, 800, 1600, 3000, 3500];
  const deadline = Date.now() + 10_000;
  for (let attempt = 0; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      const delay = delays[attempt];
      if (delay === undefined || Date.now() + delay > deadline || !isStartingUp(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
      if (Date.now() > deadline) throw error;
    }
  }
}
