import type { Address, Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { dominio, NOMBRES, TIPO_LATIDO } from "../../../compartido/firmas.ts";
import type { Servicio } from "../app/tipos.ts";
import { explicar } from "./errores.ts";
import { almacen, avisar, estado, latir } from "./estado.ts";
import { api, dirDe, leer } from "./red.ts";

export type Sesion = {
  id: bigint;
  servicio: bigint;
  nombre: string;
  tarifaHora: bigint;
  tope: bigint;
  /** Segundos realmente usados. No avanza en pausa ni con la pestaña escondida. */
  usados: number;
  pausada: boolean;
  escondida: boolean;
  /** Última firma aceptada: con ella se pide el contenido. */
  firma: Hex | null;
  lista: boolean;
};
export type Cuenta = { nombre: string; segundos: number; cobrado: bigint; vuelto: bigint; motivo: string };

export const sesion = almacen({ viva: null as Sesion | null, ultima: null as Cuenta | null });

/** Llave de un solo uso: solo puede firmar segundos de esta sesión, y nunca más que el tope. */
export const nuevaLlave = () => privateKeyToAccount(generatePrivateKey());
type LlaveCorta = ReturnType<typeof nuevaLlave>;

let llave: LlaveCorta | null = null;
let relojes: ReturnType<typeof setInterval>[] = [];
let ultimaFirma: { segundos: number; firma: Hex } | null = null;
let marca = 0;

const cambiar = (x: Partial<Sesion>) => {
  const v = sesion.ver().viva;
  if (v) sesion.poner({ viva: { ...v, ...x } });
};

export const costoDe = (s: Pick<Sesion, "tarifaHora" | "tope">, segundos: number) => {
  const c = (s.tarifaHora * BigInt(Math.floor(segundos * 1000))) / 3_600_000n;
  return c < s.tope ? c : s.tope;
};

export async function empezar(servicio: bigint, s: Servicio, nueva: LlaveCorta): Promise<void> {
  const total = await leer<bigint>("segundos", "totalSesiones");
  for (let id = total; id > 0n && id > total - 25n; id--) {
    const x = await leer<{ llave: Address; tarifaHora: bigint; tope: bigint }>("segundos", "verSesion", [id]);
    if (x.llave.toLowerCase() !== nueva.address.toLowerCase()) continue;
    llave = nueva;
    ultimaFirma = null;
    marca = performance.now();
    sesion.poner({
      ultima: null,
      viva: { id, servicio, nombre: s.nombre, tarifaHora: x.tarifaHora, tope: x.tope, usados: 0, pausada: false, escondida: document.hidden, firma: null, lista: false },
    });
    relojes = [setInterval(contar, 100), setInterval(() => void mandar(), 2000)];
    document.addEventListener("visibilitychange", alEsconder);
    addEventListener("pagehide", alCerrar);
    await mandar();
    return;
  }
  throw new Error("No se encontró la sesión recién abierta");
}

function contar() {
  const v = sesion.ver().viva;
  const t = performance.now();
  if (v && v.lista && !v.pausada && !v.escondida) cambiar({ usados: v.usados + (t - marca) / 1000 });
  marca = t;
}

const alEsconder = () => {
  contar();
  cambiar({ escondida: document.hidden });
};

export const pausar = (si: boolean) => {
  contar();
  cambiar({ pausada: si });
};

async function firmar(v: Sesion) {
  const segundos = Math.floor(v.usados);
  if (ultimaFirma?.segundos === segundos) return ultimaFirma;
  const firma = await llave!.signTypedData({
    domain: dominio(NOMBRES.segundos, estado.ver().info!.cadena.id, dirDe("segundos")),
    types: TIPO_LATIDO,
    primaryType: "Latido",
    message: { sesion: v.id, segundos: BigInt(segundos) },
  });
  return (ultimaFirma = { segundos, firma });
}

let fallos = 0;
async function mandar() {
  const v = sesion.ver().viva;
  if (!v) return;
  try {
    const l = await firmar(v);
    const r = await api<{ seAcabo: boolean }>(`/segundos/${v.id}/latido`, l);
    fallos = 0;
    if (!sesion.ver().viva?.lista) marca = performance.now();
    cambiar({ firma: l.firma, lista: true });
    if (r.seAcabo) await terminar("Llegaste al tope que pusiste");
  } catch (e) {
    // Sin conexión el contador se detiene: no se paga lo que no se recibe.
    cambiar({ lista: false });
    if (++fallos >= 5) await terminar(explicar(e));
  }
}

function alCerrar() {
  const v = sesion.ver().viva;
  if (!v || !ultimaFirma) return;
  navigator.sendBeacon(`${(import.meta.env.VITE_KRIPTONODO_SERVIDOR as string | undefined) ?? ""}/api/segundos/${v.id}/fin`, JSON.stringify(ultimaFirma));
}

export async function terminar(motivo = "Cerraste la sesión"): Promise<void> {
  const v = sesion.ver().viva;
  if (!v) return;
  relojes.forEach(clearInterval);
  relojes = [];
  fallos = 0;
  document.removeEventListener("visibilitychange", alEsconder);
  removeEventListener("pagehide", alCerrar);
  const l = await firmar(v).catch(() => ultimaFirma);
  sesion.poner({ viva: null });
  if (l) {
    await api(`/segundos/${v.id}/fin`, undefined, { method: "POST", body: JSON.stringify(l), keepalive: true }).catch(() => {});
  }
  llave = null;
  ultimaFirma = null;
  // Lo que vale es lo que quedó en la red, no lo que dice esta pantalla.
  for (let i = 0; i < 12; i++) {
    const x = await leer<{ cerrada: boolean; segundos: bigint; tarifaHora: bigint; tope: bigint }>("segundos", "verSesion", [v.id]).catch(() => null);
    if (x?.cerrada) {
      const segundos = Number(x.segundos);
      const cobrado = await leer<bigint>("segundos", "costo", [x.tarifaHora, x.segundos, x.tope]);
      sesion.poner({ ultima: { nombre: v.nombre, segundos, cobrado, vuelto: x.tope - cobrado, motivo } });
      latir();
      return;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  avisar("La sesión se está cerrando. El vuelto llega solo a tu cuenta.");
}
