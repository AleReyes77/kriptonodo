// El contrato deja que cualquiera saque de un grupo a quien ya no cumple. Este servidor se encarga de hacerlo.
import type { Address } from "viem";
import { hermanosDe } from "../compartido/reputacion.ts";
import type { Indice } from "./indice.ts";
import type { Red } from "./red.ts";

const FUERA = 2n ** 256n - 1n;

export async function limpiarGrupos(red: Red, indice: Indice): Promise<void> {
  await indice.repasar();
  for (const nivel of [0, 1]) {
    for (const quien of indice.conHistorial() as Address[]) {
      const compromiso = await red.leer<bigint>("reputacion", "compromisoDe", [nivel, quien]);
      if (compromiso === 0n || compromiso === FUERA) continue;
      if (await red.leer<boolean>("reputacion", "alcanza", [nivel, quien])) continue;
      await red.enviar("reputacion", "sacar", [nivel, quien, hermanosDe(indice.miembros(nivel), compromiso)]);
      await indice.repasar();
    }
  }
}
