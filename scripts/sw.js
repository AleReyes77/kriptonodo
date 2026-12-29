// Guarda la aplicación para abrirla sin señal, y revisa la huella de cada archivo antes de aceptarlo.
const RAIZ = "__RAIZ__";
const ARCHIVOS = __ARCHIVOS__;
const CAJA = `kriptonodo-${RAIZ}`;
const BASE = new URL("./", self.location).href;

const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");

self.addEventListener("install", (e) => {
  e.waitUntil(
    (async () => {
      const caja = await caches.open(CAJA);
      await Promise.all(
        Object.entries(ARCHIVOS).map(async ([ruta, huella]) => {
          const r = await fetch(new URL(ruta, BASE), { cache: "no-cache" });
          const datos = await r.clone().arrayBuffer();
          // Un archivo que no es el publicado no entra, y sin él la versión nueva no se instala.
          if (!r.ok || hex(await crypto.subtle.digest("SHA-256", datos)) !== huella) throw new Error(`Alterado: ${ruta}`);
          await caja.put(new URL(ruta, BASE), r);
        }),
      );
      const m = await fetch(new URL("manifiesto.json", BASE), { cache: "no-cache" });
      await caja.put(new URL("manifiesto.json", BASE), m);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    (async () => {
      for (const c of await caches.keys()) if (c.startsWith("kriptonodo-") && c !== CAJA) await caches.delete(c);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || !u.href.startsWith(BASE)) return;
  const ruta = u.href.slice(BASE.length).split(/[?#]/)[0];
  if (ruta.startsWith("api/") || ruta === "rpc") return;
  // La página que se revisa a sí misma pide los archivos frescos: esos van directo a la red.
  if (e.request.cache === "no-store") return;
  const pagina = e.request.mode === "navigate";
  if (!pagina && ruta !== "manifiesto.json" && !(ruta in ARCHIVOS)) return;
  e.respondWith(
    (async () => {
      const caja = await caches.open(CAJA);
      const guardado = await caja.match(new URL(pagina ? "index.html" : ruta, BASE));
      return guardado ?? fetch(e.request);
    })(),
  );
});
