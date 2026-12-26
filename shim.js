(function () {
  const host = window.parent.__bench;
  const me = window.name;
  if (!host) return;
  const send = (where) => (cmd, cb) => host.pageLua(me, where, String(cmd), cb);
  const gone = [];
  let tell = 0;
  window.__benchMissing = (sel) => {
    gone.push(sel);
    clearTimeout(tell);
    tell = setTimeout(() => {
      const list = gone.splice(0);
      host.pageLog(me, "warn", "the page looks for " + list.length + (list.length === 1 ? " part that isn't" : " parts that aren't") + " in its SVG: " + list.slice(0, 12).join(" ") + (list.length > 12 ? " and more" : ""));
    }, 500);
  };
  window.beamng = {
    ingame: true,
    sendEngineLua: send("ge"),
    sendActiveObjectLua: send("ve"),
    queueAllObjectLua: send("ve"),
    sendGameEngine: () => {},
    clientId: 0
  };
  window.bngApi = {
    engineLua: send("ge"),
    activeObjectLua: send("ve"),
    queueAllObjectLua: send("ve"),
    engineScript: () => {},
    serializeToLua: (o) => host.toLua(o)
  };
  window.addEventListener("error", (e) => {
    if (e.target && e.target !== window && (e.target.src || e.target.href)) return;
    host.pageLog(me, "error", (e.message || "script error") + (e.filename ? " (" + e.filename.split("/").pop() + ":" + e.lineno + ")" : ""));
  }, true);
  window.addEventListener("unhandledrejection", (e) => host.pageLog(me, "error", "promise failed: " + (e.reason && e.reason.message || e.reason)));
  const on = (type, fn) => window.addEventListener(type, fn, { capture: true, passive: type !== "wheel" });
  on("pointermove", (e) => host.pointer(me, "move", e.clientX, e.clientY));
  on("pointerdown", (e) => { if (e.button === 0) host.pointer(me, "down", e.clientX, e.clientY); });
  on("pointerup", (e) => host.pointer(me, "up", e.clientX, e.clientY));
  on("wheel", (e) => { e.preventDefault(); host.pointer(me, "wheel", e.clientX, e.clientY, e.deltaY); });
  on("keydown", (e) => host.key(e, true));
  on("keyup", (e) => host.key(e, false));
  window.addEventListener("dragstart", (e) => e.preventDefault(), true);
  const css = document.createElement("style");
  css.textContent = "html,body{overflow:hidden!important;user-select:none;-webkit-user-select:none}";
  document.documentElement.appendChild(css);
})();
