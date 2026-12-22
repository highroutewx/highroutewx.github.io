// Cloudflare Worker "highroute-sync": keeps encrypted routes, one row each, in the D1 database bound as DB.
// It never sees a sync code or a readable route: the page derives the ids from the code and encrypts each route first.
const PAGE = "https://highroutewx.github.io", LARGEST = 1_400_000, ROUTES = 500, TOTAL = 25_000_000;
const TABLES = ["CREATE TABLE IF NOT EXISTS codes (code TEXT PRIMARY KEY, made TEXT NOT NULL) WITHOUT ROWID",
  "CREATE TABLE IF NOT EXISTS routes (code TEXT NOT NULL, item TEXT NOT NULL, version INTEGER NOT NULL, size INTEGER NOT NULL, updated TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (code, item))"];
const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function handle(request, db) {
  if (request.method === "OPTIONS") return reply(204);
  const code = request.headers.get("X-Code") ?? "", item = request.headers.get("X-Item"), hex = /^[0-9a-f]{64}$/, today = new Date().toISOString().slice(0, 10), ask = (text, ...values) => db.prepare(text).bind(...values);
  if (!hex.test(code) || item !== null && !hex.test(item)) return reply(400);
  const there = () => ask("SELECT code FROM codes WHERE code = ?1", code).first();
  if (request.method === "GET") {
    if (item) { const row = await ask("SELECT version, data FROM routes WHERE code = ?1 AND item = ?2", code, item).first(); return row ? reply(200, row) : reply(404) }
    if (!await there()) return reply(404);
    return reply(200, (await ask("SELECT item, version FROM routes WHERE code = ?1", code).all()).results.map(r => [r.item, r.version]));
  }
  if (request.method === "DELETE") {
    if (item) return reply(400);
    await db.batch([ask("DELETE FROM routes WHERE code = ?1", code), ask("DELETE FROM codes WHERE code = ?1", code)]); return reply(204);
  }
  if (request.method !== "PUT") return reply(405);
  if (!item) { await ask("INSERT INTO codes (code, made) VALUES (?1, ?2) ON CONFLICT (code) DO NOTHING", code, today).run(); return reply(200, {}) }
  if (+request.headers.get("Content-Length") > LARGEST) return reply(413);
  const version = +(request.headers.get("X-Version") ?? NaN), data = await request.text();
  if (data.length > LARGEST) return reply(413);
  if (!Number.isInteger(version) || version < 0 || !/^[A-Za-z0-9+/=]+$/.test(data)) return reply(400);
  if (!await there()) return reply(404);
  const now = await ask("SELECT COUNT(*) AS many, COALESCE(SUM(size), 0) AS total FROM routes WHERE code = ?1 AND item <> ?2", code, item).first();
  if (now.many >= ROUTES || now.total + data.length > TOTAL) return reply(413);
  // Saved only if nobody else has saved since the sender last read it
  const done = version === 0
    ? await ask("INSERT INTO routes (code, item, version, size, updated, data) VALUES (?1, ?2, 1, ?3, ?4, ?5) ON CONFLICT (code, item) DO NOTHING", code, item, data.length, today, data).run()
    : await ask("UPDATE routes SET version = version + 1, size = ?3, updated = ?4, data = ?5 WHERE code = ?1 AND item = ?2 AND version = ?6", code, item, data.length, today, data, version).run();
  return done.meta.changes ? reply(200, { version: version + 1 }) : reply(409);
}

export default {
  async fetch(request, env) {
    const page = env.PAGE ?? PAGE, from = request.headers.get("Origin"); let got;
    if (from && from !== page) got = reply(403);
    else try { got = await handle(request, env.DB) } catch (e) {
      if (!/no such table/i.test(String(e))) got = reply(503);
      else { for (const t of TABLES) await env.DB.prepare(t).run(); try { got = await handle(request.clone(), env.DB) } catch { got = reply(503) } }   // the first request ever
    }
    for (const [k, v] of Object.entries({ "Access-Control-Allow-Origin": page, "Access-Control-Allow-Methods": "GET, PUT, DELETE", "Access-Control-Allow-Headers": "Content-Type, X-Code, X-Item, X-Version", "Access-Control-Max-Age": "86400", "Cache-Control": "no-store", "Vary": "Origin" })) got.headers.set(k, v);
    return got;
  }
};
