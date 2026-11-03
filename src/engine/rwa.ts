/**
 * Routing and spectrum assignment (RSA).
 *
 * A wavelength must use the SAME contiguous block of slots on every fibre of its path.
 * There is no conversion in the middle. That makes spectrum the scarce resource, not just capacity.
 *
 * For each service: try the k shortest paths that are within optical reach for its rate.
 * On each path, take the lowest free block (first fit). The first path that fits wins.
 */
import { FORMATS, SLOTS, type Rate } from "./formats";
import type { Graph, Path } from "./graph";

export interface Service {
  id: string;
  a: string;
  z: string;
  rate: Rate;
  /** 1 = high, restored first. */
  priority: 1 | 2 | 3;
}

export interface Assignment {
  service: string;
  path: Path;
  first: number; // first slot
  count: number; // number of slots
}

export type Spectrum = Map<string, Int32Array>; // fibre -> owner index per slot, -1 = free

export const K_PATHS = 6;

export function emptySpectrum(fibres: Iterable<string>): Spectrum {
  const s: Spectrum = new Map();
  for (const f of fibres) s.set(f, new Int32Array(SLOTS).fill(-1));
  return s;
}

export function cloneSpectrum(s: Spectrum): Spectrum {
  const out: Spectrum = new Map();
  for (const [k, v] of s) out.set(k, v.slice());
  return out;
}

function blockFree(spec: Spectrum, fibres: string[], first: number, count: number): boolean {
  for (const f of fibres) {
    const a = spec.get(f)!;
    for (let i = first; i < first + count; i++) if (a[i] !== -1) return false;
  }
  return true;
}

/** Lowest slot where `count` slots are free on every fibre, or -1. */
export function firstFit(spec: Spectrum, fibres: string[], count: number): number {
  for (let s = 0; s + count <= SLOTS; s++) {
    if (blockFree(spec, fibres, s, count)) return s;
  }
  return -1;
}

export function occupy(spec: Spectrum, a: Assignment, owner: number): void {
  for (const f of a.path.fibres) spec.get(f)!.fill(owner, a.first, a.first + a.count);
}

export function release(spec: Spectrum, owner: number): void {
  for (const arr of spec.values()) for (let i = 0; i < arr.length; i++) if (arr[i] === owner) arr[i] = -1;
}

/** Largest run of free slots on a fibre. */
export function largestFreeBlock(arr: Int32Array): number {
  let best = 0;
  let run = 0;
  for (const v of arr) {
    run = v === -1 ? run + 1 : 0;
    if (run > best) best = run;
  }
  return best;
}

export type Outcome = { ok: true; assignment: Assignment } | { ok: false; reason: string };

export function assign(graph: Graph, spec: Spectrum, svc: Service, avoid: Set<string> = new Set()): Outcome {
  const fmt = FORMATS[svc.rate];
  const paths = graph.kShortest(svc.a, svc.z, K_PATHS, avoid);
  if (!paths.length) return { ok: false, reason: "no surviving route: the network is cut in two" };
  const inReach = paths.filter((p) => p.km <= fmt.reachKm);
  if (!inReach.length) {
    return {
      ok: false,
      reason: `out of reach: shortest surviving route is ${Math.round(paths[0].km)} km, ${svc.rate} reaches ${fmt.reachKm} km`,
    };
  }
  for (const path of inReach) {
    const first = firstFit(spec, path.fibres, fmt.slots);
    if (first >= 0) return { ok: true, assignment: { service: svc.id, path, first, count: fmt.slots } };
  }
  // Name the fibre that blocks the shortest feasible route.
  const p = inReach[0];
  const worst = p.fibres.reduce((w, f) => (largestFreeBlock(spec.get(f)!) < largestFreeBlock(spec.get(w)!) ? f : w));
  return { ok: false, reason: `no common free block of ${fmt.slots} slots on any route within reach (tightest: ${worst})` };
}
