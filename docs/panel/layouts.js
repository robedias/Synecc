/* SyNECC single-screen layout mock-ups (M01.4).
   Three clickable patterns over the same EXAMPLE data and one shared context (customer + site):
   A. Dockable workbench, B. Linked widget grid, C. Map-centric canvas.
   All numbers are invented examples, not customer data. */
(function () {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const SITES = [
    { id: "lon", name: "London HQ", x: 42, y: 22, block: "10.10.0.0/16", v6: "2001:db8:10::/48", devices: 1240, alerts: 3, tickets: 2,
      subnets: [["10.10.0.0/23", "Users", 91], ["10.10.4.0/24", "Voice", 64], ["10.10.8.0/22", "Wi-Fi corporate", 87], ["10.10.20.0/26", "Management", 40]],
      zones: [["lon.example.internal", 96], ["10.10.in-addr.arpa", 88]], alertList: ["Wi-Fi corporate pool at 87%", "3 stale A records in lon.example.internal", "Connector run delayed 2 h"] },
    { id: "nyc", name: "New York", x: 26, y: 36, block: "10.20.0.0/16", v6: "2001:db8:20::/48", devices: 860, alerts: 1, tickets: 1,
      subnets: [["10.20.0.0/23", "Users", 72], ["10.20.4.0/24", "Voice", 38], ["10.20.8.0/23", "Wi-Fi guest", 95]],
      zones: [["nyc.example.internal", 92]], alertList: ["Wi-Fi guest pool at 95%"] },
    { id: "sao", name: "São Paulo", x: 30, y: 62, block: "10.30.0.0/16", v6: "2001:db8:30::/48", devices: 410, alerts: 0, tickets: 0,
      subnets: [["10.30.0.0/24", "Users", 55], ["10.30.2.0/25", "Servers", 31]], zones: [["sao.example.internal", 99]], alertList: [] },
    { id: "fra", name: "Frankfurt DC", x: 58, y: 32, block: "10.40.0.0/16", v6: "2001:db8:40::/48", devices: 2150, alerts: 2, tickets: 3,
      subnets: [["10.40.0.0/22", "Servers", 78], ["10.40.8.0/24", "Storage", 66], ["10.40.12.0/26", "Management", 52]],
      zones: [["fra.example.internal", 84], ["40.10.in-addr.arpa", 71]], alertList: ["Overlap 10.40.8.0/24 in two network views", "Missing PTR for 14 servers"] },
    { id: "sin", name: "Singapore", x: 77, y: 58, block: "10.50.0.0/16", v6: "2001:db8:50::/48", devices: 520, alerts: 1, tickets: 1,
      subnets: [["10.50.0.0/24", "Users", 83], ["10.50.4.0/25", "Voice", 22]], zones: [["sin.example.internal", 94]], alertList: ["Users pool at 83%"] }
  ];
  const LINKS = [["lon", "fra"], ["lon", "nyc"], ["nyc", "sao"], ["fra", "sin"], ["lon", "sin"]];
  const MODULES = ["Overview", "IPAM", "DHCP", "DNS", "Devices", "Alerts", "Audit log", "Tickets", "Subnet planner"];

  const state = { pattern: "A", site: "lon", period: "30d", customer: "Example Customer" };
  const site = () => SITES.find(s => s.id === state.site);
  const tone = v => v >= 90 ? "var(--crit)" : v >= 80 ? "var(--warn)" : "var(--good)";
  const bar = v => `<div class="lm-bar"><div style="width:${v}%;background:${tone(v)}"></div></div>`;

  // Content of one module, for the current site; shared by every pattern.
  function moduleBody(mod) {
    const s = site();
    switch (mod) {
      case "Overview": return `<div class="lm-kpis"><div><b>${s.devices}</b><span>devices</span></div><div><b>${s.subnets.length}</b><span>subnets</span></div><div><b>${Math.max(...s.subnets.map(x => x[2]))}%</b><span>fullest pool</span></div><div><b>${s.alerts}</b><span>open alerts</span></div></div>`;
      case "IPAM": return `<div class="lm-mono">${esc(s.block)} · ${esc(s.v6)}</div><table class="lm-t"><tr><th>Subnet</th><th>Use</th><th>Used</th></tr>${s.subnets.map(x => `<tr><td class="lm-mono">${esc(x[0])}</td><td>${esc(x[1])}</td><td>${bar(x[2])}${x[2]}%</td></tr>`).join("")}</table>`;
      case "DHCP": return `<table class="lm-t"><tr><th>Pool</th><th>Utilization</th></tr>${s.subnets.map(x => `<tr><td>${esc(x[1])}</td><td>${bar(x[2])}${x[2]}%</td></tr>`).join("")}</table>`;
      case "DNS": return `<table class="lm-t"><tr><th>Zone</th><th>Health</th></tr>${s.zones.map(z => `<tr><td class="lm-mono">${esc(z[0])}</td><td>${bar(z[1])}${z[1]}/100</td></tr>`).join("")}</table>`;
      case "Devices": return `<p>${s.devices} devices at ${esc(s.name)}.</p><table class="lm-t"><tr><th>Device</th><th>IP</th><th>Type</th></tr><tr><td>${s.id}-core-sw01</td><td class="lm-mono">${esc(s.block.replace(".0.0/16", ".20.1"))}</td><td>Switch</td></tr><tr><td>${s.id}-rtr01</td><td class="lm-mono">${esc(s.block.replace(".0.0/16", ".20.2"))}</td><td>Router</td></tr><tr><td>${s.id}-wlc01</td><td class="lm-mono">${esc(s.block.replace(".0.0/16", ".20.10"))}</td><td>Wi-Fi controller</td></tr></table>`;
      case "Alerts": return s.alertList.length ? `<ul class="lm-list">${s.alertList.map(a => `<li><span class="lm-dot" style="background:var(--warn)"></span>${esc(a)}</li>`).join("")}</ul>` : `<p class="muted">No open alerts.</p>`;
      case "Audit log": return `<ul class="lm-list"><li>Import run · Infoblox UDDI · 412 rows · 06:00</li><li>Import run · Microsoft IPAM · 1,068 subnets · 06:05</li><li>Grant changed · NOC team · DNS module</li></ul>`;
      case "Tickets": return s.tickets ? `<ul class="lm-list">${Array.from({ length: s.tickets }, (_, i) => `<li>SRV-${1040 + i} · ${esc(s.name)} · open</li>`).join("")}</ul>` : `<p class="muted">No open Serval tickets.</p>`;
      case "Subnet planner": return `<p>Free space in <span class="lm-mono">${esc(s.block)}</span>:</p><ul class="lm-list"><li class="lm-mono">${esc(s.block.replace(".0.0/16", ".64.0/18"))} (16,384 addresses)</li><li class="lm-mono">${esc(s.block.replace(".0.0/16", ".128.0/17"))} (32,768 addresses)</li></ul><p class="muted">Divide or join blocks to plan a new network.</p>`;
    }
    return "";
  }

  const contextBar = () => `<div class="lm-ctx"><label>Customer <select data-ctx="customer"><option>Example Customer</option></select></label>
    <label>Site <select data-ctx="site">${SITES.map(s => `<option value="${s.id}" ${s.id === state.site ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
    <label>Period <select data-ctx="period">${["24h", "7d", "30d"].map(p => `<option ${p === state.period ? "selected" : ""}>${p}</option>`).join("")}</select></label>
    <span class="lm-note">Example data · shared context</span></div>`;

  // ---------- A. Dockable workbench ----------
  const dock = { groups: [["Overview", "IPAM"], ["DNS"], ["Alerts", "Audit log"]], active: [0, 0, 0], focus: 0 };
  function renderA() {
    const tree = SITES.map(s => `<li><button class="lm-link ${s.id === state.site ? "on" : ""}" data-site="${s.id}">${esc(s.name)}</button><ul>${s.subnets.map(x => `<li><button class="lm-link small" data-open="IPAM" data-site="${s.id}">${esc(x[0])}</button></li>`).join("")}</ul></li>`).join("");
    const group = (g, i) => `<section class="lm-panel ${dock.focus === i ? "focus" : ""}" data-group="${i}">
      <div class="lm-tabs" data-drop="${i}">${g.map((t, j) => `<span class="lm-tab ${dock.active[i] === j ? "on" : ""}" draggable="true" data-g="${i}" data-t="${j}">${esc(t)}<button class="lm-x" data-close="${i}:${j}" aria-label="Close ${esc(t)}">×</button></span>`).join("")}
      <span class="lm-grow"></span><button class="lm-icon" data-split="${i}" title="Split: move this tab to a new panel">Split</button></div>
      <div class="lm-body">${g.length ? moduleBody(g[dock.active[i]] || g[0]) : `<p class="muted">Empty panel. Press Ctrl+K to open a module here.</p>`}</div></section>`;
    return `<div class="lm-a">
      <div class="lm-cmd"><button class="lm-btn" data-palette-open>Ctrl+K · Open anything</button>${contextBar()}</div>
      <aside class="lm-tree"><div class="label">Example Customer</div><ul>${tree}</ul></aside>
      <div class="lm-dock" style="grid-template-columns:repeat(${Math.min(dock.groups.length, 3)}, minmax(0,1fr))">${dock.groups.map(group).join("")}</div>
      <div class="lm-hint">Drag a tab onto another panel's tab bar to move it. Split moves the tab into a new panel. Click a site or subnet in the tree to open it.</div>
    </div><div class="lm-palette" hidden><div class="lm-pal-box"><input type="search" placeholder="Type a module, site or address…" aria-label="Command palette"><ul></ul></div></div>`;
  }

  // ---------- B. Linked widget grid ----------
  let order = ["Overview", "DHCP", "DNS", "Alerts", "Devices", "Trend"];
  function trend() {
    const s = site(), base = Math.max(...s.subnets.map(x => x[2])) - 12, n = state.period === "24h" ? 24 : state.period === "7d" ? 7 : 30;
    const pts = Array.from({ length: n }, (_, i) => base + Math.round(12 * i / (n - 1) + 3 * Math.sin(i)));
    const W = 300, H = 90, xs = i => 8 + i * (W - 16) / (n - 1), ys = v => H - 8 - (v - 40) / 60 * (H - 16);
    return `<svg viewBox="0 0 ${W} ${H}" class="lm-spark" role="img" aria-label="Fullest pool trend"><path d="${pts.map((v, i) => (i ? "L" : "M") + xs(i).toFixed(1) + " " + ys(v).toFixed(1)).join(" ")}" fill="none" stroke="var(--accent)" stroke-width="2"/><circle cx="${xs(n - 1)}" cy="${ys(pts[n - 1])}" r="3.5" fill="var(--accent)"/></svg><div class="muted">Fullest pool, last ${esc(state.period)}: ${pts[n - 1]}%</div>`;
  }
  function renderB() {
    const w = id => `<section class="lm-widget" draggable="true" data-w="${id}"><header>${esc(id === "Trend" ? "Capacity trend" : id)}<span class="lm-grip" title="Drag to reorder">⋮⋮</span></header><div class="lm-body">${id === "Trend" ? trend() : moduleBody(id)}</div></section>`;
    return `<div class="lm-b">${contextBar()}<div class="lm-grid">${order.map(w).join("")}</div>
      <div class="lm-hint">Change the site or period at the top: every widget follows. Drag a widget by its header to reorder the grid.</div></div>`;
  }

  // ---------- C. Map-centric canvas ----------
  let sideTab = "IPAM";
  function renderC() {
    const s = site();
    const pos = id => SITES.find(x => x.id === id);
    const map = `<svg viewBox="0 10 100 62" class="lm-map" role="img" aria-label="Example network map">
      ${LINKS.map(([a, b]) => `<line x1="${pos(a).x}" y1="${pos(a).y}" x2="${pos(b).x}" y2="${pos(b).y}" stroke="var(--line)" stroke-width="0.5"/>`).join("")}
      ${SITES.map(x => `<g class="lm-node" data-site="${x.id}" tabindex="0" role="button" aria-label="${esc(x.name)}"><circle cx="${x.x}" cy="${x.y}" r="${1.2 + Math.sqrt(x.devices) / 30}" fill="${x.alerts ? "var(--warn)" : "var(--good)"}" stroke="${x.id === state.site ? "var(--accent)" : "var(--bg)"}" stroke-width="${x.id === state.site ? 1 : 0.4}"/><text x="${x.x + 3.5}" y="${x.y + 1}" font-size="2.4" fill="var(--fg)">${esc(x.name)}</text></g>`).join("")}</svg>`;
    const tabs = ["IPAM", "DHCP", "DNS", "Devices", "Alerts", "Tickets"];
    return `<div class="lm-c">${contextBar()}<div class="lm-cwrap"><div class="lm-mapbox">${map}<div class="lm-legend"><span><span class="lm-dot" style="background:var(--good)"></span>healthy</span><span><span class="lm-dot" style="background:var(--warn)"></span>open alerts</span><span>circle size = devices</span></div></div>
      <aside class="lm-side"><div class="label">Selected site</div><h3>${esc(s.name)}</h3><div class="lm-mono">${esc(s.block)}</div>
      <div class="lm-tabs">${tabs.map(t => `<span class="lm-tab ${t === sideTab ? "on" : ""}" data-side="${t}">${t}</span>`).join("")}</div><div class="lm-body">${moduleBody(sideTab)}</div></aside></div>
      <div class="lm-hint">Click a site on the map. The side panel shows that site's data; the tabs switch modules.</div></div>`;
  }

  // ---------- Shell ----------
  function view() {
    const desc = {
      A: "A. Dockable workbench: tabs and panels you split, move and close, a tree on the left and a command palette (Ctrl+K).",
      B: "B. Linked widget grid: one filter bar drives every widget; drag widgets to rearrange.",
      C: "C. Map-centric canvas: the network map fills the screen; selecting a site opens its details on the side."
    };
    return `<p class="lead">Three clickable mock-ups of the single-screen patterns for M01.4, over the same example data. The site you pick is shared: switch patterns and it stays selected. Try each one, then tell me A, B, C or a mix.</p>
      <div class="lm-switch" role="tablist">${["A", "B", "C"].map(p => `<button role="tab" aria-selected="${state.pattern === p}" data-pattern="${p}">${p === "A" ? "A · Workbench" : p === "B" ? "B · Widget grid" : "C · Map canvas"}</button>`).join("")}</div>
      <p class="note">${desc[state.pattern]}</p>
      <div class="lm-stage" id="lm-stage">${state.pattern === "A" ? renderA() : state.pattern === "B" ? renderB() : renderC()}</div>`;
  }

  function wire(root, rerender) {
    root.querySelectorAll("[data-pattern]").forEach(b => b.onclick = () => { state.pattern = b.dataset.pattern; rerender(); });
    root.querySelectorAll("[data-ctx]").forEach(s => s.onchange = () => { state[s.dataset.ctx] = s.value; rerender(); });
    root.querySelectorAll(".lm-tree [data-site]").forEach(b => b.onclick = () => {
      state.site = b.dataset.site;
      if (b.dataset.open) openInFocus(b.dataset.open);
      rerender();
    });
    // A: tabs, close, split, drag between panels, focus, palette
    root.querySelectorAll(".lm-panel").forEach(p => p.addEventListener("mousedown", () => { dock.focus = +p.dataset.group; }));
    root.querySelectorAll(".lm-tab[data-g]").forEach(t => {
      t.onclick = e => { if (e.target.closest("[data-close]")) return; dock.active[+t.dataset.g] = +t.dataset.t; dock.focus = +t.dataset.g; rerender(); };
      t.ondragstart = e => e.dataTransfer.setData("text/plain", t.dataset.g + ":" + t.dataset.t);
    });
    root.querySelectorAll("[data-drop]").forEach(z => {
      z.ondragover = e => e.preventDefault();
      z.ondrop = e => {
        e.preventDefault();
        const [g, t] = e.dataTransfer.getData("text/plain").split(":").map(Number), to = +z.dataset.drop;
        if (isNaN(g) || g === to) return;
        const [mod] = dock.groups[g].splice(t, 1);
        dock.groups[to].push(mod); dock.active[to] = dock.groups[to].length - 1; dock.active[g] = 0;
        prune(); rerender();
      };
    });
    root.querySelectorAll("[data-close]").forEach(b => b.onclick = () => {
      const [g, t] = b.dataset.close.split(":").map(Number);
      dock.groups[g].splice(t, 1); dock.active[g] = 0; prune(); rerender();
    });
    root.querySelectorAll("[data-split]").forEach(b => b.onclick = () => {
      const g = +b.dataset.split; if (dock.groups.length >= 4 || dock.groups[g].length < 2) return;
      const [mod] = dock.groups[g].splice(dock.active[g], 1);
      dock.groups.push([mod]); dock.active.push(0); dock.active[g] = 0; rerender();
    });
    const pal = root.querySelector(".lm-palette");
    const openPal = () => {
      if (!pal) return;
      pal.hidden = false;
      const input = pal.querySelector("input"), ul = pal.querySelector("ul");
      const items = MODULES.map(m => ({ label: "Open " + m, run: () => openInFocus(m) })).concat(SITES.map(s => ({ label: "Go to site " + s.name, run: () => { state.site = s.id; } })));
      const draw = () => { const q = input.value.toLowerCase(); ul.innerHTML = items.filter(i => i.label.toLowerCase().includes(q)).slice(0, 8).map((i, k) => `<li><button data-k="${items.indexOf(i)}">${esc(i.label)}</button></li>`).join(""); ul.querySelectorAll("button").forEach(b => b.onclick = () => { items[+b.dataset.k].run(); pal.hidden = true; rerender(); }); };
      input.value = ""; draw(); input.oninput = draw; input.focus();
      input.onkeydown = e => { if (e.key === "Escape") pal.hidden = true; if (e.key === "Enter") { const f = ul.querySelector("button"); if (f) f.click(); } };
      pal.onclick = e => { if (e.target === pal) pal.hidden = true; };
    };
    const po = root.querySelector("[data-palette-open]"); if (po) po.onclick = openPal;
    root._openPal = openPal;
    // B: drag to reorder widgets
    root.querySelectorAll(".lm-widget").forEach(w => {
      w.ondragstart = e => e.dataTransfer.setData("text/plain", w.dataset.w);
      w.ondragover = e => e.preventDefault();
      w.ondrop = e => { e.preventDefault(); const from = e.dataTransfer.getData("text/plain"), to = w.dataset.w; const a = order.indexOf(from), b = order.indexOf(to); if (a < 0 || b < 0) return; order.splice(a, 1); order.splice(b, 0, from); rerender(); };
    });
    // C: map nodes and side tabs
    root.querySelectorAll(".lm-node").forEach(n => { n.onclick = () => { state.site = n.dataset.site; rerender(); }; n.onkeydown = e => { if (e.key === "Enter") n.onclick(); }; });
    root.querySelectorAll("[data-side]").forEach(t => t.onclick = () => { sideTab = t.dataset.side; rerender(); });
  }
  function openInFocus(mod) {
    if (!dock.groups.length) { dock.groups.push([]); dock.active.push(0); }
    const g = Math.min(dock.focus, dock.groups.length - 1), i = dock.groups[g].indexOf(mod);
    if (i >= 0) dock.active[g] = i; else { dock.groups[g].push(mod); dock.active[g] = dock.groups[g].length - 1; }
  }
  function prune() {
    for (let i = dock.groups.length - 1; i >= 0; i--) if (!dock.groups[i].length && dock.groups.length > 1) { dock.groups.splice(i, 1); dock.active.splice(i, 1); }
    dock.focus = Math.min(dock.focus, dock.groups.length - 1);
  }
  document.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && state.pattern === "A") {
      const root = document.getElementById("lm-root"); if (root && root._openPal) { e.preventDefault(); root._openPal(); }
    }
  });

  window.SynLayouts = {
    css: `
.lm-switch{display:flex;gap:6px;flex-wrap:wrap}.lm-switch button{background:var(--surface);border:1px solid var(--line);border-radius:6px;padding:8px 14px;cursor:pointer;font-weight:600}
.lm-switch button[aria-selected="true"]{border-color:var(--accent);color:var(--accent)}
.lm-stage{border:1px solid var(--line);border-radius:10px;background:var(--bg);padding:12px;min-height:520px;overflow:auto}
.lm-ctx{display:flex;flex-wrap:wrap;gap:10px;align-items:center;font-size:12px;color:var(--muted)}.lm-ctx select{background:var(--surface-2);border:1px solid var(--line);border-radius:6px;padding:4px 6px;color:var(--fg);margin-left:4px}
.lm-note{margin-left:auto;font-size:11px;border:1px dashed var(--line);border-radius:999px;padding:1px 8px}
.lm-hint{font-size:12px;color:var(--muted);margin-top:8px}
.lm-body{padding:10px 12px;font-size:13px;overflow:auto}.lm-body p{margin:0 0 6px}
.lm-mono{font-family:var(--font-mono);font-size:12px}
.lm-t{width:100%;border-collapse:collapse;font-size:12.5px}.lm-t th,.lm-t td{padding:4px 6px;border-bottom:1px solid var(--line);text-align:left;background:transparent;position:static}
.lm-bar{display:inline-block;width:60px;height:6px;background:var(--surface-2);border-radius:3px;margin-right:6px;vertical-align:middle;overflow:hidden}.lm-bar div{height:100%}
.lm-kpis{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.lm-kpis div{background:var(--surface-2);border-radius:6px;padding:8px}.lm-kpis b{display:block;font-family:var(--font-display);font-size:22px}.lm-kpis span{font-size:11px;color:var(--muted)}
.lm-list{margin:0;padding-left:0;list-style:none;display:grid;gap:6px}.lm-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px}
.lm-a{display:grid;grid-template-columns:200px minmax(0,1fr);grid-template-rows:auto 1fr auto;gap:10px}
.lm-cmd{grid-column:1/-1;display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.lm-btn{background:var(--surface-2);border:1px solid var(--line);border-radius:6px;padding:6px 10px;cursor:pointer;font-family:var(--font-mono);font-size:12px}
.lm-tree{background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:10px;font-size:13px;overflow:auto;max-height:470px}.lm-tree ul{list-style:none;margin:0;padding-left:10px}
.lm-link{background:none;border:0;color:var(--fg);cursor:pointer;padding:2px 0;text-align:left}.lm-link.on{color:var(--accent);font-weight:600}.lm-link.small{color:var(--muted);font-family:var(--font-mono);font-size:11.5px}
.lm-dock{display:grid;gap:10px;min-height:470px}
.lm-panel{background:var(--surface);border:1px solid var(--line);border-radius:8px;display:flex;flex-direction:column;min-width:0}.lm-panel.focus{border-color:var(--accent)}
.lm-tabs{display:flex;gap:2px;align-items:center;border-bottom:1px solid var(--line);padding:4px 4px 0;flex-wrap:wrap;min-height:34px}
.lm-tab{display:inline-flex;align-items:center;gap:4px;padding:6px 10px;border-radius:6px 6px 0 0;cursor:pointer;font-size:12.5px;color:var(--muted)}.lm-tab.on{background:var(--surface-2);color:var(--fg)}
.lm-x{background:none;border:0;color:var(--muted);cursor:pointer;padding:0 2px}.lm-grow{flex:1}.lm-icon{background:none;border:1px solid var(--line);border-radius:4px;font-size:11px;padding:2px 6px;cursor:pointer;color:var(--muted)}
.lm-hint{grid-column:1/-1}
.lm-palette{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;justify-content:center;align-items:flex-start;padding-top:12vh;z-index:20}
.lm-palette[hidden]{display:none}
.lm-pal-box{background:var(--surface);border:1px solid var(--accent);border-radius:10px;width:min(520px,92vw);padding:10px}.lm-pal-box input{width:100%;background:var(--surface-2);border:1px solid var(--line);border-radius:6px;padding:8px 10px;color:var(--fg)}
.lm-pal-box ul{list-style:none;margin:8px 0 0;padding:0}.lm-pal-box button{width:100%;text-align:left;background:none;border:0;padding:7px 8px;border-radius:6px;cursor:pointer;color:var(--fg)}.lm-pal-box button:hover{background:var(--surface-2)}
.lm-b{display:grid;gap:10px}.lm-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px}
.lm-widget{background:var(--surface);border:1px solid var(--line);border-radius:8px;min-width:0}.lm-widget header{display:flex;justify-content:space-between;padding:8px 12px;border-bottom:1px solid var(--line);font-weight:600;font-size:13px;cursor:grab}
.lm-grip{color:var(--muted);letter-spacing:-2px}.lm-spark{width:100%;height:90px}
.lm-c{display:grid;gap:10px}.lm-cwrap{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:10px}
@media (max-width:860px){.lm-cwrap,.lm-a{grid-template-columns:1fr}}
.lm-mapbox{background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:8px}.lm-map{width:100%;height:auto;display:block}.lm-node{cursor:pointer}
.lm-legend{display:flex;gap:14px;font-size:11.5px;color:var(--muted);padding:4px}
.lm-side{background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:10px;display:grid;gap:6px;align-content:start;min-width:0}.lm-side h3{font-size:16px}
`,
    view,
    mount(app, rerenderAll) { const root = app.querySelector("#lm-stage")?.parentElement; if (!root) return; root.id = "lm-root"; wire(root, rerenderAll); }
  };
})();
