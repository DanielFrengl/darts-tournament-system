import { expect, it, vi } from "vitest";
import { retryAuthRead } from "../../src/lib/retry-auth-read";

it("rebuilds the read after a wrapped startup error", async () => {
  const read = vi.fn().mockRejectedValueOnce({cause: {code: "57P03"}}).mockResolvedValueOnce([]);
  expect(await retryAuthRead(read)).toEqual([]);
  expect(read).toHaveBeenCalledTimes(2);
});

it("does not retry unknown or permanent failures", async () => {
  for (const error of [new Error("other"), {code: "28P01"}, {code: "23505"}]) {
    const read = vi.fn().mockRejectedValue(error);
    await expect(retryAuthRead(read)).rejects.toBe(error);
    expect(read).toHaveBeenCalledTimes(1);
  }
});

it("bounds retries and propagates the final error", async () => {
  const error = {code: "ECONNREFUSED"};
  const read = vi.fn().mockRejectedValue(error);
  await expect(retryAuthRead(read)).rejects.toBe(error);
  expect(read).toHaveBeenCalledTimes(4);
});
