import type { Address, Hex } from "viem";
import { dominioPase, TIPO_PASE } from "../../../compartido/accesos.ts";
import { sha256Hex } from "../../../compartido/condiciones.ts";
import { firmarTipado, type Cuenta } from "./cuenta.ts";
import { estado } from "./estado.ts";
import { ahora, api, dirDe, horaDeLaRed } from "./red.ts";

export type Recurso = { publica: Address; dura: number; nivel: number; activo: boolean; contenido: Hex; nombre: string; detalle: string };

/** La firma vale diez minutos y se guarda solo en memoria, para no pedirla en cada consulta. */
const firmas = new Map<string, { vence: number; cabezas: Record<string, string> }>();

async function firmar(c: Cuenta, id: bigint): Promise<Record<string, string>> {
  const { genesis, cadena } = estado.ver().info!;
  const clave = `${genesis}-${c.direccion}-${id}`;
  const ya = firmas.get(clave);
  if (ya && ya.vence > ahora() + 30) return ya.cabezas;
  const vence = (await horaDeLaRed()) + 600;
  const firma = await firmarTipado(c, dominioPase(cadena.id, dirDe("accesos")), TIPO_PASE, "Pase", { recurso: id, cuenta: c.direccion, vence: BigInt(vence) });
  const cabezas = { "x-cuenta": c.direccion, "x-vence": String(vence), "x-firma": firma };
  firmas.set(clave, { vence, cabezas });
  return cabezas;
}

export async function subirContenido(c: Cuenta, id: bigint, datos: Uint8Array, nombre: string): Promise<void> {
  await api(`/accesos/${id}/contenido`, undefined, {
    method: "PUT",
    headers: { ...(await firmar(c, id)), "x-nombre": encodeURIComponent(nombre), "content-type": "application/octet-stream" },
    body: datos as BodyInit,
  });
}

/** Baja el contenido y comprueba aquí mismo que es el que dice el contrato. */
export async function bajarContenido(c: Cuenta, id: bigint, r: Recurso): Promise<{ nombre: string; datos: Uint8Array }> {
  const x = await api<Response>(`/accesos/${id}/contenido`, undefined, { headers: await firmar(c, id) });
  const datos = new Uint8Array(await x.arrayBuffer());
  if (`0x${(await sha256Hex(datos)).replace(/^0x/, "")}` !== r.contenido) throw new Error("Lo que llegó no es lo que registró su autor. No se muestra.");
  return { nombre: decodeURIComponent(x.headers.get("x-nombre") ?? "contenido"), datos };
}

export async function usarLector<T>(c: Cuenta, id: bigint, dato: string): Promise<T> {
  return api<T>(`/accesos/${id}/lector`, undefined, {
    method: "POST",
    headers: { ...(await firmar(c, id)), "content-type": "application/json" },
    body: JSON.stringify({ dato }),
  });
}
