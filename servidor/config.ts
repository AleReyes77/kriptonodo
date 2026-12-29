import type { Address, Hex } from "viem";

const e = process.env;
const lista = (t?: string) => (t ?? "").split(",").map((x) => x.trim()).filter(Boolean);

/** Sin KRIPTONODO_RPC todo corre dentro de este mismo proceso, con dinero de mentira. */
export const config = {
  puerto: Number(e.KRIPTONODO_PUERTO || 5610),
  anfitrion: e.KRIPTONODO_ANFITRION || "127.0.0.1",
  rpc: e.KRIPTONODO_RPC || undefined,
  cadena: Number(e.KRIPTONODO_CADENA || 84532),
  direcciones: e.KRIPTONODO_DIRECCIONES || "despliegues/84532.json",
  llaveRelevo: (e.KRIPTONODO_LLAVE_RELEVO || undefined) as Hex | undefined,
  llavesTestigo: lista(e.KRIPTONODO_LLAVES_TESTIGO) as Hex[],
  /** Otros servidores de KriptoNodo que verifican por su cuenta y firman aparte. */
  testigos: lista(e.KRIPTONODO_TESTIGOS),
  github: e.KRIPTONODO_GITHUB_TOKEN || undefined,
  sitio: BigInt(e.KRIPTONODO_SITIO || 1),
  origenes: lista(e.KRIPTONODO_ORIGENES),
  datos: e.KRIPTONODO_DATOS || "data",
  /** Solo si hay un proxy propio delante que escribe X-Forwarded-For. */
  proxy: e.KRIPTONODO_PROXY === "1",
};

export const local = !config.rpc;

export type Persona = { direccion: Address; nombre: string };
