/** Deterministic 32-bit hash for seeded world-clock rolls. */
export function hashSeed(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mix(seed: number): number {
  let value = seed >>> 0;
  value = Math.imul(value ^ (value >>> 16), 2246822507);
  value = Math.imul(value ^ (value >>> 13), 3266489909);
  return (value ^ (value >>> 16)) >>> 0;
}

/** Inclusive 1..sides roll derived only from the seed parts. Same parts always yield the same face. */
export function seededRoll(seed: string, sides: number, ...parts: Array<string | number>): number {
  if (!Number.isInteger(sides) || sides < 1) {
    throw new Error("A die needs a whole number of sides.");
  }
  const material = [seed, ...parts.map(String)].join("|");
  return (mix(hashSeed(material)) % sides) + 1;
}

export interface DiceRecord {
  label: string;
  sides: number;
  result: number;
  parts: Array<string | number>;
}

export function recordRoll(seed: string, label: string, sides: number, ...parts: Array<string | number>): DiceRecord {
  return { label, sides, result: seededRoll(seed, sides, label, ...parts), parts };
}
