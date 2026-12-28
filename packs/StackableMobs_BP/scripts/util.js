import { SPAWNERS } from "./config.js";

export const mobName = (mob) => SPAWNERS[mob] ?? mob;
export const typeOf = (mob) => "minecraft:" + mob;
export const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;

export function safely(fn, fallback) {
  try {
    return fn();
  } catch {
    return fallback; // unloaded chunk, or the entity is already gone
  }
}
