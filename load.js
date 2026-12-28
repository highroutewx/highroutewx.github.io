// The screen while the map loads: one of the reader's photos of mountains, another each time. The page loads beneath it. It goes when the map is there, but not within a second, which would be a flicker; after 6 seconds at the latest, or at a touch
"use strict";
(() => {
const PHOTOS = 8, BRIGHT = [1, 3, 5, 6, 7], LEAST = 1000, MOST = 6000, KEY = "highroute.photo"; if (location.hash) return;   // not on the way to a spot, a map from the widget or a sync code
let n = 0; try { n = (Math.abs(parseInt(localStorage.getItem(KEY))) || 0) % PHOTOS; localStorage.setItem(KEY, (n + 1) % PHOTOS) } catch { }
const wide = innerWidth > innerHeight ? "w" : "", file = k => `load-${k % PHOTOS + 1}${wide}.webp`, box = document.createElement("div"), photo = new Image(), name = document.createElement("b"), bar = document.createElement("i");
box.id = "loading"; box.setAttribute("aria-hidden", "true"); if (BRIGHT.includes(n + 1)) box.className = "bright"; name.textContent = "High Route"; photo.alt = ""; photo.onload = () => photo.classList.add("in"); photo.src = file(n); box.append(photo, name, bar); document.body.append(box);
let over = false; const began = Date.now(), step = v => { bar.style.transform = `scaleX(${v})` };
function done(now) { if (over) return; const left = LEAST - (Date.now() - began); if (now !== true && left > 0) { setTimeout(done, left, true); return } over = true; clearTimeout(most); step(1); box.classList.add("out"); setTimeout(() => box.remove(), 400); if (!navigator.connection?.saveData) setTimeout(() => { new Image().src = file(n + 1) }, 5000) }   // the next one is then there at once
const most = setTimeout(done, MOST); box.onclick = () => done(true); requestAnimationFrame(() => step(.25));
document.addEventListener("DOMContentLoaded", () => {   // the map is there once the squares of its base are
  step(.6); if (typeof map === "undefined") return done(); const hear = l => { if (!(l instanceof L.TileLayer)) return; if (l.isLoading() === false) done(); else l.once("load", done) }; map.eachLayer(hear); map.on("layeradd", e => { if (!over) hear(e.layer) });
});
globalThis.loading = { done, get on() { return !over } };
})();
