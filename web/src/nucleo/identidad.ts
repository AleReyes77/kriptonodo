import type { Address } from "viem";
import type { Prueba } from "../../../compartido/reputacion.ts";
import { abis } from "../../../compartido/abis.ts";
import { meter, sacar } from "./baul.ts";
import { estado, useLectura } from "./estado.ts";
import { dirDe, leer, publico } from "./red.ts";

// El motor de pruebas pesa: se carga cuando alguien lo necesita.
const motor = () => import("../../../compartido/reputacion.ts");

const clave = (d: Address) => `identidad-${d}`;
export const SALIO = 2n ** 256n - 1n;

/** Secreto de una cuenta. Nunca sale del dispositivo; a la red solo llega su huella. */
export async function secretoDe(d: Address): Promise<string> {
  const ya = await sacar<string>(clave(d));
  if (ya) return ya;
  const { Identity } = await motor();
  const nuevo = new Identity().export();
  await meter(clave(d), nuevo);
  return nuevo;
}

export async function restaurar(d: Address, texto: string): Promise<void> {
  const { Identity } = await motor();
  let id;
  try {
    id = Identity.import(texto.trim());
  } catch {
    throw new Error("Ese respaldo no se entiende");
  }
  const enRed = [await leer<bigint>("reputacion", "compromisoDe", [0, d]), await leer<bigint>("reputacion", "compromisoDe", [1, d])];
  if (!enRed.includes(id.commitment)) throw new Error("Ese respaldo es de otra cuenta");
  await meter(clave(d), texto.trim());
}

export async function compromisoDe(d: Address): Promise<bigint> {
  const { Identity } = await motor();
  return Identity.import(await secretoDe(d)).commitment;
}

export async function miembros(nivel: number): Promise<bigint[]> {
  const { reconstruir } = await motor();
  const e = await publico().getContractEvents({
    address: dirDe("reputacion"),
    abi: abis.reputacion,
    fromBlock: BigInt(estado.ver().info!.desdeBloque),
  });
  return reconstruir(
    e.filter((x) => (x.eventName === "EntroAlGrupo" || x.eventName === "SalioDelGrupo") && (x.args as { nivel?: number }).nivel === nivel) as never,
  );
}

/** Busca en todas las cuentas de este dispositivo una que esté en el grupo y tenga aquí su secreto. */
async function miaEn(nivel: number): Promise<Address | null> {
  for (const c of estado.ver().cuentas) {
    if (!(await sacar(clave(c.direccion)))) continue;
    const enRed = await leer<bigint>("reputacion", "compromisoDe", [nivel, c.direccion]);
    if (enRed !== 0n && enRed !== SALIO && enRed === (await compromisoDe(c.direccion))) return c.direccion;
  }
  return null;
}

export function useIdentidad(nivel: number) {
  const cuentas = estado.usar((e) => e.cuentas);
  const { datos } = useLectura(`identidad-${nivel}-${cuentas.length}`, () => miaEn(nivel), 15_000);
  return { mia: datos ?? null };
}

/**
 * Hace la prueba en este dispositivo. `portador` puede ser otra cuenta tuya: la prueba dice que alguien del
 * grupo la hizo, y no dice cuál de sus miembros.
 */
export async function probar(nivel: number, alcance: bigint, portador: Address): Promise<Prueba> {
  const de = await miaEn(nivel);
  if (!de) throw new Error("Ninguna cuenta de este dispositivo está en ese grupo");
  const { demostrar, Identity } = await motor();
  const base = document.baseURI;
  return demostrar(Identity.import(await secretoDe(de)), await miembros(nivel), alcance, portador, {
    wasm: new URL("circuito/semaphore-12.wasm", base).href,
    zkey: new URL("circuito/semaphore-12.zkey", base).href,
  });
}
