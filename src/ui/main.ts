/**
 * Lightway user interface. Plain TypeScript and SVG, no framework.
 * All planning runs in the browser, so the built site works as static files (GitHub Pages).
 */
import { FORMATS, RATES, SLOTS, type Rate } from "../engine/formats";
import { NETWORK, type City, type Network } from "../engine/network";
import { doubleCuts, fibreStats, latencyMs, plan, restore, singleCuts, type Baseline, type Restoration, type Scenario } from "../engine/planner";
import type { Assignment, Service } from "../engine/rwa";
import { demands } from "../engine/traffic";
import { rankUpgrades, type UpgradeOption } from "../engine/upgrade";

// ------------------------------------------------------------------ state

const S = {
  net: { cities: NETWORK.cities, fibres: [...NETWORK.fibres] } as Network,
  added: new Set<string>(), // fibres added by the upgrade planner
  services: demands(NETWORK, 150),
  cuts: new Set<string>(),
  fibre: "TOR-HAM" as string | null,
  service: null as string | null,
  tab: "fibre",
  base: null as unknown as Baseline,
  rest: null as unknown as Restoration,
  single: null as Scenario[] | null,
  double: null as Scenario[] | null,
  upgrades: null as { before: { totalLostGbps: number; worstCut: string; worstLostGbps: number }; options: UpgradeOption[] } | null,
  busy: "",
};

const cityById = () => new Map(S.net.cities.map((c) => [c.id, c]));
const fibreById = () => new Map(S.net.fibres.map((f) => [f.id, f]));
const svcById = () => new Map(S.services.map((s) => [s.id, s]));
const $ = (id: string) => document.getElementById(id)!;
const esc = (s: unknown) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const name = (id: string) => cityById().get(id)?.name ?? id;
const fname = (fid: string) => {
  const f = fibreById().get(fid);
  return f ? `${name(f.a)} – ${name(f.b)}` : fid;
};
const tb = (gbps: number) => (gbps >= 1000 ? `${(gbps / 1000).toFixed(1)} Tb/s` : `${gbps} Gb/s`);

function replan() {
  S.base = plan(S.net, S.services);
  S.single = S.double = null;
  S.upgrades = null;
  recompute();
}

function recompute() {
  S.rest = restore(S.base, S.cuts);
  render();
}

// ------------------------------------------------------------------ colours

