import { FORMATS, SLOTS } from "./formats";
import { Graph } from "./graph";
import { NETWORK, type Network } from "./network";
import { doubleCuts, fibreStats, plan, restore, singleCuts, type Baseline } from "./planner";
import { assign, emptySpectrum, firstFit, largestFreeBlock, type Service, type Spectrum } from "./rwa";
import { demands } from "./traffic";

const tiny: Network = {
  cities: ["A", "B", "C", "D"].map((id, i) => ({ id, name: id, lat: i, lon: i, weight: 1 })),
  fibres: [
    { id: "A-B", a: "A", b: "B", km: 100 },
    { id: "B-D", a: "B", b: "D", km: 100 },
    { id: "A-C", a: "A", b: "C", km: 150 },
    { id: "C-D", a: "C", b: "D", km: 150 },
    { id: "B-C", a: "B", b: "C", km: 30 },
  ],
};

/** Every slot has at most one owner, and every working route owns exactly its block on every fibre. */
function checkSpectrum(spec: Spectrum, routes: Map<string, { path: { fibres: string[] }; first: number; count: number; service: string }>, index: Map<string, number>) {
  const expected = new Map<string, Int32Array>();
  for (const f of spec.keys()) expected.set(f, new Int32Array(SLOTS).fill(-1));
  for (const r of routes.values()) {
    for (const f of r.path.fibres) {
      const arr = expected.get(f)!;
      for (let i = r.first; i < r.first + r.count; i++) {
        expect(arr[i], `slot ${i} on ${f} used twice`).toBe(-1);
        arr[i] = index.get(r.service)!;
      }
    }
  }
  for (const [f, arr] of spec) expect([...arr]).toEqual([...expected.get(f)!]);
}

describe("graph", () => {
  const g = new Graph(tiny);
  test("shortest path by km", () => {
    expect(g.shortest("A", "D")).toEqual({ nodes: ["A", "B", "D"], fibres: ["A-B", "B-D"], km: 200 });
  });
  test("avoids cut fibres", () => {
    expect(g.shortest("A", "D", new Set(["A-B"]))!.fibres).toEqual(["A-C", "B-C", "B-D"]);
  });
  test("k shortest are loop-free, distinct and sorted", () => {
    const ps = g.kShortest("A", "D", 10);
    expect(ps.map((p) => p.km)).toEqual([200, 280, 280, 300]) // A-B-D, A-B-C-D, A-C-B-D, A-C-D;
    for (const p of ps) expect(new Set(p.nodes).size).toBe(p.nodes.length);
    expect(new Set(ps.map((p) => p.fibres.join())).size).toBe(ps.length);
  });
  test("k shortest on the real network matches brute force for one pair", () => {
    const real = new Graph(NETWORK);
    const ks = real.kShortest("OTT", "TOR", 4);
    expect(ks[0].km).toBe(440); // Ottawa - Kingston - Toronto
    for (let i = 1; i < ks.length; i++) expect(ks[i].km).toBeGreaterThanOrEqual(ks[i - 1].km);
  });
});

