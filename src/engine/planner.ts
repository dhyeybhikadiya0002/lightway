/**
 * Planning, fibre-cut restoration and survivability.
 *
 * The state is a pure function of (services, cuts):
 *   plan(services)            -> baseline: every service routed on the intact network
 *   restore(baseline, cuts)   -> what the network does after those fibres are cut
 * Repairing a fibre just means calling restore() with fewer cuts. Services revert to their planned paths.
 */
import { FORMATS } from "./formats";
import { Graph } from "./graph";
import type { Network } from "./network";
import { US_PER_KM } from "./network";
import { assign, cloneSpectrum, emptySpectrum, largestFreeBlock, occupy, release, type Assignment, type Service, type Spectrum } from "./rwa";

export interface Baseline {
  graph: Graph;
  services: Service[];
  index: Map<string, number>; // service id -> owner index used in the spectrum
  assigned: Map<string, Assignment>;
  blocked: Map<string, string>; // could not be planned at all, and why
  spectrum: Spectrum;
}

export interface Restoration {
  cuts: string[];
  affected: string[];
  restored: Map<string, { before: Assignment; after: Assignment; addedKm: number }>;
  failed: Map<string, { before: Assignment; reason: string }>;
  /** Current route of every working service after restoration. */
  routes: Map<string, Assignment>;
  spectrum: Spectrum;
  lostGbps: number;
}

export function byPriority(a: Service, b: Service): number {
  return a.priority - b.priority || FORMATS[b.rate].gbps - FORMATS[a.rate].gbps || a.id.localeCompare(b.id);
}

export function plan(net: Network, services: Service[]): Baseline {
  const graph = new Graph(net);
  const spectrum = emptySpectrum(graph.fibres.keys());
  const index = new Map(services.map((s, i) => [s.id, i]));
  const assigned = new Map<string, Assignment>();
  const blocked = new Map<string, string>();
  for (const s of [...services].sort(byPriority)) {
    const r = assign(graph, spectrum, s);
    if (r.ok) {
      occupy(spectrum, r.assignment, index.get(s.id)!);
      assigned.set(s.id, r.assignment);
    } else {
      blocked.set(s.id, r.reason);
    }
  }
  return { graph, services, index, assigned, blocked, spectrum };
}

export function restore(base: Baseline, cuts: Iterable<string>): Restoration {
  const cut = new Set(cuts);
  const spectrum = cloneSpectrum(base.spectrum);
  const routes = new Map(base.assigned);
  const byId = new Map(base.services.map((s) => [s.id, s]));

  const affected = [...base.assigned.values()].filter((a) => a.path.fibres.some((f) => cut.has(f))).map((a) => a.service);
  // Free the whole old path. Its surviving fibres can then carry restored services.
  for (const id of affected) {
    release(spectrum, base.index.get(id)!);
    routes.delete(id);
  }

  const restored: Restoration["restored"] = new Map();
  const failed: Restoration["failed"] = new Map();
  let lostGbps = 0;
  for (const svc of affected.map((id) => byId.get(id)!).sort(byPriority)) {
    const before = base.assigned.get(svc.id)!;
    const r = assign(base.graph, spectrum, svc, cut);
    if (r.ok) {
      occupy(spectrum, r.assignment, base.index.get(svc.id)!);
      routes.set(svc.id, r.assignment);
      restored.set(svc.id, { before, after: r.assignment, addedKm: r.assignment.path.km - before.path.km });
    } else {
      failed.set(svc.id, { before, reason: r.reason });
      lostGbps += FORMATS[svc.rate].gbps;
    }
  }
  return { cuts: [...cut].sort(), affected, restored, failed, routes, spectrum, lostGbps };
}

export function latencyMs(km: number): number {
  return (km * US_PER_KM) / 1000;
}

export interface FibreStats {
  fibre: string;
  used: number;
  utilisation: number;
  /** 0 = all free space in one block, near 1 = free space chopped into small pieces. */
  fragmentation: number;
  services: number;
}

export function fibreStats(spec: Spectrum): FibreStats[] {
  const out: FibreStats[] = [];
  for (const [fibre, arr] of spec) {
    let used = 0;
    const owners = new Set<number>();
    for (const v of arr) if (v !== -1) {
      used++;
      owners.add(v);
    }
    const free = arr.length - used;
    out.push({
      fibre,
      used,
      utilisation: used / arr.length,
      fragmentation: free === 0 ? 0 : 1 - largestFreeBlock(arr) / free,
      services: owners.size,
    });
  }
  return out;
}

export interface Scenario {
  cuts: string[];
  affected: number;
  restored: number;
  failed: number;
  failedHigh: number;
  lostGbps: number;
  maxAddedMs: number;
}

function summarise(r: Restoration, base: Baseline): Scenario {
  const byId = new Map(base.services.map((s) => [s.id, s]));
  let maxAdded = 0;
  for (const x of r.restored.values()) maxAdded = Math.max(maxAdded, latencyMs(x.addedKm));
  return {
    cuts: r.cuts,
    affected: r.affected.length,
    restored: r.restored.size,
    failed: r.failed.size,
    failedHigh: [...r.failed.keys()].filter((id) => byId.get(id)!.priority === 1).length,
    lostGbps: r.lostGbps,
    maxAddedMs: maxAdded,
  };
}

/** Every single fibre cut, worst first. */
export function singleCuts(base: Baseline): Scenario[] {
  return [...base.graph.fibres.keys()]
    .map((f) => summarise(restore(base, [f]), base))
    .sort((a, b) => b.lostGbps - a.lostGbps || b.affected - a.affected || a.cuts[0].localeCompare(b.cuts[0]));
}

/** Every pair of fibre cuts, worst first. About 300 scenarios for this network. */
export function doubleCuts(base: Baseline): Scenario[] {
  const ids = [...base.graph.fibres.keys()];
  const out: Scenario[] = [];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) out.push(summarise(restore(base, [ids[i], ids[j]]), base));
  return out.sort((a, b) => b.lostGbps - a.lostGbps || b.affected - a.affected || a.cuts.join().localeCompare(b.cuts.join()));
}
