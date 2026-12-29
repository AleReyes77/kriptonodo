import { keccak256, toBytes, type Hex } from "viem";
import { raizDe, sha256Hex, type Manifiesto } from "../../../compartido/condiciones.ts";
import { estado } from "./estado.ts";
import { leer } from "./red.ts";

export type Guardia =
  | { tipo: "revisando" }
  | { tipo: "original" | "copia" | "codigo" | "detenido" | "sin-red" | "clon"; raiz: Hex; alterados: string[] }
  | { tipo: "sin-huella" };

/** En la copia falsa de práctica el estafador apagó este guardia. El contrato no necesita que esté. */
export const esClonDePractica = document.documentElement.dataset.clon === "si";

let propia: { raiz: Hex; alterados: string[] } | undefined;

async function huellaPropia() {
  if (propia) return propia;
  const m = (await (await fetch(new URL("manifiesto.json", document.baseURI))).json()) as Manifiesto;
  const alterados: string[] = [];
  await Promise.all(
    Object.entries(m).map(async ([ruta, huella]) => {
      if (ruta.startsWith("circuito/") || esClonDePractica) return;
      const r = await fetch(new URL(ruta, document.baseURI));
      if (!r.ok || (await sha256Hex(new Uint8Array(await r.arrayBuffer()))) !== huella) alterados.push(ruta);
    }),
  );
  return (propia = { raiz: await raizDe(m), alterados });
}

/** Compara los archivos que está usando esta página con los que su dueño registró en la red. */
export async function vigilar(): Promise<void> {
  let h: { raiz: Hex; alterados: string[] };
  try {
    h = await huellaPropia();
  } catch {
    return estado.poner({ guardia: { tipo: "sin-huella" } });
  }
  if (esClonDePractica) return estado.poner({ guardia: { tipo: "clon", ...h } });
  const { info, conexion, corte } = estado.ver();
  if (h.alterados.length) return estado.poner({ guardia: { tipo: "codigo", ...h } });
  if (!info || conexion !== "si" || corte) return estado.poner({ guardia: { tipo: "sin-red", ...h } });
  try {
    const r = await leer<number>("sello", "revisar", [BigInt(info.sitio), keccak256(toBytes(location.origin)), h.raiz]);
    estado.poner({ guardia: { tipo: (["original", "copia", "codigo", "detenido"] as const)[r], ...h } });
  } catch {
    estado.poner({ guardia: { tipo: "sin-red", ...h } });
  }
}

/** Huella con la que se firma. Si la página no pasa la revisión, no se firma nada. */
export function raizParaFirmar(): Hex {
  const g = estado.ver().guardia;
  if (g.tipo === "original" || g.tipo === "sin-red" || g.tipo === "clon") return g.raiz;
  if (g.tipo === "copia") throw new Error("Esta dirección no es la de KriptoNodo. No firmes nada aquí.");
  if (g.tipo === "codigo") throw new Error("El código de esta página no es el publicado. Recarga antes de firmar.");
  if (g.tipo === "detenido") throw new Error("El sitio está detenido por seguridad. No se puede firmar por ahora.");
  throw new Error("Todavía no se termina de revisar esta página. Intenta de nuevo en un momento.");
}