/** Stable, well-spread hue per service. */
function svcColour(id: string, light = 58): string {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${(h * 137.5) % 360} 75% ${light}%)`;
}

function utilColour(u: number): string {
  if (u < 0.5) return "#3ddbd9";
  if (u < 0.8) return "#ffd166";
  return "#ff5a5f";
}

// ------------------------------------------------------------------ map

const W = 1000;
const H = 640;
function projector(cities: City[]) {
  const lat0 = cities.reduce((s, c) => s + c.lat, 0) / cities.length;
  const k = Math.cos((lat0 * Math.PI) / 180);
  const xs = cities.map((c) => c.lon * k);
  const ys = cities.map((c) => -c.lat);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const pad = 60;
  const sc = Math.min((W - 2 * pad) / (x1 - x0), (H - 2 * pad) / (y1 - y0));
  const ox = (W - sc * (x1 - x0)) / 2;
  const oy = (H - sc * (y1 - y0)) / 2;
  return (c: { lat: number; lon: number }) => [ox + (c.lon * k - x0) * sc, oy + (-c.lat - y0) * sc] as const;
}

function routeLine(path: Assignment["path"], proj: ReturnType<typeof projector>, offset = 0): string {
  const cities = cityById();
  return path.nodes
    .map((n, i) => {
      const [x, y] = proj(cities.get(n)!);
      return `${i ? "L" : "M"}${(x + offset).toFixed(1)},${(y + offset).toFixed(1)}`;
    })
    .join("");
}

function renderMap() {
  const proj = projector(S.net.cities);
  const cities = cityById();
  const stats = new Map(fibreStats(S.rest.spectrum).map((s) => [s.fibre, s]));
  let g = "";
  // graticule, so it reads as a map
  for (let lat = 40; lat <= 48; lat++) {
    const [, y] = proj({ lat, lon: -77 });
    g += `<line x1="0" x2="${W}" y1="${y}" y2="${y}" stroke="#14203a" stroke-width="1"/><text x="6" y="${y - 3}" fill="#2a3a58" font-size="10">${lat}°N</text>`;
  }
  for (let lon = -84; lon <= -70; lon += 2) {
    const [x] = proj({ lat: 44, lon });
    g += `<line y1="0" y2="${H}" x1="${x}" x2="${x}" stroke="#14203a" stroke-width="1"/><text x="${x + 3}" y="${H - 6}" fill="#2a3a58" font-size="10">${-lon}°W</text>`;
  }
  for (const f of S.net.fibres) {
    const [x1, y1] = proj(cities.get(f.a)!);
    const [x2, y2] = proj(cities.get(f.b)!);
    const st = stats.get(f.id)!;
    const cut = S.cuts.has(f.id);
    const sel = S.fibre === f.id;
    const col = cut ? "#ff5a5f" : utilColour(st.utilisation);
    const w = 2 + st.utilisation * 7;
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    g += `<g class="fibre" data-f="${f.id}">
      <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="transparent" stroke-width="16"/>
      ${sel ? `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#ffffff" stroke-opacity=".25" stroke-width="${w + 8}" stroke-linecap="round"/>` : ""}
      <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="${cut ? 2.5 : w}" stroke-linecap="round" ${cut ? 'stroke-dasharray="6 6"' : ""} ${S.added.has(f.id) ? 'stroke-dasharray="2 5"' : ""} opacity="${cut ? 1 : 0.85}"/>
      ${cut ? `<text x="${mx}" y="${my + 5}" text-anchor="middle" font-size="16" fill="#ff5a5f">✂</text>` : ""}
      <title>${esc(fname(f.id))}: ${f.km} km, ${(st.utilisation * 100).toFixed(0)}% of spectrum, ${st.services} wavelengths${cut ? " (CUT)" : ""}</title></g>`;
  }
  // selected service: planned route ghost, current route bright
  if (S.service) {
    const planned = S.base.assigned.get(S.service);
    const now = S.rest.routes.get(S.service);
    const restored = S.rest.restored.has(S.service);
    if (planned && (restored || S.rest.failed.has(S.service)))
      g += `<path d="${routeLine(planned.path, proj)}" fill="none" stroke="#ff5ab4" stroke-opacity=".35" stroke-width="4" stroke-dasharray="3 6"/>`;
    if (now)
      g += `<path d="${routeLine(now.path, proj, 0)}" fill="none" stroke="${restored ? "#b388ff" : "#ff5ab4"}" stroke-width="4.5" ${restored ? 'stroke-dasharray="10 5"' : ""} stroke-linejoin="round"/>`;
  }
  for (const c of S.net.cities) {
    const [x, y] = proj(c);
    const r = 4 + Math.sqrt(c.weight) * 2;
    const svc = S.service ? svcById().get(S.service) : null;
    const end = svc && (svc.a === c.id || svc.z === c.id);
    g += `<g class="city"><circle cx="${x}" cy="${y}" r="${r}" fill="${end ? "#ff5ab4" : "#1c2a44"}" stroke="${end ? "#fff" : "#8fb3ff"}" stroke-width="1.5"/>
      <text x="${x + r + 4}" y="${y + 4}">${esc(c.name)}</text></g>`;
  }
  const svg = $("map");
  svg.innerHTML = g;
  svg.querySelectorAll<SVGGElement>(".fibre").forEach((el) =>
    el.addEventListener("click", () => {
      S.fibre = el.dataset.f!;
      setTab("fibre");
      render();
    }),
  );
}

// ------------------------------------------------------------------ spectrum canvas


