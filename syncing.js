// Sync for routes: the window for the code, and when to sync. sync.js does the work, worker/sync.js keeps the encrypted routes
"use strict";
(() => {
const SERVICE = "https://highroute-sync.snowstakeofficial.workers.dev/";   // the address of the sync Worker. Without one, there is no Sync button
const { read, apply, plain, count } = shared.routes, box = $("syncer"), button = (textContent, onclick, more) => el("button", { textContent, onclick, ...more });
let state = "", at = null, note = "", large = [], timer = 0, working = false;
const text = () => !syncer.code() ? "Routes are kept in this browser only." : state === "busy" ? "Syncing…" : state === "failed" ? "Your last changes are not synced yet." : state === "large" ? `Too large to sync: ${large.join(", ")}.` : at ? `Synced ${at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.` : "Sync is on.";
const syncer = createRouteSync({ url: SERVICE, storage: localStorage, read, apply, plain, later: r => r.points.some(p => p.how === "wait"), report(s, more) {
  state = s; if (s === "done" || s === "large") at = new Date(); large = more instanceof Array ? more : []; if (s === "gone") note = "The synced copy was deleted on another device. Your routes are still here."; tell(); if (s === "gone" && box.open) draw();
} });
function tell() { for (const e of document.querySelectorAll(".syncsay")) e.textContent = text() }
shared.syncRow = () => SERVICE ? el("div", { className: "kept" }, el("span", { className: "syncsay", textContent: text() }), button("Sync", () => { $("book").close(); open() })) : el("p", { className: "soft", textContent: "Routes are kept in this browser only." });
if (!SERVICE) return;

async function during(work) { if (working) return; working = true; box.classList.add("wait"); try { await work() } catch { say("Could not reach the sync service. Try again in a moment.") } working = false; box.classList.remove("wait") }
function say(t) { note = t; const p = box.querySelector(".note"); if (p) p.textContent = t }
async function copy(what, name) { try { await navigator.clipboard.writeText(what); say(`${name} copied.`) } catch { box.querySelector("input")?.select(); say("Copying is blocked here. Select the code and copy it.") } }
const routes = n => n === 1 ? "1 route" : `${n} routes`;
function draw(offered = "") {
  const code = syncer.code(), end = [el("p", { className: "note", role: "status", textContent: note }), button("Close", () => box.close())], head = el("h2", { id: "synctitle", textContent: "Sync your routes" });
  if (code && !offered) {
    const erase = button("Delete the synced copy", () => { if (erase.textContent !== "Really delete?") { erase.textContent = "Really delete?"; return } during(async () => { await syncer.erase(); note = "Deleted. Your routes are still on this device."; draw() }) });
    box.replaceChildren(head, el("p", { className: "syncsay", textContent: text() }), el("label", {}, "Your sync code", el("input", { value: code, readOnly: true, onfocus: e => e.target.select() })), el("div", { className: "acts" }, button("Copy code", () => copy(syncer.code(), "Code")), button("Copy link", () => copy(`${location.origin}${location.pathname}#sync=${syncer.code()}`, "Link"))),
      el("p", { className: "soft", textContent: "Enter the code on your other device, or open the link there. Anyone with it can see and change these routes." }), el("div", { className: "acts" }, button("Stop on this device", () => { syncer.stop(); note = "Sync is off on this device. Your routes are still here."; draw() }), erase), ...end); return;
  }
  const field = el("input", { value: offered, placeholder: "XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-X", autocomplete: "off", autocapitalize: "characters", spellcheck: false, enterKeyHint: "done" });
  const join = async replace => { if (await syncer.join(field.value, replace)) { note = state === "failed" ? "Sync is on, but the routes could not be loaded yet." : ""; draw() } else say("Those routes are no longer there.") };
  const use = el("form", { onsubmit(e) { e.preventDefault(); during(async () => {
    if (!syncer.tidy(field.value)) return say("That is not a complete code. It has 26 letters and numbers."); say("Looking for your routes…"); const theirs = await syncer.peek(field.value); if (!theirs) return say("Nothing has that code. Check it against your other device.");
    const n = count(); if (!n) return join(false); say("");
    box.replaceChildren(head, el("p", { textContent: `This device has ${routes(n)} of its own.` }), button("Keep them too", () => during(() => join(false))), button("Use only the synced routes", () => during(() => join(true))), el("p", { className: "soft", textContent: `The second choice deletes the ${routes(n)} on this device.` }), ...end);
  }) } }, el("label", {}, "Sync code from your other device", field), el("div", { className: "acts" }, el("button", { textContent: "Use this code" })));
  box.replaceChildren(head, ...(offered ? [] : [el("p", { textContent: "Keeps your routes the same on your phone and computer, without an account. They are encrypted before they leave this device." }), button("Create a sync code", () => during(async () => { say("Creating…"); await syncer.create(); note = ""; draw() }), { className: "main" })]), use, ...end);
}
function open(offered) { note = ""; draw(offered); if (!box.open) box.showModal() }
$("rsync").onclick = () => open();
function soon() { if (!syncer.code()) return; clearTimeout(timer); timer = setTimeout(() => { timer = 0; syncer.sync() }, 2500) }
document.addEventListener("routes", soon); addEventListener("online", soon); document.addEventListener("connection", soon);
document.addEventListener("visibilitychange", () => { if (document.hidden && !timer) return; clearTimeout(timer); timer = 0; syncer.sync() });
// A link with a code: it leaves the address at once
function linked() { const m = /^#sync=(.+)$/.exec(location.hash); if (!m) return; history.replaceState(null, "", location.pathname + location.search); let c = ""; try { c = decodeURIComponent(m[1]) } catch { } open(syncer.tidy(c) && syncer.tidy(c) === syncer.tidy(syncer.code() || "") ? undefined : c) }
addEventListener("hashchange", linked); linked(); syncer.sync();
})();
