import { afterEach, expect, it, vi } from "vitest";
import { getAppSettings } from "@/lib/settings";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));

vi.mock("@/db/client", async () => {
  const { drizzle } = await import("drizzle-orm/pg-proxy");
  return { db: drizzle(query) };
});

afterEach(() => {
  query.mockReset();
  vi.useRealTimers();
});

it("loads the saved title after timeouts while Postgres wakes", async () => {
  vi.useFakeTimers();
  const readyAt = Date.now() + 4500;
  query.mockImplementation(async () => {
    if (Date.now() < readyAt) throw Object.assign(new Error("dial timeout"), { code: "ETIMEDOUT" });
    return { rows: [[1, "Saved tournament", "/custom.png", "example", null, new Date()]] };
  });
  const result = expect(getAppSettings()).resolves.toMatchObject({
    name: "Saved tournament",
    logoUrl: "/custom.png",
  });
  await vi.runAllTimersAsync();
  await result;
});

it("does not replay initialization if its write loses the connection", async () => {
  const failure = Object.assign(new Error("write interrupted"), { code: "ECONNRESET" });
  query.mockResolvedValueOnce({ rows: [] }).mockRejectedValueOnce(failure);
  await expect(getAppSettings()).rejects.toMatchObject({ cause: failure });
  expect(query).toHaveBeenCalledTimes(2);
});

it("fails immediately for a database permissions error", async () => {
  const failure = Object.assign(new Error("denied"), { code: "42501" });
  query.mockRejectedValue(failure);
  await expect(getAppSettings()).rejects.toMatchObject({ cause: failure });
  expect(query).toHaveBeenCalledTimes(1);
});