function renderSpectrum() {
  const cv = $("spectrum") as HTMLCanvasElement;
  const rows = S.net.fibres.map((f) => f.id);

  const label = 150;
  const rowH = 11;
  const h = rows.length * rowH + 22;
  const dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth;
  cv.width = w * dpr;
  cv.height = h * dpr;
  cv.style.height = `${h}px`;
  const g = cv.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const cw = (w - label - 8) / SLOTS;
  const owners = [...S.services.map((s) => s.id)];
  rows.forEach((fid, r) => {
    const y = r * rowH;
    const arr = S.rest.spectrum.get(fid)!;
    const cut = S.cuts.has(fid);
    g.fillStyle = fid === S.fibre ? "#24183a" : r % 2 ? "#0c1220" : "#0e1525";
    g.fillRect(0, y, w, rowH);
    g.fillStyle = cut ? "#ff5a5f" : fid === S.fibre ? "#ffffff" : "#8fa0b8";
    g.font = "11px ui-monospace, monospace";
    g.fillText((cut ? "✂ " : "") + fname(fid), 4, y + rowH - 2);
    for (let i = 0; i < SLOTS; i++) {
      const o = arr[i];
      if (o === -1) continue;
      const id = owners[o];
      g.fillStyle = id === S.service ? "#ffffff" : svcColour(id, 55);
      g.fillRect(label + i * cw, y + 1.5, Math.max(cw - 0.15, 0.6), rowH - 3);
    }
  });
  g.fillStyle = "#56657c";
  g.font = "10px ui-monospace, monospace";
  const yb = rows.length * rowH + 14;
  for (const t of [0, 96, 192, 288, 384]) {
    const thz = (191.325 + (t * 12.5) / 1000).toFixed(2);
    g.fillText(`${thz} THz`, label + t * cw - (t === 384 ? 60 : 0), yb);
  }
  cv.onmousemove = (e) => {
    const rect = cv.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const r = Math.floor(y / rowH);
    const i = Math.floor((x - label) / cw);
    const tip = $("spec-tip");
    if (r < 0 || r >= rows.length || i < 0 || i >= SLOTS) {
      tip.style.display = "none";
      return;
    }
    const o = S.rest.spectrum.get(rows[r])![i];
    const svc = o >= 0 ? S.services[o] : null;
    tip.textContent = svc ? `${svc.id} ${name(svc.a)} – ${name(svc.z)} ${svc.rate}  slot ${i}` : `${fname(rows[r])}  slot ${i} free`;
    tip.style.display = "block";
    tip.style.left = `${x + 22}px`;
    tip.style.top = `${y + 40}px`;
  };
  cv.onmouseleave = () => ($("spec-tip").style.display = "none");
  cv.onclick = (e) => {
    const rect = cv.getBoundingClientRect();
    const r = Math.floor((e.clientY - rect.top) / rowH);
    const i = Math.floor((e.clientX - rect.left - label) / cw);
    if (r < 0 || r >= rows.length) return;
    if (i >= 0 && i < SLOTS) {
      const o = S.rest.spectrum.get(rows[r])![i];
      if (o >= 0) {
        S.service = S.services[o].id;
        S.fibre = rows[r];
        render();
        return;
      }
    }
    S.fibre = rows[r];
    setTab("fibre");
    render();
  };
}

// ------------------------------------------------------------------ side panels

function svcRow(s: Service, extra = ""): string {
  const route = S.rest.routes.get(s.id);
  return `<tr class="pick ${S.service === s.id ? "sel" : ""}" data-s="${s.id}"><td>${s.id}</td><td>${esc(name(s.a))} – ${esc(name(s.z))}</td>
    <td>${s.rate}</td><td><span class="pill ${s.priority === 1 ? "p1" : ""}">P${s.priority}</span></td>
    <td class="n">${route ? Math.round(route.path.km) + " km" : "—"}</td>${extra}</tr>`;
}

function bindRows(root: HTMLElement) {
  root.querySelectorAll<HTMLTableRowElement>("tr[data-s]").forEach((tr) =>
    tr.addEventListener("click", () => {
      S.service = S.service === tr.dataset.s ? null : tr.dataset.s!;
      render();
    }),
  );
}

