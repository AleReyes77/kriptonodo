import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { hashTypedData, recoverAddress, type Address, type Hex } from "viem";
import { abis } from "../compartido/abis.ts";
import { dominio, NOMBRES, TIPO_ACCESO } from "../compartido/firmas.ts";
import type { Red } from "./red.ts";

export const LIMITE_ARCHIVO = 25 * 1024 * 1024;

/** Guarda archivos ya cifrados, con su huella por nombre. El servidor nunca ve la llave. */
export class Archivos {
  private readonly carpeta: string;

  constructor(datos: string) {
    this.carpeta = join(datos, "archivos");
    mkdirSync(this.carpeta, { recursive: true });
  }

  private ruta(huella: Hex) {
    if (!/^0x[0-9a-f]{64}$/.test(huella)) throw new Error("Huella inválida");
    return join(this.carpeta, huella.slice(2));
  }

  async guardar(datos: Buffer): Promise<Hex> {
    const huella = `0x${createHash("sha256").update(datos).digest("hex")}` as Hex;
    const final = this.ruta(huella);
    const temporal = `${final}.${process.pid}.${Date.now()}`;
    await writeFile(temporal, datos);
    await rename(temporal, final);
    return huella;
  }

  async leer(huella: Hex): Promise<Buffer> {
    return readFile(this.ruta(huella));
  }

  /** Vuelve a calcular la huella del archivo guardado. Devuelve su tamaño, o null si no está o cambió. */
  async comprobar(huella: Hex): Promise<number | null> {
    try {
      const datos = await this.leer(huella);
      if (`0x${createHash("sha256").update(datos).digest("hex")}` !== huella) return null;
      return (await stat(this.ruta(huella))).size;
    } catch {
      return null;
    }
  }
}

/** Vale para cuentas KriptoNodo (contrato) y para billeteras comunes. */
export async function firmaValida(red: Red, quien: Address, huella: Hex, firma: Hex): Promise<boolean> {
  try {
    if (await red.publico.getCode({ address: quien })) {
      const r = await red.publico.readContract({
        address: quien,
        abi: abis.cuenta,
        functionName: "isValidSignature",
        args: [huella, firma],
      });
      return r === "0x1626ba7e";
    }
    return (await recoverAddress({ hash: huella, signature: firma })).toLowerCase() === quien.toLowerCase();
  } catch {
    return false;
  }
}

export async function accesoValido(
  red: Red,
  quien: Address,
  acceso: { accion: string; trato: bigint; tramo: bigint; vence: bigint },
  firma: Hex,
): Promise<boolean> {
  const t = await red.ahora();
  if (acceso.vence < t || acceso.vence > t + 900n) return false;
  const huella = hashTypedData({
    domain: dominio(NOMBRES.acceso, red.cadena.id, red.dir.tratos),
    types: TIPO_ACCESO,
    primaryType: "Acceso",
    message: acceso,
  });
  return firmaValida(red, quien, huella, firma);
}
