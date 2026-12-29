// Lo que hace falta para ganarse una reputación en las pruebas y luego demostrarla.
import type { Hex } from "viem";
import { abis } from "../compartido/abis.ts";
import { demostrar, Identity, reconstruir } from "../compartido/reputacion.ts";
import { traerCircuito } from "../scripts/circuito.ts";
import { USD, type montar } from "./ayuda.ts";

export const CUMPLIDOR = 0;
export const CONSTRUCTOR = 1;

export async function grupos(m: Awaited<ReturnType<typeof montar>>) {
  const circuito = await traerCircuito();

  /** Paga a tiempo varios encargos a dos personas distintas. */
  const cumplir = async (quien: number, veces = 3) => {
    for (let i = 0; i < veces; i++) {
      const otro = 8 + (i % 2);
      const tramos = [{ monto: USD(1), condicion: 0, detalle: "{}" }];
      await m.hacer(quien, "tratos", "proponer", [m.cuentas[otro], "Encargo", (await m.ahora()) + 1000n, tramos]);
      const id = await m.leer<bigint>("tratos", "total");
      await m.hacer(otro, "tratos", "aceptar", [id]);
      await m.hacer(quien, "tratos", "aprobar", [id, 0n]);
    }
  };

  /** Resuelve una recompensa: es la entrega de código más corta. */
  const programar = async (quien: number, paga: number) => {
    await m.hacer(paga, "recompensas", "crear", ["org/repo", 1n, "Un error", (await m.ahora()) + 1000n, USD(1)]);
    const id = await m.leer<bigint>("recompensas", "total");
    const asunto = await m.leer<Hex>("recompensas", "asuntoDe", [id]);
    const c = await m.constancia(asunto, "org/repo#2", m.cuentas[quien]);
    await m.hacer(quien, "recompensas", "pagar", [id, m.cuentas[quien], ...c]);
  };

  const miembros = async (nivel: number) => {
    const e = await m.publico.getContractEvents({ address: m.dir.reputacion, abi: abis.reputacion, fromBlock: 0n });
    return reconstruir(
      e.filter((x) => /AlGrupo|DelGrupo/.test(x.eventName) && (x.args as { nivel: number }).nivel === nivel) as never,
    );
  };

  const probar = async (nivel: number, quien: Identity, alcance: bigint, portador: number) =>
    demostrar(quien, await miembros(nivel), alcance, m.cuentas[portador], circuito);

  return { cumplir, programar, miembros, probar };
}
