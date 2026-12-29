import { createPublicClient, defineChain, http, type Abi, type Address, type Chain, type Hex, type PublicClient } from "viem";
import { abis } from "../../../compartido/abis.ts";
import { LOTE } from "../../../compartido/rpc.ts";
import { estado, latir } from "./estado.ts";

export type Contrato = Exclude<keyof typeof abis, "errores" | "cuenta">;
export type Info = {
  local: boolean;
  /** La moneda de esta red es la de prueba y se puede pedir. */
  grifo: boolean;
  cadena: { id: number; nombre: string };
  explorador?: string;
  direcciones: Record<Contrato, Address>;
  desdeBloque: string;
  genesis: Hex;
  desfase: number;
  sitio: string;
  relevo: Address;
  testigos: number;
  personas: { nombre: string; direccion: Address }[];
  clon?: number;
};

/** Dónde vive el servidor de KriptoNodo. Por defecto, en la misma dirección que la página. */
const SERVIDOR = (import.meta.env.VITE_KRIPTONODO_SERVIDOR as string | undefined) ?? "";

export class ErrorDeKriptoNodo extends Error {
  readonly contrato?: { nombre: string; datos: string[] };
  constructor(texto: string, contrato?: { nombre: string; datos: string[] }) {
    super(texto);
    this.contrato = contrato;
  }
}

export async function api<T = unknown>(ruta: string, cuerpo?: unknown, mas: RequestInit = {}): Promise<T> {
  if (estado.ver().corte) throw new ErrorDeKriptoNodo("Estás sin señal");
  let r: Response;
  try {
    r = await fetch(`${SERVIDOR}/api${ruta}`, {
      ...(cuerpo === undefined
        ? {}
        : {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(cuerpo, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
          }),
      ...mas,
    });
  } catch {
    throw new ErrorDeKriptoNodo("No hay conexión con el servidor de KriptoNodo");
  }
  if (!r.headers.get("content-type")?.includes("json")) {
    if (r.ok) return r as T;
    throw new ErrorDeKriptoNodo("El servidor de KriptoNodo no está en esta dirección");
  }
  const d = (await r.json()) as { error?: string; contrato?: { nombre: string; datos: string[] } };
  if (!r.ok || d.error) throw new ErrorDeKriptoNodo(d.error ?? "Algo falló en el servidor", d.contrato);
  return d as T;
}

let cliente: PublicClient | undefined;
let clienteDe = "";
export let cadena: Chain;

const direccionRpc = () => new URL(`${SERVIDOR}/rpc`, location.href).href;

function preparar(info: Info) {
  if (clienteDe === info.genesis) return;
  cadena = defineChain({
    id: info.cadena.id,
    name: info.cadena.nombre,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [direccionRpc()] } },
  });
  cliente = createPublicClient({ chain: cadena, transport: http(direccionRpc(), { batch: { wait: 8, batchSize: LOTE }, retryCount: 1 }) });
  clienteDe = info.genesis;
}

export function publico(): PublicClient {
  if (estado.ver().corte || !cliente) throw new ErrorDeKriptoNodo("Estás sin señal");
  return cliente;
}

/** Pregunta al servidor en qué red está. Sin conexión usa lo último que supo. */
export async function buscarRed(): Promise<void> {
  try {
    const info = await api<Info>("/red");
    if (!info.direcciones) throw new Error();
    const antes = estado.ver();
    preparar(info);
    localStorage.setItem("kriptonodo-red", JSON.stringify(info));
    const cambio = antes.info?.genesis !== info.genesis || antes.info?.desfase !== info.desfase || antes.conexion !== "si";
    if (cambio) {
      estado.poner({ info, conexion: "si" });
      latir();
    }
  } catch {
    const guardada = localStorage.getItem("kriptonodo-red");
    const info = estado.ver().info ?? (guardada ? (JSON.parse(guardada) as Info) : null);
    if (info) preparar(info);
    if (estado.ver().conexion !== "no" || !estado.ver().info) estado.poner({ info, conexion: "no" });
  }
}

export const leer = <T = any>(contrato: Contrato, funcion: string, args: unknown[] = []): Promise<T> =>
  publico().readContract({
    address: estado.ver().info!.direcciones[contrato],
    abi: abis[contrato] as unknown as Abi,
    functionName: funcion,
    args,
  }) as Promise<T>;

export const dirDe = (contrato: Contrato) => estado.ver().info!.direcciones[contrato];

/** Hora de la red. En la simulada puede ir adelantada. */
export const ahora = () => Math.floor(Date.now() / 1000) + (estado.ver().info?.desfase ?? 0);

/** La hora según el último bloque, para lo que se firma con plazo: el reloj del dispositivo puede estar mal puesto. */
export async function horaDeLaRed(): Promise<number> {
  const bloque = Number((await publico().getBlock()).timestamp);
  // La red simulada solo crea bloques cuando pasa algo, así que el último puede ser viejo.
  return estado.ver().info?.local ? Math.max(bloque, ahora()) : bloque;
}

/** Lee del 1 al `total` de una colección, de lo más nuevo a lo más viejo. */
export async function leerTodos<T>(contrato: Contrato, total: string, ver: string, tope = 60): Promise<{ id: bigint; v: T }[]> {
  const n = await leer<bigint>(contrato, total);
  const ids = Array.from({ length: Math.min(Number(n), tope) }, (_, i) => n - BigInt(i));
  return Promise.all(ids.map(async (id) => ({ id, v: await leer<T>(contrato, ver, [id]) })));
}
