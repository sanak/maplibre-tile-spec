import { describe, expect, it } from "vitest";
import type { TileKey } from "./meshTile";
import { TileCache } from "./tileCache";

const key = (x: number): TileKey => ({ z: 16, x, y: 0 });

/** A loader whose calls stay pending until the test resolves them. */
function deferredLoader() {
  const pending: { key: TileKey; resolve: (v: string | undefined) => void }[] =
    [];
  let calls = 0;
  const load = (k: TileKey) =>
    new Promise<string | undefined>((resolve) => {
      calls++;
      pending.push({ key: k, resolve });
    });
  return { load, pending, calls: () => calls };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("TileCache", () => {
  it("remembers a missing tile and does not request it again", async () => {
    let calls = 0;
    const cache = new TileCache<string>(async () => {
      calls++;
      return undefined;
    });
    cache.request([key(1)]);
    await flush();
    expect(cache.get(key(1))).toBeNull();
    cache.request([key(1)]);
    await flush();
    expect(calls).toBe(1);
  });

  it("loads at most concurrency tiles at once", async () => {
    const loader = deferredLoader();
    const cache = new TileCache<string>(loader.load, 512, 2);
    cache.request([1, 2, 3, 4, 5].map(key));
    expect(loader.pending.length).toBe(2);
    loader.pending.shift()?.resolve("a");
    await flush();
    expect(loader.calls()).toBe(3);
    expect(cache.get(key(1))).toBe("a");
    expect(cache.get(key(5))).toBeUndefined();
  });

  it("keeps retained tiles when evicting", async () => {
    const cache = new TileCache<string>(async (k) => `t${k.x}`, 2);
    cache.request([key(1), key(2), key(3)]);
    await flush();
    cache.retain([key(1)]);
    expect(cache.get(key(1))).toBe("t1");
    expect(cache.get(key(2))).toBeUndefined();
    expect(cache.get(key(3))).toBe("t3");
  });

  it("calls onLoad for each tile it loads", async () => {
    const cache = new TileCache<string>(async () => "x");
    let loads = 0;
    cache.onLoad = () => loads++;
    cache.request([key(1), key(2)]);
    await flush();
    expect(loads).toBe(2);
  });
});
