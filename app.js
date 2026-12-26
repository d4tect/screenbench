import { Lua } from "./vendor/lua51.js";
import { Vfs, zipLayers, gamePath, clean, ext, mime, parseLoose } from "./files.js?v=3";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const sid = Math.random().toString(36).slice(2, 10);
const TEXT = new Set(["lua", "json", "jsonc", "jbeam", "pc", "txt"]);
const BUILTIN = new Set(["gauges/genericGauges", "etkGauges", "gauges/etkGauges", "beamNavigator"]);
const vfs = new Vfs();
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem("screenbench." + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem("screenbench." + k, JSON.stringify(v)); } catch { } }
};
let presets = {};
let car = null;
let lua = null;
let fns = null;
let running = false;
let current = null;
let touchName = null;
let cal = { cx: 0, cz: 0, w: 0.35, h: 0.12 };
let calKnown = false;
let zones = [];
let zoneMemory = new Map();
let folder = null;
let carState = {};
const screens = new Map();
const inputs = { ignition: 2, gear: "P", speed: 0, rpm: 750, throttle: 0, brake: 0, steering: 0, fuel: 0.62, battery: 0.7, water: 88, oil: 94, outside: 9, tyre: 2.4, lights: 0, left: false, right: false, hazard: false, parkingbrake: false, checkengine: false, music: true, metric: true };
const pointer = { x: -9, z: -9, click: false, down: false, up: false, wheel: 0 };

const logs = [];
let logMode = "problems";
let logDirty = false;
let problems = 0;
let prints = 0;
const noisy = new Map();
function addLog(level, from, text) {
  const key = level + from + text;
  const had = noisy.get(key);
  if (had) { had.n++; logDirty = true; return; }
  const row = { level, from, text, n: 1 };
  noisy.set(key, row);
  logs.push(row);
  if (level === "print" && ++prints > 500) {
    const at = logs.findIndex((l) => l.level === "print");
    const old = logs.splice(at, 1)[0];
    prints--;
    noisy.delete(old.level + old.from + old.text);
  }
  if (level !== "print") problems++;
  logDirty = true;
}
function line(cls, a, b, n) {
  const d = document.createElement("div");
  d.className = cls;
  const x = document.createElement("b");
  x.textContent = a;
  const y = document.createElement("span");
  y.textContent = b;
  d.append(x, y);
  if (n > 1) { const e = document.createElement("em"); e.textContent = "×" + n; d.append(e); }
  return d;
}
function paintLog() {
  const box = $("#loglines");
  const want = $("#logfilter").value.toLowerCase();
  $("#n-problems").textContent = problems;
  let rows;
  if (logMode === "values") {
    if (!fns) return box.replaceChildren();
    rows = JSON.parse(fns.values()).filter(([k]) => k.toLowerCase().includes(want)).map(([k, v]) => line("val", k, typeof v === "number" ? String(+v.toFixed(4)) : String(v ?? "nil")));
  } else {
    if (!logDirty) return;
    logDirty = false;
    rows = logs.filter((l) => (logMode === "all" || l.level !== "print") && (l.text + l.from).toLowerCase().includes(want)).slice(-400).map((l) => line(l.level, l.from, l.text, l.n));
    if (!rows.length) rows = [line("", "", logMode === "problems" ? "No problems so far." : "Nothing logged yet.")];
  }
  const stick = box.scrollTop + box.clientHeight >= box.scrollHeight - 30 && logMode !== "values";
  const top = box.scrollTop;
  box.replaceChildren(...rows);
  box.scrollTop = stick ? box.scrollHeight : top;
}
setInterval(paintLog, 400);

function busy(text, at) {
  $("#busy").hidden = !text;
  if (!text) return;
  $("#busytext").textContent = text;
  if (at === undefined) $("#busybar").removeAttribute("value");
  else $("#busybar").value = at;
}

