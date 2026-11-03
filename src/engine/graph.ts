/**
 * Shortest paths over the fibre graph.
 * Dijkstra for one path, and Yen's algorithm for the k shortest loop-free paths.
 */
import type { Fibre, Network } from "./network";

export interface Path {
  nodes: string[];
  fibres: string[];
  km: number;
}

interface Edge {
  to: string;
  fibre: Fibre;
}

export class Graph {
  readonly adj = new Map<string, Edge[]>();
  readonly fibres = new Map<string, Fibre>();

  constructor(net: Network) {
    for (const c of net.cities) this.adj.set(c.id, []);
    for (const f of net.fibres) {
      this.fibres.set(f.id, f);
      this.adj.get(f.a)!.push({ to: f.b, fibre: f });
      this.adj.get(f.b)!.push({ to: f.a, fibre: f });
    }
    // Deterministic order, so equal-cost ties always break the same way.
    for (const list of this.adj.values()) list.sort((x, y) => x.fibre.id.localeCompare(y.fibre.id));
  }

  /** Shortest path by km, avoiding the given fibres and nodes. Null if none. */
  shortest(src: string, dst: string, avoidFibres: Set<string> = new Set(), avoidNodes: Set<string> = new Set()): Path | null {
    const dist = new Map<string, number>([[src, 0]]);
    const prev = new Map<string, { node: string; fibre: string }>();
    const done = new Set<string>();
    // The graph is small: a simple scan beats a heap here and keeps the code obvious.
    for (;;) {
      let u: string | null = null;
      let best = Infinity;
      for (const [n, d] of dist) {
        if (!done.has(n) && (d < best || (d === best && u !== null && n < u))) {
          u = n;
          best = d;
        }
      }
      if (u === null) return null;
      if (u === dst) break;
      done.add(u);
      for (const e of this.adj.get(u) ?? []) {
        if (avoidFibres.has(e.fibre.id) || avoidNodes.has(e.to) || done.has(e.to)) continue;
        const nd = best + e.fibre.km;
        if (nd < (dist.get(e.to) ?? Infinity)) {
          dist.set(e.to, nd);
          prev.set(e.to, { node: u, fibre: e.fibre.id });
        }
      }
    }
    const nodes = [dst];
    const fibres: string[] = [];
    let cur = dst;
    while (cur !== src) {
      const p = prev.get(cur)!;
      fibres.unshift(p.fibre);
      nodes.unshift(p.node);
      cur = p.node;
    }
    return { nodes, fibres, km: dist.get(dst)! };
  }

  km(fibres: string[]): number {
    return fibres.reduce((s, f) => s + this.fibres.get(f)!.km, 0);
  }

  /** Yen's k shortest loop-free paths, shortest first. */
  kShortest(src: string, dst: string, k: number, avoidFibres: Set<string> = new Set()): Path[] {
    const first = this.shortest(src, dst, avoidFibres);
    if (!first) return [];
    const A: Path[] = [first];
    const B: Path[] = [];
    const key = (p: Path) => p.fibres.join(",");
    const seen = new Set([key(first)]);

    while (A.length < k) {
      const last = A[A.length - 1];
      for (let i = 0; i < last.nodes.length - 1; i++) {
        const spur = last.nodes[i];
        const rootNodes = last.nodes.slice(0, i + 1);
        const rootFibres = last.fibres.slice(0, i);
        const blockedF = new Set(avoidFibres);
        for (const p of A) {
          if (p.nodes.length > i && p.nodes.slice(0, i + 1).join() === rootNodes.join()) blockedF.add(p.fibres[i]);
        }
        const blockedN = new Set(rootNodes.slice(0, -1));
        const spurPath = this.shortest(spur, dst, blockedF, blockedN);
        if (!spurPath) continue;
        const fibres = [...rootFibres, ...spurPath.fibres];
        const cand: Path = { nodes: [...rootNodes.slice(0, -1), ...spurPath.nodes], fibres, km: this.km(fibres) };
        if (!seen.has(key(cand))) {
          seen.add(key(cand));
          B.push(cand);
        }
      }
      if (!B.length) break;
      B.sort((x, y) => x.km - y.km || key(x).localeCompare(key(y)));
      A.push(B.shift()!);
    }
    return A;
  }
}
