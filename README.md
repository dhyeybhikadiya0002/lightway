# Lightway

An optical network planner and fibre-cut restoration simulator. It runs entirely in the browser.

Cut a fibre and watch every wavelength on it look for a new route.
Then ask the planner which single new fibre would make the network most resilient.

> Unofficial portfolio project by Dhyey Bhikadiya. Not affiliated with any vendor or network operator.
> Cities are real. Fibre routes, lengths, traffic and optical reach are illustrative.

**Live demo:** `https://<your-github-user>.github.io/lightway/` (published by the included GitHub Actions workflow)

![Lightway after cutting the Toronto–Hamilton fibre](docs/screenshot.png)

A 50-second demo video is in [docs/demo.mp4](docs/demo.mp4).

## The problem

In an optical network, a service is a wavelength: a block of spectrum on the fibre.
Three rules make planning hard:

1. **Spectrum continuity.** A wavelength must use the *same* block of slots on every fibre it crosses. There is no conversion in the middle.
2. **Optical reach.** Faster signals reach less far. In this model, 800G reaches 700 km, 400G reaches 1500 km and 100G reaches 4500 km.
3. **Fibre cuts happen.** When one does, every wavelength on that fibre must find a new route. That route must be within reach, and it must have a common free block of spectrum.

So "is there another path?" is not enough. A network can have plenty of paths and still fail to restore traffic.

## What it does

| Feature | What it shows |
| --- | --- |
| **Map** | 17 cities and 26 fibres. Line colour and width show how full each fibre's spectrum is. |
| **Spectrum view** | Every fibre's 384 slots of 12.5 GHz (the C band), one coloured block per wavelength. Click a block to trace that wavelength on the map. |
| **Plan** | Routes 150 wavelengths (58.6 Tb/s) with routing and spectrum assignment: the k shortest paths within reach, lowest free block first. |
| **Cut a fibre** | Restoration runs at once: priority 1 first, then larger rates. Every wavelength that cannot come back gets a reason: out of reach, or no free spectrum (naming the tightest fibre). |
| **Survivability** | Tries every single fibre cut, worst first. Then every pair of cuts (351 scenarios). |
| **Best new fibre** | Tries every plausible new fibre (city pairs under 450 km apart). Re-plans the whole network for each one and ranks them by how much traffic loss they remove. Click **Build it** to add one. |
| **Add a service** | Plan your own wavelength between any two cities and see where it lands. |

### Example finding

With the default traffic, cutting **Toronto–Hamilton** hits 48 wavelengths. 44 are restored. 4 are lost:
- two 800G wavelengths whose shortest surviving route is beyond their reach
- two others that find no common free block of spectrum

The planner finds that a **117 km Toronto–Buffalo fibre** would remove **43%** of all traffic lost across single cuts.

## How it works

```
src/engine/network.ts   cities and fibres
src/engine/formats.ts   line rates: spectrum width and reach
src/engine/graph.ts     Dijkstra, and Yen's k shortest loop-free paths
src/engine/rwa.ts       routing and spectrum assignment (first fit, continuity)
src/engine/planner.ts   plan, restore after cuts, survivability, fibre statistics
src/engine/traffic.ts   repeatable demand set (gravity model, seeded random numbers)
src/engine/upgrade.ts   rank candidate new fibres
src/ui/                 map, spectrum view and panels (TypeScript and SVG, no framework)
```

Key design choices:

- **The state is a pure function:** `restore(plan(services), cuts)`.
  - Repairing a fibre just recomputes with fewer cuts, and services return to their planned routes.
  - Every scenario is repeatable, and easy to test.
- **Restoration frees the whole old route,** not only the cut fibre. Restored wavelengths can then reuse spectrum on the surviving fibres.
- **The planner picks rates like a planner would:** the fastest rate that reaches the distance with a 25% margin. That leaves room for a longer restoration route.

## Run it

You need Node.js 20 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # 21 tests
npm run build      # static site in dist/
```

### Publish the live demo

1. Push the repository to GitHub as `lightway`.
2. In the repository settings, open **Pages** and set **Source** to **GitHub Actions**.
3. The included workflow tests, builds and publishes the site on every push to `main`.

## Tests

`src/engine/engine.test.ts` covers:

- **Paths:**
  - shortest paths and cut avoidance
  - Yen's k shortest paths are loop-free, distinct and sorted
- **Spectrum:**
  - first fit needs the same block free on every fibre
  - rates that cannot reach are refused, with the reason
- **Invariants after every cut:**
  - no slot is used twice
  - every working wavelength owns exactly its block on every fibre of its route
  - no route uses a cut fibre
- **Restoration:**
  - wavelengths that were not hit never move
  - priority 1 is restored before priority 3 when spectrum is short
  - repairing a fibre restores the original plan
  - restored routes are never shorter than planned ones
- **Survivability and upgrades:**
  - the scenario counts add up
  - the best new fibre reduces loss, and the ranking is sorted

## Limits

- Reach is a simple distance limit per rate. Real systems compute signal quality (OSNR) span by span, with amplifiers and filtering.
- No regenerators, and no wavelength conversion.
- Restoration is computed centrally and instantly. Real restoration has signalling and timing.
- First-fit spectrum assignment only. No defragmentation yet.
- Fibre lengths are approximate road distances. New fibres use straight-line distance × 1.25, which ignores lakes.

## What I would do next

1. A span-by-span signal quality model instead of a fixed reach.
2. Spectrum defragmentation: move live wavelengths to open up larger free blocks.
3. 1+1 protection for priority 1 services, with fully separate routes planned in advance.
4. Import a real topology from a file.

## License

MIT
