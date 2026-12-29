// Herramienta para quien programa: dice en palabras del contrato qué hizo una operación o por qué falló una llamada.
import { decodeErrorResult, decodeEventLog, decodeFunctionData, size, slice, type Abi, type AbiParameter, type Address, type Hex } from "viem";
import { abis } from "../compartido/abis.ts";
import type { Contrato, Red } from "./red.ts";

export type Dato = { nombre: string; tipo: string; valor: unknown };
export type Llamada = { contrato: string; direccion?: Address; funcion: string; datos: Dato[]; dentro?: Llamada[] };
export type Lectura =
  | {
      clase: "operacion";
      bien: boolean;
      bloque: bigint;
      hora: bigint;
      de: Address;
      gas: bigint;
      llamada: Llamada;
      eventos: { contrato: string; evento: string; datos: Dato[] }[];
    }
  | { clase: "llamada"; llamada: Llamada }
  | { clase: "error"; error: string; datos: Dato[] };

type Pieza = { type: string; name?: string; inputs?: readonly AbiParameter[] };
const NOMBRES = Object.keys(abis).filter((k) => k !== "errores") as (Contrato | "cuenta")[];

const emparejar = (abi: unknown, clase: string, nombre: string, valores: unknown): Dato[] => {
  const lista = Array.isArray(valores) ? valores : Object.values((valores ?? {}) as object);
  const pieza = (abi as Pieza[]).find((p) => p.type === clase && p.name === nombre && (p.inputs?.length ?? 0) === lista.length);
  return lista.map((valor, i) => ({ nombre: pieza?.inputs?.[i]?.name || `dato ${i + 1}`, tipo: pieza?.inputs?.[i]?.type ?? "", valor }));
};

const desconocida = (direccion: Address | undefined, datos: Hex): Llamada => ({
  contrato: "Fuera de KriptoNodo",
  direccion,
  funcion: size(datos) >= 4 ? slice(datos, 0, 4) : "envío simple",
  datos: datos === "0x" ? [] : [{ nombre: "datos", tipo: "bytes", valor: datos }],
});

export class Lector {
  private readonly red: Red;
  private readonly nombres: Map<string, Contrato>;

  constructor(red: Red) {
    this.red = red;
    this.nombres = new Map((NOMBRES.filter((n) => n !== "cuenta") as Contrato[]).map((n) => [red.dir[n].toLowerCase(), n]));
  }

  async leer(dato: Hex): Promise<Lectura> {
    if (size(dato) === 32) return this.operacion(dato);
    if (size(dato) < 4) throw new Error("Pega el hash de una operación, o los datos de una llamada o de un error");
    try {
      const e = decodeErrorResult({ abi: abis.errores as Abi, data: dato });
      return { clase: "error", error: e.errorName, datos: emparejar(abis.errores, "error", e.errorName, e.args ?? []) };
    } catch {
      const llamada = this.llamada(undefined, dato);
      if (llamada.contrato === "Fuera de KriptoNodo") throw new Error("Esos datos no son de ningún contrato de KriptoNodo");
      return { clase: "llamada", llamada };
    }
  }

  private async operacion(hash: Hex): Promise<Lectura> {
    const [tx, recibo] = await Promise.all([
      this.red.publico.getTransaction({ hash }),
      this.red.publico.getTransactionReceipt({ hash }),
    ]).catch(() => {
      throw new Error("Esa operación no está en esta red");
    });
    const { timestamp } = await this.red.publico.getBlock({ blockNumber: recibo.blockNumber });
    return {
      clase: "operacion",
      bien: recibo.status === "success",
      bloque: recibo.blockNumber,
      hora: timestamp,
      de: tx.from,
      gas: recibo.gasUsed,
      llamada: this.llamada(tx.to ?? undefined, tx.input),
      eventos: recibo.logs.map((l) => {
        const contrato = this.nombres.get(l.address.toLowerCase());
        for (const n of contrato ? [contrato] : (["cuenta"] as const)) {
          try {
            const e = decodeEventLog({ abi: abis[n] as Abi, data: l.data, topics: l.topics }) as { eventName: string; args?: unknown };
            return { contrato: contrato ?? "cuenta", evento: e.eventName, datos: emparejar(abis[n], "event", e.eventName, e.args) };
          } catch {
            // no es un evento de este contrato
          }
        }
        return { contrato: contrato ?? "Fuera de KriptoNodo", evento: l.topics[0] ?? "sin nombre", datos: [{ nombre: "datos", tipo: "bytes", valor: l.data }] };
      }),
    };
  }

  /** Una cuenta KriptoNodo agrupa varias llamadas en una: se abren también las de adentro. */
  private llamada(a: Address | undefined, datos: Hex): Llamada {
    const suyo = a && this.nombres.get(a.toLowerCase());
    for (const n of suyo ? [suyo] : NOMBRES) {
      try {
        const f = decodeFunctionData({ abi: abis[n] as Abi, data: datos });
        const args = (f.args ?? []) as unknown[];
        if (n === "cuenta" && f.functionName === "ejecutar") {
          const dentro = args[0] as { destino: Address; datos: Hex }[];
          const resto = emparejar(abis.cuenta, "function", "ejecutar", args).slice(1);
          return { contrato: n, direccion: a, funcion: "ejecutar", datos: resto, dentro: dentro.map((x) => this.llamada(x.destino, x.datos)) };
        }
        return { contrato: n, direccion: a, funcion: f.functionName, datos: emparejar(abis[n], "function", f.functionName, args) };
      } catch {
        // no es una función de este contrato
      }
    }
    return desconocida(a, datos);
  }
}
