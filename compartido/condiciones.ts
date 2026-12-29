/** Lo que se guarda en el campo «detalle» de cada tramo y cómo se lee en voz humana. */
export const VISTO_BUENO = 0;
export const PULL_REQUEST = 1;
export const API = 2;
export const ARCHIVO = 3;

export type DetallePR = { nota?: string; repo: string; pr: number; exige: "aprobado" | "fusionado" };
export type DetalleApi = { nota?: string; url: string; codigo: number; contiene?: string };
export type DetalleSimple = { nota?: string };

export const REPO = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/;

function objeto(texto: string): Record<string, unknown> {
  const o = JSON.parse(texto) as unknown;
  if (!o || typeof o !== "object" || Array.isArray(o)) throw new Error("El detalle no se entiende");
  return o as Record<string, unknown>;
}

export function leerPR(texto: string): DetallePR {
  const o = objeto(texto);
  if (typeof o.repo !== "string" || !REPO.test(o.repo) || o.repo.includes("..")) throw new Error("Repositorio inválido");
  if (!Number.isSafeInteger(o.pr) || (o.pr as number) < 1) throw new Error("Número de Pull Request inválido");
  return { repo: o.repo, pr: o.pr as number, exige: o.exige === "aprobado" ? "aprobado" : "fusionado" };
}

export function leerApi(texto: string): DetalleApi {
  const o = objeto(texto);
  if (typeof o.url !== "string") throw new Error("Falta la dirección");
  const u = new URL(o.url);
  if (u.protocol !== "https:" && u.protocol !== "practica:") throw new Error("La dirección debe empezar con https://");
  if (u.username || u.password) throw new Error("La dirección no puede llevar usuario ni clave");
  const codigo = o.codigo === undefined ? 200 : o.codigo;
  if (!Number.isInteger(codigo) || (codigo as number) < 100 || (codigo as number) > 599) throw new Error("Código inválido");
  const contiene = typeof o.contiene === "string" && o.contiene ? o.contiene.slice(0, 120) : undefined;
  return { url: u.href, codigo: codigo as number, contiene };
}

/** Nota escrita por el cliente. Nunca falla: si el detalle no se entiende, no hay nota. */
export function leerNota(texto: string): string {
  try {
    const n = objeto(texto).nota;
    return typeof n === "string" ? n : "";
  } catch {
    return "";
  }
}

export function describir(condicion: number, texto: string): string {
  try {
    if (condicion === PULL_REQUEST) {
      const d = leerPR(texto);
      return `Cuando el Pull Request ${d.pr} de ${d.repo} quede ${d.exige}`;
    }
    if (condicion === API) {
      const d = leerApi(texto);
      return `Cuando ${d.url} responda ${d.codigo}${d.contiene ? ` y contenga «${d.contiene}»` : ""}`;
    }
  } catch {
    return "Condición ilegible: solo la puede pagar el visto bueno del cliente";
  }
  if (condicion === ARCHIVO) return "Cuando se entregue el archivo cifrado y su llave";
  return "Cuando el cliente dé el visto bueno";
}

// ——— Huella del sitio ———

export type Manifiesto = Record<string, string>;

/** Una línea por archivo, igual que `sha256sum`: cualquiera la puede rehacer sin KriptoNodo. */
export const textoManifiesto = (m: Manifiesto) =>
  Object.keys(m)
    .sort()
    .map((ruta) => `${m[ruta]}  ${ruta}\n`)
    .join("");

export async function sha256Hex(datos: Uint8Array | string): Promise<string> {
  const b = typeof datos === "string" ? new TextEncoder().encode(datos) : datos;
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", b as BufferSource));
  return Array.from(h, (x) => x.toString(16).padStart(2, "0")).join("");
}

export const raizDe = async (m: Manifiesto) => `0x${await sha256Hex(textoManifiesto(m))}` as const;
