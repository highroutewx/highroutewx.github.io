// Unpacks the forecast's tiles away from the page's own thread, so that the map stays smooth
"use strict";
importScripts("forecast.js");
onmessage = ({ data: { id, h, bytes } }) => { try { const out = forecast.block(h, bytes); postMessage({ id, out }, [out.buffer]) } catch (e) { postMessage({ id, error: String(e.message ?? e) }) } };
