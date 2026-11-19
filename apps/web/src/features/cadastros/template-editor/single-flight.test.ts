import { describe, expect, it } from "vitest";
import { releaseLock, tryAcquireLock, type LockRef } from "./single-flight";

describe("tryAcquireLock e releaseLock", () => {
  it("aceita o primeiro clique síncrono e recusa os seguintes até liberar", () => {
    const lock: LockRef = { current: false };
    expect(tryAcquireLock(lock)).toBe(true);
    expect(lock.current).toBe(true);
    expect(tryAcquireLock(lock)).toBe(false);
    expect(tryAcquireLock(lock)).toBe(false);

    releaseLock(lock);
    expect(lock.current).toBe(false);
    expect(tryAcquireLock(lock)).toBe(true);
  });
});
