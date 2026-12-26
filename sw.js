const base = new URL("./", self.location.href);
const vfsRoot = base.pathname + "vfs/";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

function splitVfs(pathname) {
  const rest = pathname.slice(vfsRoot.length);
  const cut = rest.indexOf("/");
  return cut < 0 ? null : { sid: rest.slice(0, cut), path: rest.slice(cut + 1) };
}

async function askHost(sid, path) {
  const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const hosts = all.filter((c) => !new URL(c.url).pathname.startsWith(vfsRoot));
  if (!hosts.length) return null;
  return new Promise((resolve) => {
    let waiting = hosts.length;
    const timer = setTimeout(() => resolve(null), 30000);
    for (const h of hosts) {
      const ch = new MessageChannel();
      ch.port1.onmessage = (m) => {
        if (m.data && m.data.mine) {
          clearTimeout(timer);
          resolve(m.data);
        } else if (--waiting === 0) {
          clearTimeout(timer);
          resolve(null);
        }
      };
      h.postMessage({ type: "vfs", sid, path }, [ch.port2]);
    }
  });
}

async function answer(sid, path) {
  const r = await askHost(sid, path);
  if (!r || !r.body) return new Response("Not in the loaded files: " + path, { status: 404, headers: { "Content-Type": "text/plain" } });
  return new Response(r.body, { status: 200, headers: { "Content-Type": r.mime, "Cache-Control": "no-store" } });
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== base.origin) return;
  if (url.pathname.startsWith(vfsRoot)) {
    const hit = splitVfs(url.pathname);
    if (hit) e.respondWith(answer(hit.sid, hit.path));
    return;
  }
  const from = e.request.referrer ? new URL(e.request.referrer) : null;
  if (from && from.origin === base.origin && from.pathname.startsWith(vfsRoot)) {
    e.respondWith(answer(splitVfs(from.pathname).sid, url.pathname.slice(1)));
    return;
  }
  if (e.request.mode === "navigate" || !e.clientId) return;
  e.respondWith((async () => {
    const c = await self.clients.get(e.clientId);
    const p = c ? new URL(c.url).pathname : "";
    if (!p.startsWith(vfsRoot)) return fetch(e.request);
    return answer(splitVfs(p).sid, url.pathname.slice(1));
  })());
});
