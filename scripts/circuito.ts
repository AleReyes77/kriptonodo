// Baja el circuito de Semaphore (PSE, ceremonia pública) la primera vez y comprueba su huella.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

export const PROFUNDIDAD = 12;
const ORIGEN = "https://snark-artifacts.pse.dev/semaphore/4.13.0";
const HUELLAS: Record<string, string> = JSON.parse(readFileSync("scripts/circuito.json", "utf8"));

export async function traerCircuito(carpeta = "web/public/circuito") {
  mkdirSync(carpeta, { recursive: true });
  for (const tipo of ["wasm", "zkey"]) {
    const nombre = `semaphore-${PROFUNDIDAD}.${tipo}`;
    const ruta = `${carpeta}/${nombre}`;
    if (!existsSync(ruta)) {
      const r = await fetch(`${ORIGEN}/${nombre}`);
      if (!r.ok) throw new Error(`No se pudo bajar ${nombre} (${r.status})`);
      writeFileSync(ruta, new Uint8Array(await r.arrayBuffer()));
    }
    const huella = createHash("sha256").update(readFileSync(ruta)).digest("hex");
    if (huella !== HUELLAS[nombre]) throw new Error(`${nombre} no es el archivo esperado (${huella})`);
  }
  return { wasm: `${carpeta}/semaphore-${PROFUNDIDAD}.wasm`, zkey: `${carpeta}/semaphore-${PROFUNDIDAD}.zkey` };
}

if (import.meta.main) await traerCircuito();
