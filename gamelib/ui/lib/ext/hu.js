(function () {
  const NS = "http://www.w3.org/2000/svg";
  const XLINK = "http://www.w3.org/1999/xlink";
  const keepCase = new Set(["viewBox", "preserveAspectRatio", "gradientTransform", "gradientUnits", "patternTransform", "patternUnits", "textLength", "startOffset", "pathLength", "stdDeviation", "clipPathUnits", "maskUnits", "refX", "refY", "markerWidth", "markerHeight"]);
  const missing = new Set();
  const attrName = (k) => keepCase.has(k) ? k : k.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase());
  class Hu {
    constructor(sel, ctx) {
      const root = ctx instanceof Hu ? ctx.n : ctx;
      if (sel instanceof Hu) this.n = sel.n;
      else if (sel instanceof Node) this.n = sel;
      else if (typeof sel === "string" && sel[0] === "<") {
        this.n = document.createElementNS(NS, sel.replace(/[<>\/\s]/g, ""));
        if (root) root.appendChild(this.n);
      } else if (typeof sel === "string") {
        let n = null;
        if (/^#[\w-]+$/.test(sel)) n = document.getElementById(sel.slice(1));
        if (!n) try { n = (root || document).querySelector(sel); } catch (e) { n = null; }
        this.n = n;
        if (!n && !missing.has(sel)) {
          missing.add(sel);
          if (window.__benchMissing) window.__benchMissing(sel);
        }
      }
    }
    attr(o, v) {
      if (typeof o === "string") {
        if (v === undefined) return this.n ? this.n.getAttribute(o) : null;
        o = { [o]: v };
      }
      if (this.n) for (const k in o) {
        if (k === "xlink:href") {
          this.n.setAttributeNS(XLINK, k, o[k]);
          this.n.setAttribute("href", o[k]);
        } else if (o[k] === null) this.n.removeAttribute(attrName(k));
        else this.n.setAttribute(attrName(k), o[k]);
      }
      return this;
    }
    css(o, v) {
      if (typeof o === "string") o = { [o]: v };
      if (this.n) for (const k in o) {
        if (k.includes("-")) this.n.style.setProperty(k, o[k]);
        else this.n.style[k] = o[k];
      }
      return this;
    }
    text(t) {
      if (t === undefined) return this.n ? this.n.textContent : "";
      const s = String(t);
      if (!this.n || this.n.textContent === s) return this;
      let leaf = this.n;
      if (/^(text|tspan)$/i.test(leaf.tagName)) {
        for (let t; (t = leaf.querySelector(":scope > tspan"));) {
          for (const c of [...leaf.childNodes]) if (c !== t) c.remove();
          leaf = t;
        }
      }
      leaf.textContent = s;
      return this;
    }
    append(x) { if (this.n && x) this.n.appendChild(x.n || x); return this; }
    prepend(x) { if (this.n && x) this.n.insertBefore(x.n || x, this.n.firstChild); return this; }
    remove() { if (this.n && this.n.parentNode) this.n.parentNode.removeChild(this.n); return this; }
    empty() { if (this.n) this.n.textContent = ""; return this; }
    on(e, f) { if (this.n) this.n.addEventListener(e, f); return this; }
    rotate() { if (this.n) this.n.setAttribute("transform", "rotate(" + [...arguments].join(" ") + ")"); return this; }
  }
  window.hu = (sel, ctx) => new Hu(sel, ctx);
})();