function renderFibreTab() {
  const el = $("tab-fibre");
  if (!S.fibre) {
    el.innerHTML = `<p class="note">Click a fibre on the map.</p>`;
    return;
  }
  const f = fibreById().get(S.fibre)!;
  const st = fibreStats(S.rest.spectrum).find((x) => x.fibre === f.id)!;
  const cut = S.cuts.has(f.id);
  const on = [...S.rest.routes.values()].filter((a) => a.path.fibres.includes(f.id)).map((a) => svcById().get(a.service)!);
  const plannedOn = cut ? [...S.base.assigned.values()].filter((a) => a.path.fibres.includes(f.id)) : [];
  el.innerHTML = `
    <div class="row" style="justify-content:space-between"><div><div class="big">${esc(fname(f.id))}</div><div class="dim">${f.km} km · ${latencyMs(f.km).toFixed(2)} ms one way${S.added.has(f.id) ? " · proposed new fibre" : ""}</div></div>
      <button class="act ${cut ? "" : "danger"}" id="cut-btn">${cut ? "Repair fibre" : "Cut this fibre"}</button></div>
    <dl class="kv">
      <dt>Spectrum used</dt><dd>${st.used} / ${SLOTS} slots (${(st.utilisation * 100).toFixed(0)}%)</dd>
      <dt>Wavelengths</dt><dd>${st.services}</dd>
      <dt>Fragmentation</dt><dd>${(st.fragmentation * 100).toFixed(0)}%</dd>
      <dt>Capacity carried</dt><dd>${tb(on.reduce((s, x) => s + FORMATS[x.rate].gbps, 0))}</dd>
    </dl>
    <div class="bar"><span style="width:${st.utilisation * 100}%;background:${utilColour(st.utilisation)}"></span></div>
    ${cut ? `<p class="note">This fibre is cut. ${plannedOn.length} wavelengths used it. See the Restoration tab.</p>` : ""}
    <h3>Wavelengths on this fibre</h3>
    ${on.length ? `<table><tr><th>ID</th><th>Route</th><th>Rate</th><th>Prio</th><th>Length</th></tr>${on.map((s) => svcRow(s)).join("")}</table>` : `<p class="note">None.</p>`}`;
  $("cut-btn").onclick = () => {
    cut ? S.cuts.delete(f.id) : S.cuts.add(f.id);
    if (!cut) setTab("restore");
    recompute();
  };
  bindRows(el);
}

function renderRestoreTab() {
  const el = $("tab-restore");
  const r = S.rest;
  if (!S.cuts.size) {
    el.innerHTML = `<p class="note">No fibre is cut. Cut one from the Fibre tab or the map, or run the Survivability analysis.</p>`;
    return;
  }
  const svcs = svcById();
  const restored = [...r.restored.entries()].sort((a, b) => b[1].addedKm - a[1].addedKm);
  const failed = [...r.failed.entries()];
  el.innerHTML = `
    <div class="row" style="justify-content:space-between"><div><div class="big">${r.cuts.length} fibre${r.cuts.length > 1 ? "s" : ""} cut</div>
      <div class="dim">${r.cuts.map((c) => esc(fname(c))).join(", ")}</div></div><button class="act" id="repair-all">Repair all</button></div>
    <dl class="kv">
      <dt>Wavelengths hit</dt><dd>${r.affected.length}</dd>
      <dt>Restored on a new route</dt><dd class="good">${r.restored.size}</dd>
      <dt>Could not be restored</dt><dd class="${r.failed.size ? "bad" : "good"}">${r.failed.size}${r.failed.size ? ` (${tb(r.lostGbps)})` : ""}</dd>
    </dl>
    <p class="note">Restoration order: priority 1 first, then larger rates. Each wavelength needs one free block of slots on every fibre of a route within its optical reach.</p>
    ${failed.length ? `<h3 class="bad">Not restored</h3><table><tr><th>ID</th><th>Route</th><th>Rate</th><th>Prio</th><th>Was</th><th>Reason</th></tr>
      ${failed.map(([id, x]) => svcRow(svcs.get(id)!, `<td class="dim" style="font-size:12px">${esc(x.reason)}</td>`).replace(/<td class="n">.*?<\/td>/, `<td class="n">${Math.round(x.before.path.km)} km</td>`)).join("")}</table>` : ""}
    ${restored.length ? `<h3 class="good">Restored</h3><table><tr><th>ID</th><th>Route</th><th>Rate</th><th>Prio</th><th>Now</th><th>Extra delay</th></tr>
      ${restored.map(([id, x]) => svcRow(svcs.get(id)!, `<td class="n">+${latencyMs(x.addedKm).toFixed(2)} ms</td>`)).join("")}</table>` : ""}`;
  $("repair-all").onclick = () => {
    S.cuts.clear();
    recompute();
  };
  bindRows(el);
}

function scenarioTable(list: Scenario[], n: number): string {
  return `<table><tr><th>Cut</th><th>Hit</th><th>Lost</th><th>Lost P1</th><th>Lost capacity</th><th></th></tr>${list
    .slice(0, n)
    .map(
      (s, i) => `<tr><td>${s.cuts.map((c) => esc(fname(c))).join(" + ")}</td><td class="n">${s.affected}</td>
      <td class="n ${s.failed ? "bad" : "good"}">${s.failed}</td><td class="n ${s.failedHigh ? "bad" : ""}">${s.failedHigh}</td>
      <td class="n">${s.lostGbps ? tb(s.lostGbps) : "—"}</td><td><button class="act" data-scn="${i}" data-list="${list === S.single ? "single" : "double"}">Show</button></td></tr>`,
    )
    .join("")}</table>`;
}

