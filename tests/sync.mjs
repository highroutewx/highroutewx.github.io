// Run: node tests/sync.mjs   Pretend devices against the real Worker code and a real SQLite database
import assert from "node:assert/strict"; import { readFile } from "node:fs/promises"; import { DatabaseSync } from "node:sqlite";
const file = name => readFile(new URL("../" + name, import.meta.url), "utf8"); (0, eval)(await file("sync.js"));
const worker = (await import("data:text/javascript," + encodeURIComponent(await file("worker/sync.js")))).default, sql = new DatabaseSync(":memory:");
export const database = sql => { const DB = { prepare: text => { let s, a = []; const get = () => s ??= sql.prepare(text); return { bind(...v) { a = v; return this }, async first() { return get().get(...a) ?? null }, async all() { return { results: get().all(...a) } }, async run() { return { meta: { changes: Number(get().run(...a).changes) } } } } }, async batch(list) { for (const q of list) await q.run() } }; return DB };
const DB = database(sql); let down = false, clock = 0, before = null;
const route = (id, name, n = 2) => ({ id, name, points: Array.from({ length: n }, (_, i) => ({ id: "p" + i, lat: 40 + i / 1000, lon: -106 })), edited: ++clock });
function device(...routes) {
  const m = new Map(), d = { routes, seen: [], storage: { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }, names: () => d.routes.map(r => r.name).sort().join(), edit(id, name) { d.routes = d.routes.map(r => r.id === id ? { ...r, name, edited: ++clock } : r) }, drop(id) { d.routes = d.routes.filter(r => r.id !== id) } };
  d.sync = createRouteSync({ url: "http://w/", storage: d.storage, read: () => d.routes, later: r => r.wait, apply({ put, drop }) { const by = new Map(d.routes.map(r => [r.id, r])); for (const r of put) by.set(r.id, r); for (const id of drop) by.delete(id); d.routes = [...by.values()] }, report: (s, x) => d.seen.push([s, x]),
    send: async (u, o) => { if (down) throw TypeError("offline"); if (before) { const f = before; before = null; await f(o) } return worker.fetch(new Request(u, { ...o, cache: undefined }), { DB }) } });
  return d;
}
const all = async (...d) => { for (let i = 0; i < 2; i++) for (const x of d) { await x.sync.sync(); assert.ok(["done", "large"].includes(x.seen.at(-1)[0]), String(x.seen.at(-1))) } }, last = d => d.seen.at(-1)[0];
const a = device(route("a1", "Peak"), route("a2", "Lake")), b = device(route("b1", "Hut")), c = device();
await a.sync.create(); const code = a.sync.code(); assert.match(code, /^([0-9A-Z]{5}-){5}[0-9A-Z]$/);
// Joining adds the routes of both; typed in small letters with spaces
assert.equal(await b.sync.join(code.toLowerCase().replaceAll("-", " ")), true); await all(a, b); for (const d of [a, b]) assert.equal(d.names(), "Hut,Lake,Peak");
await c.sync.join(code); assert.equal(c.names(), "Hut,Lake,Peak");
// Different routes changed on two devices at once, one deleted
a.edit("a1", "Peak 2"); b.edit("b1", "Hut 2"); b.drop("a2"); await Promise.all([a.sync.sync(), b.sync.sync()]); await all(a, b, c); for (const d of [a, b, c]) assert.equal(d.names(), "Hut 2,Peak 2");
// The same route changed on two: the newer one stays, the other is a copy; once, on every device
a.edit("a1", "older"); b.edit("a1", "newer"); await b.sync.sync(); await all(a, b, c); for (const d of [a, b, c]) { assert.equal(d.names(), "Hut 2,newer,older (other device)"); assert.equal(d.routes.find(r => r.id === "a1").name, "newer") }
a.edit("a1", "first"); b.edit("a1", "second"); await a.sync.sync(); await all(b, a, c); for (const d of [a, b, c]) { assert.equal(d.names(), "Hut 2,first (other device),older (other device),second"); d.drop }
for (const r of [...a.routes]) if (/other/.test(r.name)) a.drop(r.id); await all(a, b, c); for (const d of [a, b, c]) assert.equal(d.names(), "Hut 2,second");
// The same change on both is no conflict; a route deleted on one and edited on the other stays
a.edit("a1", "same"); b.edit("a1", "same"); await all(a, b, c); assert.equal(c.names(), "Hut 2,same");
a.drop("a1"); b.edit("a1", "kept"); await all(a, b, c); for (const d of [a, b, c]) assert.equal(d.names(), "Hut 2,kept"); b.drop("a1"); a.edit("a1", "kept 2"); await all(a, b, c); for (const d of [a, b, c]) assert.equal(d.names(), "Hut 2,kept 2");
// Someone else saves between reading and writing; an edit here while the answer is on its way
a.edit("a1", "race a"); b.edit("b1", "race b"); before = async () => { before = async () => { await b.sync.sync() } }; await a.sync.sync(); await all(a, b, c); for (const d of [a, b, c]) assert.equal(d.names(), "race a,race b");
b.edit("b1", "from b"); await b.sync.sync(); before = async () => { before = async () => { a.edit("a1", "meanwhile") } }; await a.sync.sync(); await all(a, b); assert.equal(b.names(), "from b,meanwhile");
// Without a connection changes wait; a route still being worked out is left alone, and is not taken for deleted
down = true; a.edit("a1", "offline"); await a.sync.sync(); assert.equal(last(a), "failed"); down = false; await all(a, b); assert.equal(b.names(), "from b,offline");
a.routes = a.routes.map(r => r.id === "a1" ? { ...r, name: "half", wait: true } : r); await all(a, b); assert.equal(b.names(), "from b,offline"); a.routes = a.routes.map(r => ({ ...r, wait: undefined })); await all(a, b); assert.equal(b.names(), "from b,half");
// Taking the routes of a code as they are: nothing here is sent
const e = device(route("e1", "mine"), { ...route("b1", "mine too") }); assert.equal(await e.sync.join(code, true), true); await all(e, a, b); for (const d of [e, a, b]) assert.equal(d.names(), "from b,half");
// A long recorded route fits, one that is too large is named and the others still go
const noise = (id, n) => ({ ...route(id, id, 0), points: Array.from({ length: n }, () => ({ lat: Math.random(), lon: Math.random() })) }); a.routes.push(route("long", "long", 40000)); await all(a, b); assert.equal(b.routes.find(r => r.id === "long").points.length, 40000);
a.routes.push(noise("huge", 90000)); a.edit("a1", "still goes"); await a.sync.sync(); assert.deepEqual(a.seen.at(-1), ["large", ["huge"]]); await b.sync.sync(); assert.ok(b.names().includes("still goes") && !b.names().includes("huge")); a.drop("huge");
// The database holds neither the code nor anything readable
const rows = JSON.stringify([sql.prepare("SELECT * FROM routes").all(), sql.prepare("SELECT * FROM codes").all()]); for (const t of ["still goes", code, code.replaceAll("-", ""), '"b1"']) assert.ok(!rows.includes(t));
// Wrong codes, other pages and nonsense
assert.equal(await c.sync.join("00000-00000-00000-00000-00000-0"), false); assert.equal(await c.sync.join("nonsense"), false); assert.equal(c.sync.code(), code);
const raw = (method, headers, body) => worker.fetch(new Request("http://w/", { method, headers, body }), { DB }), id = "a".repeat(64);
assert.equal((await raw("GET", { "X-Code": id, Origin: "https://example.com" })).status, 403); assert.equal((await raw("GET", { "X-Code": id, Origin: "https://highroutewx.github.io" })).status, 404); assert.equal((await raw("OPTIONS", { Origin: "https://highroutewx.github.io" })).status, 204);
for (const [m, h, t, s] of [["GET", {}, , 400], ["PUT", { "X-Code": id, "X-Item": id, "X-Version": "0" }, "QQ==", 404], ["PUT", { "X-Code": id, "X-Item": id }, "<x>", 400], ["DELETE", { "X-Code": id, "X-Item": id }, , 400], ["POST", { "X-Code": id }, "x", 405]]) assert.equal((await raw(m, h, t)).status, s);
// Stop: this device only. Erase: every device, and the routes already on them stay
await all(a, b, c); b.sync.stop(); const kept = b.names(); await b.sync.sync(); assert.equal(b.names(), kept); await a.sync.erase(); await c.sync.sync(); assert.equal(last(c), "gone"); assert.equal(c.sync.code(), null); assert.equal(c.names(), kept); assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM routes").get().n, 0);
console.log("ok");
