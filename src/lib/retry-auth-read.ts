// Only for idempotent auth SELECTs. Never retry a credential check, a write,
// a missing user, or an authentication/configuration error.
const transient = new Set([
  "57P03", "ECONNREFUSED", "ECONNRESET", "CONNECTION_CLOSED", "CONNECTION_ENDED",
]);

function isStartingUp(error: unknown): boolean {
  // Drizzle wraps postgres.js errors in a query error.
  for (let depth = 0; depth < 4 && error && typeof error === "object"; depth++) {
    if ("code" in error && typeof error.code === "string" && transient.has(error.code)) return true;
    error = "cause" in error ? error.cause : undefined;
  }
  return false;
}

export async function retryAuthRead<T>(read: () => Promise<T>): Promise<T> {
  const delays = [150, 400, 900];
  for (let attempt = 0; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      const delay = delays[attempt];
      if (delay === undefined || !isStartingUp(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}
