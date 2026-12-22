// Run: node tests/devices.mjs [port]   Serves the page with a working sync service, kept in memory only. http://localhost:PORT and http://127.0.0.1:PORT count as two devices
import http from "node:http"; import { readFile } from "node:fs/promises"; import { DatabaseSync } from "node:sqlite";
const at = name => new URL("../" + name, import.meta.url), port = +(process.argv[2] ?? 8799), sql = new DatabaseSync(":memory:"), worker = (await import("data:text/javascript," + encodeURIComponent(await readFile(at("worker/sync.js"), "utf8")))).default;
const DB = { prepare: text => { let s, a = []; const get = () => s ??= sql.prepare(text); return { bind(...v) { a = v; return this }, async first() { return get().get(...a) ?? null }, async all() { return { results: get().all(...a) } }, async run() { return { meta: { changes: Number(get().run(...a).changes) } } } } }, async batch(list) { for (const q of list) await q.run() } };
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", json: "application/json", svg: "image/svg+xml", png: "image/png" };
http.createServer(async (q, a) => {
  const path = new URL(q.url, "http://x").pathname;
  if (path === "/sync") { const parts = []; for await (const c of q) parts.push(c); const r = await worker.fetch(new Request("http://x/", { method: q.method, headers: Object.fromEntries(Object.entries(q.headers).filter(([k]) => /^(x-|origin)/.test(k))), ...(parts.length && { body: Buffer.concat(parts) }) }), { DB, PAGE: q.headers.origin }); a.writeHead(r.status, Object.fromEntries(r.headers)); a.end(Buffer.from(await r.arrayBuffer())); return }
  const name = path === "/" ? "index.html" : decodeURIComponent(path.slice(1)), type = TYPES[name.split(".").pop()];
  try { if (!type || /(^|\/)\./.test(name) || name.includes("\\")) throw 0; let body = await readFile(at(name)); if (name === "syncing.js") body = String(body).replace(/SERVICE = "[^"]*"/, 'SERVICE = "/sync"'); a.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" }); a.end(body) } catch { a.writeHead(404); a.end() }
}).listen(port, "127.0.0.1", () => console.log("ready"));
