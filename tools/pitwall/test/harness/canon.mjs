// Canonical serialisation for the harness: two outputs are equal only if this text is equal.
// Stricter than JSON.stringify where JSON would hide a regression:
//   NaN, Infinity, -Infinity, -0 and undefined each have their own token (JSON turns NaN into null and
//   drops undefined keys, so "unknown" and "broken" would compare equal);
//   object keys are sorted, so only key ORDER is ignored (it carries no meaning in the snapshot);
//   array order is kept (the tower's order, race control's order, etc. are meaningful).
// Anything that is not plain data (functions, Maps, class instances) is reported as a type token,
// so it cannot silently compare equal.
export function canon(v) {
  switch (typeof v) {
    case "number":
      if (Number.isNaN(v)) return "NaN";
      if (v === Infinity) return "Inf";
      if (v === -Infinity) return "-Inf";
      if (v === 0 && 1 / v < 0) return "-0";
      return String(v);
    case "string": return JSON.stringify(v);
    case "boolean": return v ? "true" : "false";
    case "undefined": return "undef";
    case "object": {
      if (v === null) return "null";
      if (Array.isArray(v)) {
        let s = "[";
        for (let i = 0; i < v.length; i++) s += (i ? "," : "") + (i in v ? canon(v[i]) : "hole");
        return s + "]";
      }
      const proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) return `<${v.constructor ? v.constructor.name : "object"}>`;
      const keys = Object.keys(v).sort();
      let s = "{";
      for (let i = 0; i < keys.length; i++) s += (i ? "," : "") + JSON.stringify(keys[i]) + ":" + canon(v[keys[i]]);
      return s + "}";
    }
    default: return `<${typeof v}>`;
  }
}

/** First differing paths between two values (for the report), at most `max`. */
export function diffPaths(a, b, max = 8, p = "$", out = []) {
  if (out.length >= max) return out;
  if (canon(a) === canon(b)) return out;
  const oa = a && typeof a === "object", ob = b && typeof b === "object";
  if (!oa || !ob || Array.isArray(a) !== Array.isArray(b)) { out.push({ path: p, baseline: short(a), candidate: short(b) }); return out; }
  if (Array.isArray(a) && a.length !== b.length) out.push({ path: `${p}.length`, baseline: a.length, candidate: b.length });
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  for (const k of keys) { diffPaths(a[k], b[k], max, Array.isArray(a) ? `${p}[${k}]` : `${p}.${k}`, out); if (out.length >= max) break; }
  return out;
}
const short = (v) => { const s = canon(v); return s.length > 160 ? s.slice(0, 157) + "..." : s; };
