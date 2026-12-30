/*
 * Site-ul fără internet. Fișierul e același în Aria A și Aria C (bac-mecanica și bac-curent-continuu, public/sw.js).
 * Îl pornește doar meniul comun (bac-fizica/offline.js), după ce apeși „Descarcă pentru offline”; altfel nu rulează deloc.
 *
 * Meniul pune în memoria browserului (Cache Storage), pentru fiecare arie:
 *   offline:<arie>            „activ” = versiunea paginilor de folosit acum
 *   offline:<arie>:pagini:<v> paginile, codul și fonturile, comprimate cu gzip
 *   offline:<arie>:clipuri    filmele
 * Cu net, paginile vin de pe net (deci sunt mereu cele noi); fără net sau cu net foarte slab, din memorie.
 */
const BAZA = new URL(self.registration.scope).pathname; // „/bac-mecanica/”
const NUME = `offline:${BAZA.split("/")[1]}`;
const RABDARE = 4000; // atât așteaptă netul slab înainte să dea varianta descărcată

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

/** Adresa sub care e păstrat un fișier: fără „?…”, cu „index.html” la foldere. */
function cheie(cale) {
  let c = decodeURIComponent(cale);
  if (c.endsWith("/")) c += "index.html";
  else if (!c.slice(c.lastIndexOf("/")).includes(".")) c += "/index.html";
  // Next scrie de două ori aceleași date; se păstrează o singură dată.
  return new URL(c.replace(/__next\._full\.txt$/, "index.txt"), self.location.origin).href;
}

async function dinPachet(cale) {
  const activ = await (await caches.open(NUME)).match(new URL("activ", self.registration.scope).href);
  if (!activ) return;
  const nume = `${NUME}:pagini:${await activ.text()}`;
  if (!(await caches.has(nume))) return;
  const r = await (await caches.open(nume)).match(cheie(cale));
  return r && new Response(r.body.pipeThrough(new DecompressionStream("gzip")), { headers: { "Content-Type": r.headers.get("Content-Type") } });
}

const FARA_NET = `<!doctype html><html lang="ro"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Fără internet</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;gap:14px;padding:24px;background:#f5f4f0;color:#1b1710;font:17px/1.5 system-ui,sans-serif;text-align:center}h1{margin:0;font-size:1.6rem}p{margin:0;max-width:34ch}a{color:inherit;font-weight:600}</style>
<h1>Pagina asta nu e descărcată</h1><p>Ai nevoie de internet ca să o deschizi.</p><p><a href="/bac-fizica/">Înapoi la meniu</a></p></html>`;

async function reteaIntai(cerere, cale) {
  const paginaIntreaga = cerere.mode === "navigate";
  const local = async () => {
    // Fără „/” la sfârșit, GitHub te trimite la adresa cu „/”; la fel și aici.
    if (paginaIntreaga && !cale.endsWith("/") && !cale.slice(cale.lastIndexOf("/")).includes(".")) {
      const u = new URL(cerere.url);
      u.pathname += "/";
      return Response.redirect(u.href);
    }
    return dinPachet(cale);
  };
  const net = fetch(cerere);
  net.catch(() => {});
  let ceas;
  try {
    const r = await Promise.race([net, new Promise((da) => (ceas = setTimeout(da, navigator.onLine ? RABDARE : 0)))]);
    if (r && r.status < 500) return r;
    return (await local()) ?? r ?? (await net);
  } catch {
    return (await local()) ?? (paginaIntreaga ? new Response(FARA_NET, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }) : Response.error());
  } finally {
    clearTimeout(ceas);
  }
}

/** Filmele se cer pe bucăți (Range), ca să poți sări la orice moment: bucata se taie din fișierul păstrat. */
async function film(cerere, cale) {
  const r = await (await caches.open(`${NUME}:clipuri`)).match(cheie(cale));
  if (!r) return fetch(cerere);
  const tot = await r.blob();
  const tip = r.headers.get("Content-Type");
  const cerut = /^bytes=(\d*)-(\d*)$/.exec(cerere.headers.get("Range") ?? "");
  if (!cerut || (!cerut[1] && !cerut[2])) return new Response(tot, { headers: { "Content-Type": tip, "Accept-Ranges": "bytes" } });
  const de = cerut[1] ? Number(cerut[1]) : Math.max(0, tot.size - Number(cerut[2]));
  const la = cerut[1] && cerut[2] ? Math.min(Number(cerut[2]), tot.size - 1) : tot.size - 1;
  if (de > la) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${tot.size}` } });
  return new Response(tot.slice(de, la + 1), {
    status: 206,
    headers: { "Content-Type": tip, "Accept-Ranges": "bytes", "Content-Length": String(la - de + 1), "Content-Range": `bytes ${de}-${la}/${tot.size}` },
  });
}

self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== self.location.origin || !u.pathname.startsWith(BAZA)) return;
  const cale = u.pathname;
  if (/\.(mp4|webm)$/.test(cale)) e.respondWith(film(e.request, cale));
  // Fișierele astea au un cod în nume: nu se schimbă niciodată, deci cele păstrate sunt bune.
  else if (cale.startsWith(`${BAZA}_next/static/`)) e.respondWith(dinPachet(cale).then((r) => r ?? fetch(e.request)));
  else e.respondWith(reteaIntai(e.request, cale));
});
