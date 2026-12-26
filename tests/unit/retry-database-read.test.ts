import { expect, it, vi } from "vitest";
import { retryDatabaseRead } from "../../src/lib/retry-database-read.mjs";

it("rebuilds the read after a wrapped startup error", async () => {
  const read = vi.fn().mockRejectedValueOnce({cause: {code: "57P03"}}).mockResolvedValueOnce([]);
  expect(await retryDatabaseRead(read)).toEqual([]);
  expect(read).toHaveBeenCalledTimes(2);
});

it("does not retry unknown or permanent failures", async () => {
  for (const error of [new Error("other"), {code: "28P01"}, {code: "23505"}]) {
    const read = vi.fn().mockRejectedValue(error);
    await expect(retryDatabaseRead(read)).rejects.toBe(error);
    expect(read).toHaveBeenCalledTimes(1);
  }
});

it("bounds retries and propagates the final error", async () => {
  vi.useFakeTimers();
  const error = {code: "ECONNREFUSED"};
  const read = vi.fn().mockRejectedValue(error);
  try {
    const result = expect(retryDatabaseRead(read)).rejects.toBe(error);
    await vi.runAllTimersAsync();
    await result;
    expect(read).toHaveBeenCalledTimes(7);
  } finally {
    vi.useRealTimers();
  }
});
