// Lo que un usuario tiene en KriptoNodo y lo que le toca hacer, leído directo de los contratos.
import type { Recompensa, Tanda, Trato } from "../app/tipos.ts";
import { PULL_REQUEST, API, ARCHIVO } from "../../../compartido/condiciones.ts";
import type { Parte } from "../piezas/piezas.tsx";
import { useCuenta, useLectura } from "./estado.ts";
import { cuando, igual } from "./formato.ts";
import { leer, leerTodos } from "./red.ts";
import { vales } from "./vales.ts";

export type Pendiente = { clave: string; ruta: string; color: string; que: string; de: string };
export type Posicion = {
  clave: string;
  ruta: string;
  contrato: "tratos" | "tandas" | "recompensas";
  titulo: string;
  con: string[];
  partes: Parte[];
  total: bigint;
  /** Lo que esta cuenta puso y sigue bajo contrato. */
  mio: bigint;
  estado: string;
  abierta: boolean;
  vence?: bigint;
  toca?: string;
};

const PARTE = ["bajo", "pagado", "devuelto"] as const;
const ESTADO_TRATO = ["Por aceptar", "En marcha", "Terminado", "Cancelado"];

/** Todas las posiciones del sistema, o solo las de una persona. */
export async function leerPosiciones(yo?: string): Promise<Posicion[]> {
  const [tratos, tandas, recompensas] = await Promise.all([
    leerTodos<Trato>("tratos", "total", "ver"),
    leerTodos<Tanda>("tandas", "total", "ver"),
    leerTodos<Recompensa>("recompensas", "total", "ver"),
  ]);
  const lista: Posicion[] = [];
  for (const { id, v } of tratos) {
    const [t, tramos] = v;
    const cliente = igual(t.cliente, yo);
    const trabajador = igual(t.trabajador, yo);
    if (yo && !cliente && !trabajador) continue;
    const abierta = t.estado < 2;
    const queda = tramos.reduce((s, x) => s + (x.estado === 0 ? x.monto : 0n), 0n);
    const archivo = trabajador && t.estado === 1 && tramos.some((x) => x.estado === 0 && x.condicion === ARCHIVO);
    const aprobar = cliente && t.estado === 1 && tramos.some((x) => x.estado === 0 && ![PULL_REQUEST, API, ARCHIVO].includes(x.condicion));
    lista.push({
      clave: `t${id}`,
      ruta: `escrow/${id}`,
      contrato: "tratos",
      titulo: t.titulo,
      con: yo ? [cliente ? t.trabajador : t.cliente] : [t.cliente, t.trabajador],
      partes: tramos.map((x) => ({ monto: x.monto, estado: t.estado === 3 && x.estado === 0 ? "devuelto" : PARTE[x.estado] })),
      total: tramos.reduce((s, x) => s + x.monto, 0n),
      mio: cliente && abierta ? queda : 0n,
      estado: ESTADO_TRATO[t.estado],
      abierta,
      vence: t.plazo,
      toca: t.estado === 0 && trabajador ? "Aceptar o rechazar" : archivo ? "Entregar el archivo" : aprobar ? "Revisar y aprobar" : undefined,
    });
  }
  for (const { id, v } of tandas) {
    const [t, ms] = v;
    const i = ms.findIndex((m) => igual(m.quien, yo));
    if (yo && i < 0) continue;
    const m = ms[i];
    const ronda = t.aporte * BigInt(t.lugares);
    const debo = Boolean(m) && t.estado === 1 && !m.retirado && m.pagadaHasta <= t.ronda && m.retenido < t.aporte;
    lista.push({
      clave: `r${id}`,
      ruta: `tandas/${id}`,
      contrato: "tandas",
      titulo: t.nombre,
      con: ms.filter((x) => !igual(x.quien, yo)).map((x) => x.quien),
      partes: Array.from({ length: t.lugares }, (_, r) => ({ monto: ronda, estado: t.estado === 2 || (t.estado === 1 && r < t.ronda) ? "pagado" : "bajo" })),
      total: ronda * BigInt(t.lugares),
      mio: m && t.estado < 2 ? m.garantia + m.retenido : 0n,
      estado: t.estado === 0 ? `${ms.length} de ${t.lugares} lugares` : t.estado === 1 ? `Ronda ${t.ronda + 1} de ${t.lugares}` : t.estado === 2 ? "Terminada" : "Deshecha",
      abierta: t.estado < 2,
      vence: t.estado === 1 ? t.cierre : undefined,
      toca: debo ? `Aportar ${cuando(t.cierre)}` : undefined,
    });
  }
  for (const { id, v } of recompensas) {
    const ganada = BigInt(v.ganador) !== 0n;
    if (yo && !igual(v.creador, yo) && !igual(v.ganador, yo)) continue;
    const abierta = !ganada && v.fondo > 0n;
    lista.push({
      clave: `b${id}`,
      ruta: "recompensas",
      contrato: "recompensas",
      titulo: v.titulo,
      con: ganada ? [v.ganador] : [v.creador],
      partes: [{ monto: v.fondo, estado: ganada ? "pagado" : v.fondo > 0n ? "bajo" : "devuelto" }],
      total: v.fondo,
      mio: abierta && igual(v.creador, yo) ? v.fondo : 0n,
      estado: ganada ? "Pagada" : abierta ? "Abierta" : "Devuelta",
      abierta,
      vence: abierta ? v.vence : undefined,
    });
  }
  return lista;
}

export function usePosiciones(yo?: string) {
  return useLectura(`posiciones-${yo ?? "todas"}`, () => leerPosiciones(yo));
}

export function usePendientes(): Pendiente[] {
  const c = useCuenta();
  const { datos } = usePosiciones(c?.direccion ?? "nadie");
  const lista = vales.usar((v) => v.lista);
  const porRetirar = useLectura(`por-retirar-${c?.id}`, () => leer<bigint>("tandas", "porRetirar", [c!.direccion])).datos ?? 0n;
  if (!c) return [];
  const colores = { tratos: "--m-tratos", tandas: "--m-tandas", recompensas: "--m-recompensas" };
  return [
    ...(datos ?? []).filter((p) => p.toca).map((p) => ({ clave: p.clave, ruta: p.ruta, color: colores[p.contrato], que: p.toca!, de: p.titulo })),
    ...(porRetirar > 0n ? [{ clave: "retiro", ruta: "tandas", color: "--m-tandas", que: "Retirar lo pendiente", de: "Tandas" }] : []),
    ...lista
      .filter((g) => g.lado === "recibido" && igual(g.vale.para, c.direccion) && g.estado === "sin-fondos")
      .map((g) => ({ clave: g.id, ruta: "sin-conexion", color: "--m-vales", que: "Cobrar lo que haya", de: g.vale.nota || "Vale sin fondos" })),
  ];
}
