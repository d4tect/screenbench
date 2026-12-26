const ROOTS = new Set(["vehicles", "lua", "ui", "art", "settings", "levels", "scripts", "assets", "gameplay", "core"]);
const MIME = { html: "text/html;charset=utf-8", htm: "text/html;charset=utf-8", js: "text/javascript;charset=utf-8", mjs: "text/javascript;charset=utf-8", css: "text/css;charset=utf-8", json: "application/json", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", ogg: "audio/ogg", wav: "audio/wav", mp3: "audio/mpeg", webm: "video/webm", mp4: "video/mp4", wasm: "application/wasm" };
export const ext = (p) => (p.match(/\.([^.\/]+)$/) || [, ""])[1].toLowerCase();
export const mime = (p) => MIME[ext(p)] || "application/octet-stream";
export const clean = (p) => p.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/\/+/g, "/").replace(/(^|\/)\.\//g, "$1");

export function gamePath(p) {
  const parts = clean(p).split("/");
  const at = parts.findIndex((s) => ROOTS.has(s.toLowerCase()));
  return at < 0 ? null : parts.slice(at).join("/");
}

const names = { utf8: new TextDecoder("utf-8"), old: new TextDecoder("windows-1252") };

export async function readZip(blob) {
  const tail = new DataView(await blob.slice(Math.max(0, blob.size - 66000)).arrayBuffer());
  let end = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error("that isn't a zip file, or it didn't finish downloading");
  const count = tail.getUint16(end + 10, true);
  const size = tail.getUint32(end + 12, true);
  const start = tail.getUint32(end + 16, true);
  if (start === 0xffffffff) throw new Error("this zip uses a very large format the bench can't read, so unpack it and load the folder");
  const buf = await blob.slice(start, start + size).arrayBuffer();
  const dir = new DataView(buf);
  const out = [];
  let p = 0;
  for (let i = 0; i < count && p + 46 <= buf.byteLength; i++) {
    const flags = dir.getUint16(p + 8, true);
    const method = dir.getUint16(p + 10, true);
    const packed = dir.getUint32(p + 20, true);
    const full = dir.getUint32(p + 24, true);
    const nl = dir.getUint16(p + 28, true), xl = dir.getUint16(p + 30, true), cl = dir.getUint16(p + 32, true);
    const offset = dir.getUint32(p + 42, true);
    const raw = new Uint8Array(buf, p + 46, nl);
    const name = (flags & 2048 ? names.utf8 : names.old).decode(raw);
    p += 46 + nl + xl + cl;
    if (name.endsWith("/") || name.endsWith("\\")) continue;
    out.push({ name, size: full, locked: !!(flags & 1), blob: once(async () => {
      if (flags & 1) throw new Error(name + " is password protected");
      const head = new DataView(await blob.slice(offset, offset + 30).arrayBuffer());
      const at = offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
      const body = blob.slice(at, at + packed);
      if (method === 0) return body;
      if (method !== 8) throw new Error(name + " is packed in a way browsers can't open");
      return new Response(body.stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob();
    }) });
  }
  return out;
}

function once(fn) {
  let job;
  return () => job || (job = fn());
}

export async function zipLayers(blob, label, progress) {
  progress("Opening " + label);
  const entries = await readZip(blob);
  const own = [];
  const layers = [];
  for (const e of entries) {
    const at = gamePath(e.name);
    if (ext(e.name) === "zip" && (!at || /^(mods?)\//i.test(clean(e.name)))) layers.push(...await zipLayers(await e.blob(), e.name.split("/").pop(), progress));
    else if (at) own.push({ path: at, size: e.size, blob: e.blob });
  }
  if (own.length) layers.unshift({ label, entries: own });
  return layers;
}

export class Vfs {
  constructor() { this.map = new Map(); this.text = new Map(); this.written = new Map(); this.used = new Map(); }
  add(entries, under) {
    for (const e of entries) {
      const k = e.path.toLowerCase();
      if (under && this.map.has(k)) continue;
      this.map.set(k, e);
      this.text.delete(k);
    }
  }
  get(path) { return this.map.get(clean(path).toLowerCase()); }
  has(path) { return this.map.has(clean(path).toLowerCase()); }
  readSync(path) {
    const k = clean(path).toLowerCase();
    if (this.written.has(k)) return this.written.get(k).text ?? undefined;
    return this.text.get(k);
  }
  writeSync(path, text) { this.written.set(clean(path).toLowerCase(), { path: clean(path), text }); }
  list(dir, pattern, depth) {
    const root = clean(dir).replace(/\/$/, "").toLowerCase() + "/";
    const want = pattern.split("\t").map((p) => new RegExp("^" + p.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$", "i"));
    const found = new Map();
    const test = (k, path) => {
      if (!k.startsWith(root)) return;
      const rest = k.slice(root.length);
      if (depth >= 0 && rest.split("/").length - 1 > depth) return;
      if (want.some((r) => r.test(rest.split("/").pop()))) found.set(k, "/" + path);
    };
    for (const [k, e] of this.map) test(k, e.path);
    for (const [k, e] of this.written) { if (e.text === null) found.delete(k); else test(k, e.path); }
    return [...found.values()].sort();
  }
}

export function parseLoose(s) {
  let i = 0;
  const n = s.length;
  if (s.charCodeAt(0) === 0xfeff) i = 1;
  const fail = (m) => { throw new Error(m + " on line " + (s.slice(0, i).split("\n").length)); };
  const gap = () => {
    for (;;) {
      const c = s[i];
      if (c === "/" && s[i + 1] === "/") { const e = s.indexOf("\n", i); i = e < 0 ? n : e + 1; }
      else if (c === "/" && s[i + 1] === "*") { const e = s.indexOf("*/", i); i = e < 0 ? n : e + 2; }
      else if (c === " " || c === "\n" || c === "\t" || c === "\r" || c === "," || c === "\ufeff") i++;
      else return;
    }
  };
  const str = () => {
    let out = "";
    i++;
    for (;;) {
      if (i >= n) fail("unfinished text");
      const c = s[i++];
      if (c === '"') return out;
      if (c === "\\") {
        const d = s[i++];
        if (d === "u") { out += String.fromCharCode(parseInt(s.slice(i, i + 4), 16)); i += 4; }
        else out += ({ n: "\n", t: "\t", r: "\r", b: "\b", f: "\f" })[d] ?? d;
      } else out += c;
    }
  };
  const val = () => {
    gap();
    const c = s[i];
    if (c === "{") {
      i++;
      const o = {};
      for (;;) {
        gap();
        if (s[i] === "}") { i++; return o; }
        if (i >= n) fail("missing }");
        let k;
        if (s[i] === '"') k = str();
        else { const m = /^[\w$.\-]+/.exec(s.slice(i, i + 200)); if (!m) fail("unexpected " + s[i]); k = m[0]; i += k.length; }
        gap();
        if (s[i] === ":" || s[i] === "=") i++;
        o[k] = val();
      }
    }
    if (c === "[") {
      i++;
      const a = [];
      for (;;) {
        gap();
        if (s[i] === "]") { i++; return a; }
        if (i >= n) fail("missing ]");
        a.push(val());
      }
    }
    if (c === '"') return str();
    const m = /^[^\s,\]\}\[\{":\/]+/.exec(s.slice(i, i + 80));
    if (!m) fail("unexpected " + (c || "end of file"));
    i += m[0].length;
    const w = m[0];
    if (w === "true") return true;
    if (w === "false") return false;
    if (w === "null") return null;
    const x = Number(w);
    return Number.isNaN(x) ? w : x;
  };
  return val();
}
