/**
 * "If we could build one new fibre, which one helps most?"
 *
 * Candidates: city pairs without a direct fibre, less than 450 km apart.
 * Route length is the straight-line distance times 1.25, a common rule of thumb for real routes.
 * Each candidate is scored by re-planning and re-running every single fibre cut.
 */
import { type Fibre, type Network } from "./network";
import { plan, singleCuts } from "./planner";
import type { Service } from "./rwa";

export function greatCircleKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = 6371;
  const rad = Math.PI / 180;
  const dlat = (lat2 - lat1) * rad;
  const dlon = (lon2 - lon1) * rad;
  const h = Math.sin(dlat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dlon / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(h));
}

export function candidates(net: Network, maxKm = 450): Fibre[] {
  const have = new Set(net.fibres.flatMap((f) => [`${f.a}|${f.b}`, `${f.b}|${f.a}`]));
  const out: Fibre[] = [];
  for (let i = 0; i < net.cities.length; i++) {
    for (let j = i + 1; j < net.cities.length; j++) {
      const a = net.cities[i];
      const b = net.cities[j];
      if (have.has(`${a.id}|${b.id}`)) continue;
      const d = greatCircleKm(a.lat, a.lon, b.lat, b.lon);
      if (d <= maxKm) out.push({ id: `${a.id}-${b.id}`, a: a.id, b: b.id, km: Math.round(d * 1.25) });
    }
  }
  return out;
}

export interface Resilience {
  /** Sum of lost Gb/s over every single fibre cut. Lower is better. */
  totalLostGbps: number;
  worstLostGbps: number;
  worstCut: string;
  cutsWithLoss: number;
}

export function resilience(net: Network, services: Service[]): Resilience {
  const sc = singleCuts(plan(net, services));
  return {
    totalLostGbps: sc.reduce((s, x) => s + x.lostGbps, 0),
    worstLostGbps: sc[0]?.lostGbps ?? 0,
    worstCut: sc[0]?.cuts[0] ?? "",
    cutsWithLoss: sc.filter((x) => x.lostGbps > 0).length,
  };
}

export interface UpgradeOption {
  fibre: Fibre;
  after: Resilience;
  /** Share of the current single-cut loss that this fibre removes. */
  gain: number;
}

/** Ranks candidates, best first. onProgress lets a UI show a progress bar. */
export async function rankUpgrades(
  net: Network,
  services: Service[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ before: Resilience; options: UpgradeOption[] }> {
  const before = resilience(net, services);
  const list = candidates(net);
  const options: UpgradeOption[] = [];
  for (let i = 0; i < list.length; i++) {
    const after = resilience({ cities: net.cities, fibres: [...net.fibres, list[i]] }, services);
    const gain = before.totalLostGbps ? (before.totalLostGbps - after.totalLostGbps) / before.totalLostGbps : 0;
    options.push({ fibre: list[i], after, gain });
    onProgress?.(i + 1, list.length);
    await new Promise((r) => setTimeout(r, 0)); // keep the page responsive
  }
  options.sort((a, b) => a.after.totalLostGbps - b.after.totalLostGbps || a.fibre.km - b.fibre.km);
  return { before, options };
}