const fromBundle = async (path) => {
  const r = await fetch("gamelib/" + clean(path), { cache: "no-cache" });
  return r.ok && !(r.headers.get("content-type") || "").includes("text/html") ? r.blob() : null;
};
const missed = new Set();
async function serve(raw) {
  let path;
  try { path = clean(decodeURIComponent(raw)); } catch { path = clean(raw); }
  path = path.replace(/^local\//i, "");
  const e = vfs.get(path);
  const typed = vfs.readSync(path);
  let body = null;
  if (e) body = await e.blob();
  else if (typed !== undefined) body = new Blob([typed]);
  else if (/^(ui|screenbench)\//.test(path)) body = await fromBundle(path);
  if (!body) {
    if (!missed.has(path)) { missed.add(path); addLog("warn", "missing file", path); if (/^vehicles\/.*\.(svg|html?)$/i.test(path)) addLog("error", "bench", "that missing file is the picture for this screen, so it will look blank. Load the full mod zip instead of a cut-down copy."); }
    return null;
  }
  if (e && e.modified) vfs.used.set(path.toLowerCase(), e);
  const kind = ext(path);
  if (["html", "htm", "js", "mjs", "css", "svg"].includes(kind)) {
    let text = await body.text();
    if (text.includes("local://")) text = text.replace(/local:\/\/local\/+/gi, "/");
    if (kind === "html" || kind === "htm") {
      const src = '<script>' + await shimText() + '<\/script>';
      const head = /<head[^>]*>/i.exec(text);
      text = head ? text.slice(0, head.index + head[0].length) + src + text.slice(head.index + head[0].length) : src + text;
    }
    body = new Blob([text]);
  }
  return new Response(body).arrayBuffer().then((buf) => ({ buf, type: mime(path) }));
}
let shimCache;
const shimText = () => shimCache || (shimCache = fetch("shim.js", { cache: "no-cache" }).then((r) => r.text()));

navigator.serviceWorker?.addEventListener("message", async (m) => {
  if (m.data?.type !== "vfs") return;
  const port = m.ports[0];
  if (m.data.sid !== sid) return port.postMessage({ mine: false });
  serving++;
  try {
    const r = await serve(m.data.path);
    if (r) port.postMessage({ mine: true, body: r.buf, mime: r.type }, [r.buf]);
    else port.postMessage({ mine: true, body: null });
  } catch (err) {
    addLog("error", "file", m.data.path + ": " + err.message);
    port.postMessage({ mine: true, body: null });
  } finally {
    serving--;
    served = performance.now();
  }
});
navigator.serviceWorker?.startMessages();

async function readyWorker() {
  if (!("serviceWorker" in navigator)) throw new Error(location.protocol === "file:" ? "open this through GitHub Pages or a local web server, not by double-clicking the file" : "this browser can't run service workers here. A private window can cause that.");
  await navigator.serviceWorker.register("sw.js", { updateViaCache: "none" });
  await navigator.serviceWorker.ready;
}

async function loadLayers(layers) {
  if (!layers.length) throw new Error("no BeamNG files found in there. It needs a vehicles, lua or ui folder.");
  busy("Reading scripts", 0);
  await readyWorker();
  const isCar = layers.some((l) => l.entries.some((e) => /^vehicles\/[^/]+\/.+\.(html|jbeam)$/i.test(e.path)));
  const all = layers.flatMap((l) => l.entries);
  vfs.add(all, !isCar && !!car);
  const texts = all.filter((e) => TEXT.has(ext(e.path)) && e.size < 6e6 && !/\.materials\.json$/i.test(e.path));
  let done = 0;
  const queue = texts.slice();
  await Promise.all(Array.from({ length: 24 }, async () => {
    for (let e; (e = queue.pop());) {
      const k = e.path.toLowerCase();
      if (vfs.map.get(k) === e) {
        try { vfs.text.set(k, await (await e.blob()).text()); } catch (err) { addLog("error", "file", e.path + ": " + err.message); }
      }
      if (++done % 25 === 0) busy("Reading scripts", done / texts.length);
    }
  }));
  addLog("print", "bench", "loaded " + all.length + " files from " + layers.map((l) => l.label).join(", "));
  chooseCar();
  await boot();
}

function chooseCar() {
  const score = {};
  for (const e of vfs.map.values()) {
    const m = /^vehicles\/([^/]+)\//i.exec(e.path);
    if (!m || m[1].toLowerCase() === "common") continue;
    score[m[1]] = (score[m[1]] || 0) + (/\.html?$/i.test(e.path) ? 50 : /\.jbeam$/i.test(e.path) ? 1 : 0);
  }
  const best = Object.keys(score).sort((a, b) => score[b] - score[a])[0];
  if (!best) throw new Error("there's no vehicle in those files");
  const parts = new Map();
  for (const [k, text] of vfs.text) {
    if (!k.endsWith(".jbeam") || !(k.startsWith("vehicles/" + best.toLowerCase() + "/") || k.startsWith("vehicles/common/"))) continue;
    try {
      const o = parseLoose(text);
      for (const name in o) if (o[name] && typeof o[name] === "object") parts.set(name, o[name]);
    } catch (err) { addLog("warn", "jbeam", k.split("/").pop() + ": " + err.message); }
  }
  const configs = [...vfs.map.values()].filter((e) => new RegExp("^vehicles/" + best.replace(/[^\w]/g, "\\$&") + "/[^/]+\\.pc$", "i").test(e.path)).map((e) => e.path).sort();
  const old = car && car.name === best ? car.config : null;
  car = { name: best, parts, configs, config: configs.includes(old) ? old : configs.find((c) => !/rhd|custom/i.test(c)) || configs[0] || null };
  const sel = $("#config");
  sel.replaceChildren(...configs.map((c) => new Option(c.split("/").pop().replace(/\.pc$/i, ""), c)));
  if (car.config) sel.value = car.config;
  $("#cfgwrap").hidden = configs.length < 1;
}

function activeParts() {
  const on = new Set();
  const slots = {};
  const pc = car.config && vfs.readSync(car.config);
  let main = car.name;
  if (pc) {
    try {
      const o = parseLoose(pc);
      main = o.mainPartName || main;
      Object.assign(slots, o.parts || {});
      const walk = (n) => {
        if (!n || typeof n !== "object") return;
        if (n.id && n.chosenPartName !== undefined) slots[n.id] = n.chosenPartName;
        for (const c of Object.values(n.children || {})) walk(c);
      };
      walk(o.partsTree);
    } catch (err) { addLog("warn", "config", err.message); }
  }
  const add = (name) => {
    const p = car.parts.get(name);
    if (!name || on.has(name)) return;
    on.add(name);
    if (!p) return;
    for (const row of [...(p.slots || []).slice(1), ...(p.slots2 || []).slice(1)]) {
      if (!Array.isArray(row)) continue;
      const [slot] = row;
      const dflt = p.slots2 ? row.find((x, i) => i > 2 && typeof x === "string") : row[1];
      add(slot in slots ? slots[slot] : dflt);
    }
  };
  add(main);
  Object.values(slots).forEach((v) => typeof v === "string" && add(v));
  return [...on];
}

function describe() {
  const parts = activeParts();
  const data = {};
  const controllers = [];
  const events = [];
  const luaFor = (file) => ["vehicles/" + car.name + "/lua/controller/" + file + ".lua", "lua/vehicle/controller/" + file + ".lua"].find((p) => vfs.has(p));
  const collect = (list) => {
    for (const name of list) {
      const p = car.parts.get(name);
      if (!p) continue;
      for (const k in p) {
        if (["slots", "slots2", "information", "nodes", "beams", "triangles", "flexbodies", "props", "quads", "triggers"].includes(k)) continue;
        if (k === "controller" && Array.isArray(p[k])) {
          for (const row of p[k].slice(1)) {
            if (!Array.isArray(row) || typeof row[0] !== "string") continue;
            const options = row[1] && typeof row[1] === "object" ? row[1] : {};
            const c = { file: row[0], name: options.name || row[0], options, path: luaFor(row[0]) };
            if ((c.path || BUILTIN.has(c.file)) && !controllers.some((x) => x.name === c.name)) controllers.push(c);
          }
        } else if (k === "events" && Array.isArray(p[k])) {
          for (const row of p[k].slice(1)) {
            const o = Array.isArray(row) && row.find((x) => x && typeof x === "object");
            if (o) events.push({ id: row[0], title: typeof row[1] === "string" && row[1] || row[0], down: o.onDown, up: o.onUp });
          }
        } else if (p[k] && typeof p[k] === "object" && !Array.isArray(p[k])) data[k] = merge(data[k] || {}, p[k]);
      }
    }
  };
  collect(parts);
  const isScreen = (c) => BUILTIN.has(c.file) || JSON.stringify(c.options).includes(".html") || JSON.stringify(data[c.name] || {}).includes(".html");
  if (!controllers.some(isScreen)) {
    addLog("warn", "bench", "this config has no screens, so every screen in the mod is switched on instead");
    collect([...car.parts.keys()].filter((n) => /\.html/.test(JSON.stringify(car.parts.get(n)))));
  }
  const base = ("vehicles/" + car.name + "/lua/").toLowerCase();
  const extensions = [...vfs.map.values()].map((e) => e.path).filter((p) => p.toLowerCase().startsWith(base) && p.endsWith(".lua") && !/^(controller|powertrain|energystorage|main)\b/i.test(p.slice(base.length))).sort();
  const actions = [];
  for (const [k, text] of vfs.text) {
    if (!k.startsWith("vehicles/" + car.name.toLowerCase() + "/") || !/(input_actions|\.interaction)\.json$/.test(k)) continue;
    try {
      const walk = (o) => {
        for (const id in o) {
          const a = o[id];
          if (!a || typeof a !== "object") continue;
          if (a.onDown || a.onUp) actions.push({ id, title: a.title || id, down: a.onDown, up: a.onUp, where: a.ctx === "elua" || a.ctx === "tlua" ? "ge" : "ve" });
          else walk(a);
        }
      };
      walk(parseLoose(text));
    } catch (err) { addLog("warn", "actions", k + ": " + err.message); }
  }
  return { parts, data, controllers, extensions, events, actions };
}
function merge(a, b) {
  for (const k in b) a[k] = a[k] && typeof a[k] === "object" && !Array.isArray(a[k]) && b[k] && typeof b[k] === "object" && !Array.isArray(b[k]) ? merge(a[k], b[k]) : b[k];
  return a;
}

const replies = new Map();
let replyId = 0;
let bootTurn = 0;
let serving = 0;
let served = 0;
async function settle() {
  busy("Loading screens");
  const from = performance.now();
  while (performance.now() - from < 30000) {
    await new Promise((r) => setTimeout(r, 100));
    if ([...screens.values()].every((s) => s.ready) && serving === 0 && performance.now() - served > 700) return;
  }
  addLog("warn", "bench", "a screen was still loading after 30 seconds, so the car started without waiting for it");
}
async function boot() {
  const turn = ++bootTurn;
  running = false;
  busy("Starting the car");
  await new Promise((r) => setTimeout(r, 30));
  fns = null;
  if (lua) try { lua.global.close(); } catch { }
  for (const s of screens.values()) s.el.remove();
  screens.clear();
  $("#tabs").replaceChildren();
  vfs.written.clear();
  zones = [];
  zoneMemory.clear();
  logs.length = 0;
  noisy.clear();
  missed.clear();
  problems = prints = 0;
  logDirty = true;
  const spec = describe();
  lua = await Lua.create({ customWasmUri: new URL("vendor/liblua5.1.wasm", location.href).href });
  Object.assign(lua.ctx, {
    js_read: (p) => vfs.readSync(p),
    js_readJson: (p) => {
      const t = vfs.readSync(p);
      if (t === undefined) return undefined;
      try { return JSON.stringify(parseLoose(t)); } catch (err) { addLog("warn", "json", p + ": " + err.message); return undefined; }
    },
    js_write: (p, t) => vfs.writeSync(p, t),
    js_remove: (p) => vfs.writeSync(p, null),
    js_list: (d, pat, depth) => JSON.stringify(vfs.list(d, pat, depth)),
    js_create: makeScreen,
    js_call: callScreen,
    js_log: (level, text) => addLog(level, "car Lua", text),
    js_state: (t) => onState(JSON.parse(t)),
    js_sound: (path, on) => playSound(path, on),
    js_reply: (id, t) => { const f = replies.get(id); replies.delete(id); if (f) f(JSON.parse(t)); }
  });
  lua.doStringSync(await (await fetch("runtime.lua", { cache: "no-cache" })).text());
  const grab = (n) => lua.doStringSync("return " + n);
  fns = { tick: grab("bench_tick"), input: grab("bench_input"), run: grab("bench_run"), ask: grab("bench_ask"), mode: grab("bench_mode"), zones: grab("bench_zones"), values: grab("bench_values") };
  grab("bench_start")(JSON.stringify({ vehicle: car.name, data: spec.data, parts: spec.parts, controllers: spec.controllers, extensions: spec.extensions, inputs }));
  if (!screens.size) addLog("error", "bench", "no HTML screens started. The mod may need game files that aren't loaded, or it doesn't use HTML screens.");
  buildPanel(spec);
  $("#empty").hidden = true;
  $("#panel").hidden = false;
  $("#btn-restart").hidden = false;
  $("#btn-add").textContent = "Load more files";
  $("#modname").textContent = car.name;
  const names = [...screens.keys()];
  touchName = names.find((n) => /idrive|info|mmi|center|centre|navi|media/i.test(screens.get(n).path + n) && !/cockpit|gauge(?!s_screen\/)|cluster|head|ambi/i.test(screens.get(n).path.split("/").pop())) || names[0];
  $("#touchscreen").replaceChildren(...names.map((n) => new Option(screens.get(n).label, n)));
  $("#touchscreen").value = touchName || "";
  const saved = store.get("cal." + car.name) || presets[car.name];
  calKnown = !!saved;
  if (saved) cal = { ...saved };
  paintCal();
  if (touchName) show(touchName);
  const modes = spec.data.driveModes;
  if (modes) fns.mode(modes.defaultMode || (modes.enabledModes || Object.keys(modes.modes || {}))[0]);
  fns.zones($("#showzones").checked);
  ticks = 0;
  await settle();
  if (turn !== bootTurn) return;
  busy(null);
  running = true;
}

function makeScreen(name, path, w, h) {
  const file = path.split("/").pop().replace(/\.html?$/i, "");
  const el = document.createElement("div");
  el.className = "screen";
  el.style.width = w + "px";
  el.style.height = h + "px";
  const s = { name, path, w, h, el, label: file.replace(/[_-]+/g, " "), frame: null, ready: false, queue: [], fed: 0 };
  screens.set(name, s);
  $("#frames").append(el);
  const tab = document.createElement("button");
  tab.role = "tab";
  tab.textContent = s.label;
  tab.title = name + ", " + w + " × " + h;
  tab.onclick = () => show(name);
  s.tab = tab;
  $("#tabs").append(tab);
}
function openFrame(s) {
  s.ready = false;
  s.frame?.remove();
  const f = document.createElement("iframe");
  f.name = s.name;
  f.title = s.label;
  f.src = "vfs/" + sid + "/" + s.path.split("/").map(encodeURIComponent).join("/");
  f.onload = () => {
    if (f.contentWindow.document.body && /^Not in the loaded files/.test(f.contentWindow.document.body.textContent)) addLog("error", s.label, "couldn't find " + s.path);
    s.ready = true;
    s.queue.forEach(([fn, data]) => deliver(s, fn, data));
  };
  s.frame = f;
  s.canvas = document.createElement("canvas");
  s.canvas.width = s.w;
  s.canvas.height = s.h;
  s.el.replaceChildren(f, s.canvas);
}
function show(name) {
  current = name;
  for (const [n, s] of screens) {
    s.el.classList.toggle("on", n === name);
    s.tab.setAttribute("aria-selected", n === name);
    if (!s.frame) openFrame(s);
  }
  fit();
}
function fit() {
  const s = screens.get(current);
  if (!s) return;
  const v = $("#view");
  const k = Math.min(v.clientWidth / s.w, v.clientHeight / s.h);
  s.el.style.transform = `translate(${(v.clientWidth - s.w * k) / 2}px,${(v.clientHeight - s.h * k) / 2}px) scale(${k})`;
}
new ResizeObserver(fit).observe($("#view"));

function callScreen(name, fn, json) {
  const s = screens.get(name) || screens.get("@" + name) || screens.get(name.replace(/^@/, ""));
  if (!s) return;
  const live = /updateData$/.test(fn);
  if (live) {
    if (!s.ready || ticks < 3) return;
    const now = performance.now();
    if (s.name !== current && now - s.fed < 90) return;
    s.fed = now;
    deliver(s, fn, json);
    return;
  }
  s.queue = s.queue.filter(([f]) => f !== fn);
  s.queue.push([fn, json]);
  if (s.ready) deliver(s, fn, json);
}
function deliver(s, fn, json) {
  const w = s.frame.contentWindow;
  try {
    const path = fn.split(".");
    const last = path.pop();
    const owner = path.reduce((o, k) => o?.[k], w);
    if (typeof owner?.[last] !== "function") return addLog("warn", s.label, "the car called " + fn + "(), which this page doesn't have");
    owner[last](json === "" ? undefined : w.JSON.parse(json));
  } catch (err) {
    addLog("error", s.label, fn + "() broke: " + err.message + (err.stack ? " @ " + (err.stack.split("\n")[1] || "").trim().replace(/https?:\/\/\S*\/vfs\/\w+\//, "") : ""));
  }
}

const sounds = new Map();
async function playSound(path, on) {
  path = clean(path);
  if (!on) { const a = sounds.get(path); if (a) { a.pause(); a.currentTime = 0; } return; }
  if (!sounds.has(path)) {
    const e = vfs.get(path);
    if (!e) { sounds.set(path, null); return addLog("warn", "missing sound", path); }
    sounds.set(path, null);
    const a = new Audio(URL.createObjectURL(new Blob([await e.blob()], { type: mime(path) })));
    a.volume = 0.5;
    sounds.set(path, a);
  }
  const a = sounds.get(path);
  if (a && a.paused) a.play().catch(() => { });
}

window.__bench = {
  pageLog: (name, level, text) => addLog(level, screens.get(name)?.label || "page", text),
  pageLua(name, where, code, cb) {
    if (!fns) return;
    addLog("print", (screens.get(name)?.label || "page") + " → Lua", code.slice(0, 300));
    if (cb) { replies.set(++replyId, cb); fns.ask(where, code, replyId); }
    else fns.run(where, code);
  },
  toLua: (o) => typeof o === "string" ? JSON.stringify(o) : o === null || o === undefined ? "nil" : typeof o !== "object" ? String(o) : Array.isArray(o) ? "{" + o.map(window.__bench.toLua).join(",") + "}" : "{" + Object.entries(o).map(([k, v]) => "[" + JSON.stringify(k) + "]=" + window.__bench.toLua(v)).join(",") + "}",
  pointer(name, type, x, y, dy) {
    const s = screens.get(name);
    if (!s) return;
    if (name !== touchName) { if (type === "down") addLog("print", "bench", "this screen isn't the touchscreen, so taps only reach the page itself"); return; }
    pointer.x = cal.cx - (x / s.w - 0.5) * cal.w;
    pointer.z = cal.cz - (y / s.h - 0.5) * cal.h;
    if (type === "down") { pointer.click = true; pointer.down = true; ping(s, x, y); }
    if (type === "up") { pointer.up = true; pointer.down = false; }
    if (type === "wheel") pointer.wheel = dy > 0 ? -1 : 1;
  },
  key: onKey
};

let pings = [];
function ping(s, x, y) { pings.push({ s, x, y, t: performance.now() }); }

function onState(st) {
  carState = st;
  if (Array.isArray(st.zones) && st.zones.length) {
    zones = st.zones;
    if (!calKnown) autoCal(zones);
  } else if (!$("#showzones").checked) zones = [];
  for (const k of ["ignition", "hazard", "left", "right", "lights", "parkingbrake"]) if (st[k] !== undefined) inputs[k] = st[k];
  paintInputs();
  $$("#modes button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.v === st.mode));
}
function autoCal(list) {
  let x0 = 9, x1 = -9, z0 = 9, z1 = -9;
  for (const z of list) { x0 = Math.min(x0, z.x - z.w / 2); x1 = Math.max(x1, z.x + z.w / 2); z0 = Math.min(z0, z.z - z.h / 2); z1 = Math.max(z1, z.z + z.h / 2); }
  cal = { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, w: x1 - x0, h: z1 - z0 };
  paintCal();
}

function drawOver() {
  for (const s of screens.values()) {
    if (!s.canvas) continue;
    const g = s.canvas.getContext("2d");
    if (s.name !== current) continue;
    g.clearRect(0, 0, s.w, s.h);
    if ($("#showzones").checked && s.name === touchName) {
      g.lineWidth = s.w / 700;
      g.font = "600 " + Math.round(s.w / 90) + "px system-ui";
      for (const z of zones) {
        const w = z.w / cal.w * s.w, h = z.h / cal.h * s.h;
        const x = (0.5 - (z.x - cal.cx) / cal.w) * s.w - w / 2;
        const y = (0.5 - (z.z - cal.cz) / cal.h) * s.h - h / 2;
        g.strokeStyle = "#e8a33d";
        g.fillStyle = "#e8a33d26";
        if (w * h < s.w * s.h * 0.4) g.fillRect(x, y, w, h);
        g.strokeRect(x, y, w, h);
        g.fillStyle = "#ffd694";
        if (z.label) g.fillText(z.label, x + 4, y + s.w / 90);
      }
    }
    const now = performance.now();
    pings = pings.filter((p) => now - p.t < 350);
    for (const p of pings) if (p.s === s) {
      const k = (now - p.t) / 350;
      g.beginPath();
      g.arc(p.x, p.y, s.w / 90 * (1 + k * 2), 0, 7);
      g.strokeStyle = `rgba(255,255,255,${0.8 * (1 - k)})`;
      g.lineWidth = s.w / 500;
      g.stroke();
    }
  }
}

let auto = null;
function driveStep(t) {
  const phase = (t / 1000) % 40;
  const v = phase < 22 ? 210 * (1 - Math.exp(-phase / 9)) : Math.max(0, 210 * (1 - Math.exp(-22 / 9)) - (phase - 22) * 14);
  const gearAt = [0, 45, 78, 112, 150, 190, 235];
  const g = gearAt.filter((x) => v >= x).length;
  const lo = gearAt[g - 1], hi = gearAt[g] || 260;
  Object.assign(inputs, { ignition: 2, gear: "D", speed: Math.round(v), rpm: v < 1 ? 750 : Math.round((g === 1 ? 1200 : 3000) + (v - lo) / (hi - lo) * 3400), throttle: phase < 22 ? 0.75 : 0, brake: phase < 22 || v < 1 ? 0 : 0.4, steering: Math.sin(t / 3500) * 0.25 });
  paintInputs();
}

let lastTime = 0;
let ticks = 0;
let sent = "";
function loop(t) {
  requestAnimationFrame(loop);
  if (!running || !fns) return;
  if (t - lastTime < 15) return;
  const dt = Math.min((t - lastTime) / 1000, 0.1);
  lastTime = t;
  if (auto !== null) driveStep(t - auto);
  const now = JSON.stringify(inputs);
  try {
    if (now !== sent) { fns.input(now); sent = now; }
    const click = pointer.click, up = pointer.up, wheel = pointer.wheel;
    pointer.click = pointer.up = false;
    pointer.wheel = 0;
    ticks++;
    fns.tick(dt, pointer.x, pointer.z, click, pointer.down, up, wheel);
  } catch (err) {
    running = false;
    addLog("error", "bench", "the car stopped: " + err.message + ". Press Restart car.");
  }
  drawOver();
}
requestAnimationFrame(loop);

const units = { "km/h": (v) => inputs.metric ? v + " km/h" : Math.round(v / 1.609) + " mph", rpm: (v) => v + " rpm", "%": (v) => Math.round(v * 100) + "%", "±%": (v) => Math.round(v * 100) + "%", "°C": (v) => v + " °C", bar: (v) => Number(v).toFixed(1) + " bar" };
function paintInputs() {
  for (const r of $$("[data-in]")) {
    if (document.activeElement !== r || auto !== null) r.value = inputs[r.dataset.in];
    r.parentElement.querySelector("output").textContent = units[r.dataset.unit](inputs[r.dataset.in]);
  }
  for (const id of ["ignition", "gear", "lights"]) $$("#" + id + " button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.v === String(inputs[id])));
  $$("[data-sw]").forEach((b) => b.setAttribute("aria-pressed", !!inputs[b.dataset.sw]));
}
for (const r of $$("[data-in]")) r.addEventListener("input", () => { stopDrive(); inputs[r.dataset.in] = Number(r.value); paintInputs(); });
for (const id of ["ignition", "gear", "lights"]) $("#" + id).addEventListener("click", (e) => {
  const v = e.target.dataset.v;
  if (v === undefined) return;
  stopDrive();
  inputs[id] = id === "gear" ? v : Number(v);
  paintInputs();
});
$("#switches").addEventListener("click", (e) => {
  const k = e.target.dataset.sw;
  if (!k) return;
  inputs[k] = !inputs[k];
  if (k === "left" && inputs.left) inputs.right = false;
  if (k === "right" && inputs.right) inputs.left = false;
  paintInputs();
});
function stopDrive() { auto = null; $("#drive").setAttribute("aria-pressed", "false"); }
$("#drive").onclick = () => {
  if (auto !== null) { stopDrive(); Object.assign(inputs, { speed: 0, rpm: 750, throttle: 0, brake: 0, steering: 0 }); paintInputs(); return; }
  auto = performance.now();
  $("#drive").setAttribute("aria-pressed", "true");
};
$("#imperial").onchange = (e) => { inputs.metric = !e.target.checked; paintInputs(); };

function holdButton(b, a) {
  let held = false;
  const down = (e) => {
    if (held || e.button > 0) return;
    held = true;
    b.classList.add("held");
    if (a.down) fns?.run(a.where || "ve", a.down);
  };
  const up = () => {
    if (!held) return;
    held = false;
    b.classList.remove("held");
    if (a.up) setTimeout(() => fns?.run(a.where || "ve", a.up), 70);
  };
  b.addEventListener("pointerdown", (e) => { b.setPointerCapture?.(e.pointerId); down(e); });
  b.addEventListener("pointerup", up);
  b.addEventListener("pointercancel", up);
  b.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) down(e); });
  b.addEventListener("keyup", up);
  b.addEventListener("blur", up);
  b.press = down;
  b.release = up;
  b.title = a.title + (a.down ? "\n" + a.down : "");
  return b;
}
let keyPad = {};
function buildPanel(spec) {
  keyPad = {};
  const acts = spec.actions.filter((a) => !/debug/i.test(a.id + a.title));
  const used = new Set();
  const pads = $("#pads");
  const legend = document.createElement("legend");
  legend.textContent = "Controller knob";
  pads.replaceChildren(legend);
  pads.hidden = true;
  for (const a of acts) {
    const m = /^(.*?)_?up$/i.exec(a.id);
    if (!m) continue;
    const find = (w) => acts.find((x) => new RegExp("^" + m[1].replace(/[^\w]/g, "\\$&") + "_?(" + w + ")$", "i").test(x.id));
    const set = { up: a, down: find("down"), left: find("left"), right: find("right"), ok: find("ok|enter|select|press|confirm") };
    if (!set.down || !set.left || !set.right) continue;
    const pad = document.createElement("div");
    pad.className = "pad";
    for (const [k, glyph, place] of [["up", "↑", "1/2"], ["left", "←", "2/1"], ["ok", "OK", "2/2"], ["right", "→", "2/3"], ["down", "↓", "3/2"]]) {
      if (!set[k]) continue;
      used.add(set[k].id);
      const b = document.createElement("button");
      b.textContent = glyph;
      b.className = k;
      b.style.gridArea = place;
      b.setAttribute("aria-label", "Knob " + k);
      pad.append(holdButton(b, set[k]));
      keyPad[k] ||= b;
    }
    const tip = document.createElement("p");
    tip.className = "quiet";
    tip.textContent = "Arrow keys and Enter work too.";
    pads.append(pad, tip);
    pads.hidden = false;
    break;
  }
  const seen = new Set();
  const list = [...spec.events, ...acts.filter((a) => !used.has(a.id))].filter((a) => {
    const code = (a.down || "") + (a.up || "");
    if (!code || seen.has(code) || /toggleGroup|Coupler|ToggleIgnition|toggle_warn|door|hood|trunk|tailgate|fender|fuel_?cap|seat|glovebox|sunvisor|mirror/i.test(code + a.id)) return false;
    if (acts.some((x) => used.has(x.id) && x.down === a.down)) return false;
    seen.add(code);
    return true;
  });
  const box = $("#carbuttons");
  box.hidden = !list.length;
  $(".chips", box).replaceChildren(...list.map((a) => {
    const b = document.createElement("button");
    b.textContent = a.title.replace(/^ui\..*\.([^.]+)\.title$/, "$1").replace(/^.*\|\s*/, (m) => /steering|wheel/i.test(m) ? "Wheel: " : "").replace(/^idrive_/i, "").replace(/_/g, " ");
    return holdButton(b, a);
  }));
  const dm = spec.data.driveModes;
  const modes = dm ? (dm.enabledModes || Object.keys(dm.modes || {})).filter((m) => dm.modes?.[m]) : [];
  $("#modes").hidden = !modes.length;
  $("#modes").replaceChildren(...modes.map((m) => {
    const b = document.createElement("button");
    b.textContent = dm.modes[m].name || m;
    b.dataset.v = m;
    b.onclick = () => fns.mode(m);
    return b;
  }));
  paintInputs();
}
const keyNames = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", Enter: "ok" };
function onKey(e, down) {
  const b = keyPad[keyNames[e.key]];
  if (!b || /INPUT|SELECT|TEXTAREA/.test(e.target?.tagName) || (e.key === "Enter" && e.target?.tagName === "BUTTON")) return;
  e.preventDefault();
  if (down && !e.repeat) b.press({ button: 0 });
  if (!down) b.release();
}
addEventListener("keydown", (e) => onKey(e, true));
addEventListener("keyup", (e) => onKey(e, false));

function paintCal() {
  for (const r of $$("[data-cal]")) {
    r.value = cal[r.dataset.cal];
    r.parentElement.querySelector("output").textContent = Number(cal[r.dataset.cal]).toFixed(4);
  }
}
for (const r of $$("[data-cal]")) r.addEventListener("input", () => {
  cal[r.dataset.cal] = Number(r.value);
  calKnown = true;
  store.set("cal." + car.name, cal);
  paintCal();
});
$("#calreset").onclick = () => {
  if (!car) return;
  store.set("cal." + car.name, null);
  if (presets[car.name]) cal = { ...presets[car.name] };
  else { calKnown = false; if (zones.length) autoCal(zones); }
  paintCal();
};
$("#showzones").onchange = (e) => fns?.zones(e.target.checked);
$("#touchscreen").onchange = (e) => { touchName = e.target.value; };
$("#config").onchange = (e) => { car.config = e.target.value; boot().catch(fail); };
$("#btn-restart").onclick = () => boot().catch(fail);

$("#logbar").addEventListener("click", (e) => {
  const m = e.target.closest("[data-log]")?.dataset.log;
  if (m) { logMode = m; $$("[data-log]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.log === m)); logDirty = true; paintLog(); }
});
$("#logfilter").oninput = () => { logDirty = true; paintLog(); };
$("#logclear").onclick = () => { logs.length = 0; noisy.clear(); problems = prints = 0; logDirty = true; paintLog(); };

function fail(err) {
  console.error(err);
  busy(null);
  addLog("error", "bench", String(err.message || err));
  logDirty = true;
  paintLog();
}
async function takeFiles(files) {
  try {
    const layers = [];
    for (const f of files) {
      if (ext(f.name) !== "zip") throw new Error(f.name + " isn't a zip. Unpack it first, then load the folder.");
      layers.push(...await zipLayers(f, f.name, busy));
    }
    await loadLayers(layers);
  } catch (err) { fail(err); }
}
async function walkHandle(dir, at, out) {
  for await (const h of dir.values()) {
    const path = at ? at + "/" + h.name : h.name;
    if (h.kind === "directory") { if (!/^(\.git|node_modules)$/.test(h.name)) await walkHandle(h, path, out); }
    else out.push({ h, path });
  }
}
async function takeFolder(dir) {
  try {
    busy("Reading " + dir.name);
    const found = [];
    await walkHandle(dir, dir.name, found);
    const entries = [];
    for (const { h, path } of found) {
      const p = gamePath(path);
      if (!p) continue;
      const f = await h.getFile();
      const e = { path: p, size: f.size, handle: h, modified: f.lastModified, blob: () => h.getFile() };
      entries.push(e);
    }
    const layers = entries.length ? [{ label: dir.name, entries }] : [];
    for (const { h } of found) if (!entries.length && ext(h.name) === "zip") layers.push(...await zipLayers(await h.getFile(), h.name, busy));
    await loadLayers(layers);
    folder = entries;
  } catch (err) { fail(err); }
}
async function takeList(list) {
  try {
    const entries = [...list].map((f) => ({ path: gamePath(f.webkitRelativePath || f.name), size: f.size, blob: async () => f })).filter((e) => e.path);
    await loadLayers(entries.length ? [{ label: "folder", entries }] : []);
  } catch (err) { fail(err); }
}
setInterval(async () => {
  if (!folder || !running || document.hidden) return;
  const pages = [...vfs.used.values()];
  const scripts = folder.filter((e) => /\.(lua|jbeam)$/i.test(e.path) && !/^vehicles\/common\//i.test(e.path));
  let again = null;
  for (const e of new Set([...pages, ...scripts])) {
    try {
      const f = await e.handle.getFile();
      if (f.lastModified === e.modified) continue;
      e.modified = f.lastModified;
      if (TEXT.has(ext(e.path))) { vfs.text.set(e.path.toLowerCase(), await f.text()); again = "car"; }
      else again ||= "page";
      addLog("print", "bench", e.path + " changed");
    } catch { }
  }
  if (again === "car") { chooseCar(); boot().catch(fail); }
  else if (again) boot().catch(fail);
}, 1200);

const pickZip = () => $("#file-zip").click();
const pickDir = async () => {
  if (!window.showDirectoryPicker) return $("#file-dir").click();
  let d;
  try { d = await showDirectoryPicker({ id: "mod" }); } catch { return; }
  takeFolder(d);
};
$("#pick-zip").onclick = pickZip;
$("#btn-add").onclick = pickZip;
$("#pick-dir").onclick = pickDir;
$("#file-zip").onchange = (e) => { const f = [...e.target.files]; e.target.value = ""; if (f.length) takeFiles(f); };
$("#file-dir").onchange = (e) => takeList(e.target.files);
addEventListener("dragover", (e) => { e.preventDefault(); document.body.classList.add("over"); });
addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("over"); });
addEventListener("drop", async (e) => {
  e.preventDefault();
  document.body.classList.remove("over");
  const items = [...e.dataTransfer.items].filter((i) => i.kind === "file");
  const files = [...e.dataTransfer.files];
  const handles = await Promise.all(items.map((i) => i.getAsFileSystemHandle ? i.getAsFileSystemHandle() : null));
  const dir = handles.find((h) => h && h.kind === "directory");
  if (dir) takeFolder(dir);
  else if (files.length) takeFiles(files);
});
paintInputs();
paintLog();
fetch("presets.json").then((r) => r.json()).then((p) => { presets = p; }).catch(() => { });
readyWorker().catch(fail);
