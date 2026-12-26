export interface RngCarrier {
  rngState: number;
}

/**
 * Pure Mulberry32 deterministic PRNG producing floats in [0, 1).
 */
export function nextRandom(state: RngCarrier): number {
  let t = (state.rngState + 0x6d2b79f5) | 0;
  state.rngState = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function randomRange(state: RngCarrier, min: number, max: number): number {
  return min + nextRandom(state) * (max - min);
}

export function randomInt(state: RngCarrier, minInclusive: number, maxExclusive: number): number {
  return Math.floor(randomRange(state, minInclusive, maxExclusive));
}

export function shuffleDeterministic<T>(state: RngCarrier, items: T[]): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(state, 0, i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}