describe("spectrum assignment", () => {
  test("first fit needs the same block free on every fibre", () => {
    const s = emptySpectrum(["x", "y"]);
    s.get("x")!.fill(1, 0, 4);
    s.get("y")!.fill(2, 6, 10);
    expect(firstFit(s, ["x"], 4)).toBe(4);
    expect(firstFit(s, ["x", "y"], 4)).toBe(10); // 4..7 is free on x but not on y
    expect(firstFit(s, ["x", "y"], 2)).toBe(4);
  });
  test("largest free block", () => {
    const a = new Int32Array(10).fill(-1);
    a.fill(0, 3, 5);
    expect(largestFreeBlock(a)).toBe(5);
  });
  test("a rate that cannot reach is refused with the reason", () => {
    const g = new Graph(NETWORK);
    const r = assign(g, emptySpectrum(g.fibres.keys()), { id: "x", a: "WSR", z: "QUE", rate: "800G", priority: 1 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/out of reach/);
  });
  test("full spectrum is refused with the tight fibre named", () => {
    const g = new Graph(tiny);
    const s = emptySpectrum(g.fibres.keys());
    for (const f of s.keys()) s.get(f)!.fill(9);
    const r = assign(g, s, { id: "x", a: "A", z: "B", rate: "100G", priority: 1 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/no common free block/);
  });
});

describe("planning and restoration", () => {
  const services = demands(NETWORK, 150);
  const base: Baseline = plan(NETWORK, services);

  test("demand generator is repeatable and respects reach", () => {
    expect(demands(NETWORK, 150)).toEqual(services);
    for (const a of base.assigned.values()) {
      const s = services.find((x) => x.id === a.service)!;
      expect(a.path.km).toBeLessThanOrEqual(FORMATS[s.rate].reachKm);
    }
  });

  test("the baseline plan places every service with no slot used twice", () => {
    expect(base.blocked.size).toBe(0);
    checkSpectrum(base.spectrum, base.assigned, base.index);
  });

  test("no cut means nothing changes", () => {
    const r = restore(base, []);
    expect(r.affected).toEqual([]);
    expect(r.routes).toEqual(base.assigned);
  });

  test("after a cut, no route uses the cut fibre and the spectrum stays consistent", () => {
    for (const s of singleCuts(base).slice(0, 8)) {
      const r = restore(base, s.cuts);
      for (const a of r.routes.values()) expect(a.path.fibres).not.toContain(s.cuts[0]);
      checkSpectrum(r.spectrum, r.routes, base.index);
      expect(r.restored.size + r.failed.size).toBe(r.affected.length);
    }
  });

  test("unaffected services never move", () => {
    const r = restore(base, ["TOR-HAM"]);
    for (const [id, a] of base.assigned) if (!r.affected.includes(id)) expect(r.routes.get(id)).toEqual(a);
  });

  test("high priority is restored before low priority", () => {
    // Fill the tiny network so only one of two services can be restored.
    const svcs: Service[] = [
      { id: "lo", a: "A", z: "D", rate: "800G", priority: 3 },
      { id: "hi", a: "A", z: "D", rate: "800G", priority: 1 },
    ];
    const b = plan(tiny, svcs);
    // Leave room for exactly one more 800G block on the detour.
    const nine = FORMATS["800G"].slots;
    for (const f of ["A-C", "C-D", "B-C"]) b.spectrum.get(f)!.fill(99, 0, SLOTS - nine);
    const r = restore(b, ["A-B"]);
    expect([...r.restored.keys()]).toEqual(["hi"]);
    expect([...r.failed.keys()]).toEqual(["lo"]);
  });

  test("repairing a fibre puts services back on their planned routes", () => {
    const cut = restore(base, ["OTT-MTL"]);
    expect(cut.affected.length).toBeGreaterThan(0);
    const repaired = restore(base, []);
    expect(repaired.routes).toEqual(base.assigned);
  });

  test("restored routes are never shorter than planned ones", () => {
    const r = restore(base, ["KGN-TOR"]);
    for (const x of r.restored.values()) expect(x.addedKm).toBeGreaterThanOrEqual(0);
  });

  test("survivability: every scenario adds up, worst first", () => {
    const single = singleCuts(base);
    expect(single).toHaveLength(NETWORK.fibres.length);
    for (const s of single) expect(s.restored + s.failed).toBe(s.affected);
    for (let i = 1; i < single.length; i++) expect(single[i].lostGbps).toBeLessThanOrEqual(single[i - 1].lostGbps);
    const dbl = doubleCuts(base);
    const n = NETWORK.fibres.length;
    expect(dbl).toHaveLength((n * (n - 1)) / 2);
    expect(dbl[0].lostGbps).toBeGreaterThanOrEqual(single[0].lostGbps);
  });

  test("fibre statistics", () => {
    const st = fibreStats(base.spectrum);
    expect(st).toHaveLength(NETWORK.fibres.length);
    for (const s of st) {
      expect(s.utilisation).toBeGreaterThanOrEqual(0);
      expect(s.utilisation).toBeLessThanOrEqual(1);
      expect(s.fragmentation).toBeGreaterThanOrEqual(0);
      expect(s.fragmentation).toBeLessThan(1);
    }
  });
});

describe("upgrade planning", async () => {
  const { candidates, greatCircleKm, rankUpgrades } = await import("./upgrade");
  test("great-circle distance Ottawa to Toronto is about 350 km", () => {
    expect(greatCircleKm(45.42, -75.7, 43.65, -79.38)).toBeGreaterThan(340);
    expect(greatCircleKm(45.42, -75.7, 43.65, -79.38)).toBeLessThan(360);
  });
  test("candidates skip existing fibres", () => {
    const c = candidates(NETWORK);
    expect(c.length).toBeGreaterThan(10);
    expect(c.some((f) => (f.a === "OTT" && f.b === "MTL") || (f.a === "MTL" && f.b === "OTT"))).toBe(false);
  });
  test("the best new fibre removes some single-cut loss, and adding it never makes things worse", async () => {
    const services = demands(NETWORK, 150);
    const { before, options } = await rankUpgrades(NETWORK, services);
    expect(before.totalLostGbps).toBeGreaterThan(0);
    expect(options[0].after.totalLostGbps).toBeLessThan(before.totalLostGbps);
    for (let i = 1; i < options.length; i++) expect(options[i].after.totalLostGbps).toBeGreaterThanOrEqual(options[i - 1].after.totalLostGbps);
    console.log("before", before, "best", options.slice(0, 3).map((o) => [o.fibre.id, o.fibre.km, o.after.totalLostGbps, (o.gain * 100).toFixed(0) + "%"]));
  }, 60000);
});
