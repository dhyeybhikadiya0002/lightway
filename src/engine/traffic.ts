/**
 * A repeatable demand set: a gravity model (big cities talk more), seeded random numbers.
 * The rate for each service is chosen like a planner would: the fastest one that reaches.
 */
import { FORMATS, type Rate } from "./formats";
import { Graph } from "./graph";
import type { Network } from "./network";
import type { Service } from "./rwa";

/** mulberry32: tiny, fast, same results everywhere. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function demands(net: Network, count: number, seed = 7): Service[] {
  const rand = rng(seed);
  const g = new Graph(net);
  const pairs: { a: string; z: string; w: number; km: number }[] = [];
  for (let i = 0; i < net.cities.length; i++) {
    for (let j = i + 1; j < net.cities.length; j++) {
      const a = net.cities[i];
      const z = net.cities[j];
      const km = g.shortest(a.id, z.id)!.km;
      pairs.push({ a: a.id, z: z.id, km, w: (a.weight * z.weight) / Math.sqrt(km) });
    }
  }
  const total = pairs.reduce((s, p) => s + p.w, 0);
  const out: Service[] = [];
  for (let n = 0; n < count; n++) {
    let r = rand() * total;
    const p = pairs.find((x) => (r -= x.w) <= 0) ?? pairs[pairs.length - 1];
    const wanted: Rate = rand() < 0.3 ? "800G" : rand() < 0.75 ? "400G" : "100G";
    // Leave 25% reach margin, so a longer restoration route can still work.
    const rate: Rate = FORMATS[wanted].reachKm >= p.km * 1.25 ? wanted : FORMATS["400G"].reachKm >= p.km * 1.25 ? "400G" : "100G";
    const u = rand();
    out.push({ id: `S${String(n + 1).padStart(3, "0")}`, a: p.a, z: p.z, rate, priority: u < 0.25 ? 1 : u < 0.7 ? 2 : 3 });
  }
  return out;
}
