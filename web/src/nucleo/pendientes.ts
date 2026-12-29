// Lo que un usuario tiene en KriptoNodo y lo que le toca hacer, leído directo de los contratos.
import { VENCE_CON_GRACIA, type Oferta, type Prestamo, type Recompensa, type Tanda, type Trato } from "../app/tipos.ts";
import { PULL_REQUEST, API, ARCHIVO } from "../../../compartido/condiciones.ts";
import type { Parte } from "../piezas/piezas.tsx";
import { useCuenta, useLectura } from "./estado.ts";
import { cuando, dinero, igual } from "./formato.ts";
import { ahora, leer, leerTodos } from "./red.ts";
import { vales } from "./vales.ts";

export type Pendiente = { clave: string; ruta: string; color: string; que: string; de: string };
export type Posicion = {
  clave: string;
  ruta: string;
  contrato: "tratos" | "tandas" | "recompensas" | "credito";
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
  const [tratos, tandas, recompensas, ofertas, prestamos] = await Promise.all([
    leerTodos<Trato>("tratos", "total", "ver"),
    leerTodos<Tanda>("tandas", "total", "ver"),
    leerTodos<Recompensa>("recompensas", "total", "ver"),
    leerTodos<Oferta>("credito", "totalOfertas", "verOferta"),
    leerTodos<Prestamo>("credito", "totalPrestamos", "verPrestamo"),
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
  for (const { id, v } of ofertas) {
    const queda = v.monto * BigInt(v.disponibles);
    if (queda === 0n || (yo && !igual(v.presta, yo))) continue;
    lista.push({
      clave: `o${id}`,
      ruta: "credito",
      contrato: "credito",
      titulo: v.nota || "Oferta de crédito",
      con: [v.presta],
      partes: [{ monto: queda, estado: "bajo" }],
      total: queda,
      mio: yo ? queda : 0n,
      estado: v.disponibles === 1 ? "Queda 1 préstamo" : `Quedan ${v.disponibles} préstamos`,
      abierta: true,
    });
  }
  for (const { id, v } of prestamos) {
    const debo = igual(v.debe, yo);
    if (yo && !debo && !igual(v.presta, yo)) continue;
    const activo = v.estado === 0;
    const vencible = activo && ahora() > VENCE_CON_GRACIA(v.vence);
    lista.push({
      clave: `c${id}`,
      ruta: "credito",
      contrato: "credito",
      titulo: `Préstamo de ${dinero(v.monto)}`,
      con: yo ? [debo ? v.presta : v.debe] : [v.presta, v.debe],
      partes: [
        { monto: v.pagado, estado: "pagado" },
        { monto: v.total - v.pagado, estado: "bajo" },
      ],
      total: v.total,
      mio: debo ? v.garantia : 0n,
      estado: ["En plazo", "Pagado", "Vencido", "Saldado"][v.estado],
      abierta: activo || v.estado === 2,
      vence: activo ? v.vence : undefined,
      toca: debo && v.estado === 2 ? "Pagar lo que falta" : debo && activo ? `Pagar ${cuando(v.vence)}` : vencible && yo ? "Marcar que no pagó" : undefined,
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
  const [enTandas, enCredito] = useLectura(`por-retirar-${c?.id}`, () =>
    Promise.all((["tandas", "credito"] as const).map((m) => leer<bigint>(m, "porRetirar", [c!.direccion]))),
  ).datos ?? [0n, 0n];
  if (!c) return [];
  const colores = { tratos: "--m-tratos", tandas: "--m-tandas", recompensas: "--m-recompensas", credito: "--m-credito" };
  return [
    ...(datos ?? []).filter((p) => p.toca).map((p) => ({ clave: p.clave, ruta: p.ruta, color: colores[p.contrato], que: p.toca!, de: p.titulo })),
    ...(enTandas > 0n ? [{ clave: "retiro", ruta: "tandas", color: "--m-tandas", que: "Retirar lo pendiente", de: "Tandas" }] : []),
    ...(enCredito > 0n ? [{ clave: "retiro-credito", ruta: "credito", color: "--m-credito", que: "Retirar lo pendiente", de: "Crédito" }] : []),
    ...lista
      .filter((g) => g.lado === "recibido" && igual(g.vale.para, c.direccion) && g.estado === "sin-fondos")
      .map((g) => ({ clave: g.id, ruta: "sin-conexion", color: "--m-vales", que: "Cobrar lo que haya", de: g.vale.nota || "Vale sin fondos" })),
  ];
}
