import type { TileKey } from "./meshTile";
import { tileKeyString } from "./tileSelection";

/** A loaded tile, or `null` when the archive has no such tile. */
export type Loaded<T> = T | null;

/** Loads tiles a few at a time, remembers missing ones and drops the oldest past `capacity`. */
export class TileCache<T> {
  /** Called after each tile loads, to ask for a repaint. */
  onLoad?: () => void;

  private readonly entries = new Map<string, Loaded<T>>();
  private readonly inFlight = new Set<string>();
  private queue: TileKey[] = [];

  constructor(
    private readonly load: (k: TileKey) => Promise<T | undefined>,
    private readonly capacity = 512,
    private readonly concurrency = 8,
  ) {}

  /** The tile, `null` if the archive lacks it, `undefined` if not loaded yet. */
  get(k: TileKey): Loaded<T> | undefined {
    return this.entries.get(tileKeyString(k));
  }

  /** Loads `keys` not loaded or loading yet, in order; replaces any earlier queue. */
  request(keys: TileKey[]): void {
    this.queue = keys.filter((k) => {
      const id = tileKeyString(k);
      return !this.entries.has(id) && !this.inFlight.has(id);
    });
    this.pump();
  }

  /** Drops the oldest tiles not in `keys` until at most `capacity` remain. */
  retain(keys: TileKey[]): void {
    const keep = new Set(keys.map(tileKeyString));
    for (const id of this.entries.keys()) {
      if (this.entries.size <= this.capacity) break;
      if (!keep.has(id)) this.entries.delete(id);
    }
  }

  /** Forgets every tile, as when the archive changes. Loads in flight are ignored. */
  clear(): void {
    this.entries.clear();
    this.inFlight.clear();
    this.queue = [];
    this.generation++;
  }

  private generation = 0;

  private pump(): void {
    while (this.inFlight.size < this.concurrency && this.queue.length > 0) {
      const k = this.queue.shift() as TileKey;
      const id = tileKeyString(k);
      if (this.entries.has(id) || this.inFlight.has(id)) continue;
      this.inFlight.add(id);
      const generation = this.generation;
      this.load(k)
        .then(
          (value) => value ?? null,
          (error: unknown) => {
            console.warn(`tile ${id} failed to load`, error);
            return null;
          },
        )
        .then((value) => {
          if (generation !== this.generation) return;
          this.inFlight.delete(id);
          this.entries.set(id, value);
          this.onLoad?.();
          this.pump();
        });
    }
  }
}