function renderSurviveTab() {
  const el = $("tab-survive");
  if (!S.single) S.single = singleCuts(S.base);
  const single = S.single;
  const lossy = single.filter((s) => s.failed);
  let html = `<p class="note">Every possible fibre cut is tried on the planned network, and restoration is run each time.</p>
    <dl class="kv"><dt>Single cuts with no loss</dt><dd class="${lossy.length ? "warn" : "good"}">${single.length - lossy.length} of ${single.length}</dd>
    <dt>Worst single cut</dt><dd>${lossy.length ? `${esc(fname(single[0].cuts[0]))}: ${tb(single[0].lostGbps)} lost` : "none lose traffic"}</dd></dl>
    <h3>Single fibre cuts, worst first</h3>${scenarioTable(single, 8)}`;
  html += `<h3>Two cuts at once</h3>`;
  if (S.double) {
    const d = S.double;
    const bad = d.filter((s) => s.failed).length;
    html += `<p class="note">${d.length} pairs tried. ${bad} lose traffic.</p>${scenarioTable(d, 6)}`;
  } else {
    html += `<button class="act" id="run-double" ${S.busy ? "disabled" : ""}>Try all ${(single.length * (single.length - 1)) / 2} pairs</button>`;
  }
  html += `<h3>Which one new fibre helps most?</h3>`;
  if (S.upgrades) {
    const u = S.upgrades;
    html += `<p class="note">Each candidate is a city pair under 450 km apart, routed at 1.25× the straight-line distance. Score: traffic lost, summed over every single cut. Now: ${tb(u.before.totalLostGbps)}.</p>
      <table><tr><th>New fibre</th><th>Length</th><th>Loss after</th><th>Better by</th><th></th></tr>${u.options
        .slice(0, 6)
        .map(
          (o, i) => `<tr><td>${esc(name(o.fibre.a))} – ${esc(name(o.fibre.b))}</td><td class="n">${o.fibre.km} km</td><td class="n">${tb(o.after.totalLostGbps)}</td>
          <td class="n good">${(o.gain * 100).toFixed(0)}%</td><td><button class="act primary" data-up="${i}">Build it</button></td></tr>`,
        )
        .join("")}</table>`;
  } else {
    html += `<button class="act primary" id="run-upgrade" ${S.busy ? "disabled" : ""}>Find the best new fibre</button>`;
  }
  if (S.busy) html += `<div class="progress"><span id="prog"></span></div><p class="note">${esc(S.busy)}</p>`;
  if (S.added.size) html += `<p class="note">Added fibres: ${[...S.added].map((f) => esc(fname(f))).join(", ")}. <a href="#" id="reset-net" style="color:var(--violet)">Reset network</a></p>`;
  el.innerHTML = html;

  el.querySelectorAll<HTMLButtonElement>("button[data-scn]").forEach((b) =>
    b.addEventListener("click", () => {
      const list = b.dataset.list === "single" ? S.single! : S.double!;
      S.cuts = new Set(list[Number(b.dataset.scn)].cuts);
      S.fibre = list[Number(b.dataset.scn)].cuts[0];
      setTab("restore");
      recompute();
    }),
  );
  const rd = document.getElementById("run-double");
  if (rd)
    rd.onclick = async () => {
      S.busy = "Trying every pair of cuts…";
      render();
      await new Promise((r) => setTimeout(r, 30));
      S.double = doubleCuts(S.base);
      S.busy = "";
      render();
    };
  const ru = document.getElementById("run-upgrade");
  if (ru)
    ru.onclick = async () => {
      S.busy = "Re-planning the network once for each candidate fibre…";
      render();
      S.upgrades = await rankUpgrades(S.net, S.services, (done, total) => {
        const p = document.getElementById("prog");
        if (p) p.style.width = `${(done / total) * 100}%`;
      });
      S.busy = "";
      render();
    };
  el.querySelectorAll<HTMLButtonElement>("button[data-up]").forEach((b) =>
    b.addEventListener("click", () => {
      const o = S.upgrades!.options[Number(b.dataset.up)];
      S.net = { cities: S.net.cities, fibres: [...S.net.fibres, o.fibre] };
      S.added.add(o.fibre.id);
      S.cuts.clear();
      S.fibre = o.fibre.id;
      replan();
    }),
  );
  const rn = document.getElementById("reset-net");
  if (rn)
    rn.onclick = (e) => {
      e.preventDefault();
      S.net = { cities: NETWORK.cities, fibres: [...NETWORK.fibres] };
      S.added.clear();
      S.cuts.clear();
      replan();
    };
}

