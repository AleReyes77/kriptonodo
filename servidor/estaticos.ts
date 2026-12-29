import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import type { Context } from "hono";

const TIPOS: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
};

export const SEGURIDAD: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "content-security-policy": "frame-ancestors 'none'",
  "cross-origin-opener-policy": "same-origin",
  "permissions-policy": "camera=(self), geolocation=(), microphone=(), payment=()",
};

/** Entrega los archivos de `carpeta` tal cual. `cambiar` permite alterar uno, que es lo que hace el clon. */
export function estaticos(carpeta: string, cambiar?: (ruta: string, datos: Buffer) => Buffer) {
  return async (c: Context) => {
    let ruta = decodeURIComponent(new URL(c.req.url).pathname).replace(/^\/+/, "") || "index.html";
    const limpia = normalize(ruta);
    if (limpia.startsWith("..") || limpia.includes(`..${sep}`) || limpia.includes("\0")) return c.text("No", 400);
    if (!existsSync(join(carpeta, limpia)) || !extname(limpia)) ruta = "index.html";
    else ruta = limpia;
    let datos = await readFile(join(carpeta, ruta));
    if (cambiar) datos = cambiar(ruta.replaceAll("\\", "/"), datos) as typeof datos;
    const conHuella = /^activos[\\/]/.test(ruta);
    return c.body(new Uint8Array(datos), 200, {
      ...SEGURIDAD,
      "content-type": TIPOS[extname(ruta)] ?? "application/octet-stream",
      "cache-control": conHuella ? "public, max-age=31536000, immutable" : "no-cache",
    });
  };
}