function renderServicesTab() {
  const el = $("tab-services");
  const opts = S.net.cities.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("");
  const blocked = [...S.base.blocked.entries()];
  el.innerHTML = `
    <h3 style="margin-top:0">Add a service</h3>
    <div class="row"><select id="n-a" aria-label="From">${opts}</select><select id="n-z" aria-label="To">${opts}</select>
      <select id="n-r" aria-label="Rate">${RATES.map((r) => `<option ${r === "400G" ? "selected" : ""}>${r}</option>`).join("")}</select>
      <select id="n-p" aria-label="Priority"><option value="1">P1</option><option value="2" selected>P2</option><option value="3">P3</option></select>
      <button class="act primary" id="n-add">Plan it</button></div>
    <p class="note" id="n-msg">Reach: ${RATES.map((r) => `${r} ${FORMATS[r].reachKm} km / ${FORMATS[r].ghz} GHz`).join(" · ")}</p>
    ${blocked.length ? `<h3 class="bad">Could not be planned</h3><table>${blocked.map(([id, why]) => svcRow(svcById().get(id)!, `<td class="dim">${esc(why)}</td>`)).join("")}</table>` : ""}
    <h3>${S.services.length} services · ${tb(S.services.reduce((s, x) => s + FORMATS[x.rate].gbps, 0))}</h3>
    <table><tr><th>ID</th><th>Route</th><th>Rate</th><th>Prio</th><th>Length</th></tr>${S.services.map((s) => svcRow(s)).join("")}</table>`;
  ($("n-z") as HTMLSelectElement).value = "TOR";
  $("n-add").onclick = () => {
    const a = ($("n-a") as HTMLSelectElement).value;
    const z = ($("n-z") as HTMLSelectElement).value;
    if (a === z) {
      $("n-msg").textContent = "Pick two different cities.";
      return;
    }
    const svc: Service = { id: `U${String(S.services.filter((s) => s.id.startsWith("U")).length + 1).padStart(2, "0")}`, a, z,
      rate: ($("n-r") as HTMLSelectElement).value as Rate, priority: Number(($("n-p") as HTMLSelectElement).value) as 1 | 2 | 3 };
    S.services = [...S.services, svc];
    S.service = svc.id;
    replan();
    const why = S.base.blocked.get(svc.id);
    setTab("services");
    $("n-msg").innerHTML = why ? `<span class="bad">${svc.id} could not be planned: ${esc(why)}</span>` : `<span class="good">${svc.id} planned: ${Math.round(S.base.assigned.get(svc.id)!.path.km)} km, slots ${S.base.assigned.get(svc.id)!.first}–${S.base.assigned.get(svc.id)!.first + S.base.assigned.get(svc.id)!.count - 1}.</span>`;
  };
  bindRows(el);
}

function setTab(t: string) {
  S.tab = t;
  document.querySelectorAll<HTMLButtonElement>(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === t));
  document.querySelectorAll<HTMLElement>(".tab").forEach((d) => (d.hidden = d.id !== `tab-${t}`));
}
document.querySelectorAll<HTMLButtonElement>(".tabs button").forEach((b) =>
  b.addEventListener("click", () => {
    setTab(b.dataset.tab!);
    render();
  }),
);

function renderChips() {
  const total = S.services.reduce((s, x) => s + FORMATS[x.rate].gbps, 0);
  const r = S.rest;
  $("chips").innerHTML = [
    `<span class="chip">${S.net.cities.length} cities · ${S.net.fibres.length} fibres</span>`,
    `<span class="chip">${S.services.length} wavelengths · ${tb(total)}</span>`,
    S.cuts.size ? `<span class="chip bad">${S.cuts.size} cut</span>` : `<span class="chip ok">no cuts</span>`,
    S.cuts.size ? `<span class="chip ${r.failed.size ? "bad" : "ok"}">restored ${r.restored.size}/${r.affected.length}</span>` : "",
  ].join("");
}

function render() {
  renderChips();
  renderMap();
  renderSpectrum();
  ({ fibre: renderFibreTab, restore: renderRestoreTab, survive: renderSurviveTab, services: renderServicesTab })[S.tab as "fibre"]();
}

addEventListener("resize", () => renderSpectrum());
replan();
