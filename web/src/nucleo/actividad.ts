import type { Hex } from "viem";
import { useLectura } from "./estado.ts";
import { dinero } from "./formato.ts";
import { api, type Contrato } from "./red.ts";

export type Suceso = {
  n: number;
  modulo: Contrato;
  evento: string;
  datos: Record<string, unknown>;
  quienes: string[];
  bloque: string;
  hash: Hex;
  t: number;
};
export type ModuloConFondos = "tratos" | "tandas" | "vales" | "recompensas" | "segundos" | "credito";
export type Fondos = Record<ModuloConFondos, string>;
export type Punto = Fondos & { t: number };
export type Actividad = { bloque: string; total: number; sucesos: Suceso[]; fondos: Fondos; serie: Punto[] };

export function useActividad(filtro: { quien?: string; modulo?: Contrato; id?: bigint } = {}, cada = 5000) {
  const q = new URLSearchParams(Object.entries(filtro).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])));
  return useLectura(`actividad?${q}`, () => api<Actividad>(`/actividad?${q}`), cada);
}

type Lectura = { texto: string; monto?: bigint; signo?: "entra" | "sale" };
const monto = (v: unknown) => (v === undefined ? undefined : BigInt(v as string));

/** Lo que pasó, en palabras. `entra` es dinero que queda bajo contrato; `sale`, dinero que se entrega. */
export function contar(s: Pick<Suceso, "modulo" | "evento" | "datos">): Lectura {
  const d = s.datos as Record<string, string>;
  const n = Number(d.tramo ?? 0) + 1;
  const ronda = Number(d.ronda ?? 0) + 1;
  const casos: Record<string, () => Lectura> = {
    TratoPropuesto: () => ({ texto: `Escrow ${d.id} depositado`, monto: monto(d.monto), signo: "entra" }),
    TratoAceptado: () => ({ texto: `Escrow ${d.id} aceptado` }),
    TratoCancelado: () => ({ texto: `Escrow ${d.id} cancelado` }),
    ArchivoDepositado: () => ({ texto: `Archivo cifrado registrado en el escrow ${d.id}` }),
    TramoPagado: () => ({ texto: `Tramo ${n} del escrow ${d.id} liberado`, monto: monto(d.monto), signo: "sale" }),
    LlaveEntregada: () => ({ texto: `Llave del archivo entregada en el escrow ${d.id}` }),
    TramoDevuelto: () => ({ texto: `Tramo ${n} del escrow ${d.id} devuelto`, monto: monto(d.monto), signo: "sale" }),
    BolsaCargada: () => ({ texto: "Bolsa sin conexión cargada", monto: monto(d.monto), signo: "entra" }),
    RetiroPedido: () => ({ texto: "Retiro de bolsa solicitado", monto: monto(d.monto) }),
    RetiroHecho: () => ({ texto: "Retiro de bolsa completado", monto: monto(d.monto), signo: "sale" }),
    ValeCobrado: () => ({ texto: d.nota ? `Vale liquidado: ${d.nota}` : "Vale liquidado", monto: monto(d.monto), signo: "sale" }),
    ValeSinFondos: () => ({ texto: "Vale sin fondos suficientes", monto: monto(d.falto) }),
    ValeAnulado: () => ({ texto: `Vale ${d.numero} anulado` }),
    DeudaPagada: () => ({ texto: "Deuda de vales pagada", monto: monto(d.monto) }),
    ServicioPublicado: () => ({ texto: `Servicio publicado: ${d.nombre}` }),
    ServicioCambiado: () => ({ texto: `Servicio ${d.id} actualizado` }),
    SesionAbierta: () => ({ texto: `Sesión ${d.id} abierta con tope`, monto: monto(d.tope), signo: "entra" }),
    CierrePedido: () => ({ texto: `Cierre de la sesión ${d.id} solicitado` }),
    SesionCerrada: () => ({ texto: `Sesión ${d.id} cerrada tras ${d.segundos} s`, monto: monto(d.cobrado), signo: "sale" }),
    RecompensaCreada: () => ({ texto: `Recompensa ${d.id} publicada para ${d.repositorio} #${d.numero}` }),
    RecompensaSumada: () => ({ texto: `Fondos depositados en la recompensa ${d.id}`, monto: monto(d.monto), signo: "entra" }),
    RecompensaPagada: () => ({ texto: `Recompensa ${d.id} pagada`, monto: monto(d.monto), signo: "sale" }),
    AporteDevuelto: () => ({ texto: `Aporte devuelto de la recompensa ${d.id}`, monto: monto(d.monto), signo: "sale" }),
    EntroAlGrupo: () => ({ texto: "Alta anónima en un grupo de reputación" }),
    SalioDelGrupo: () => ({ texto: "Baja de un grupo de reputación" }),
    PruebaAceptada: () => ({ texto: "Prueba de conocimiento cero aceptada" }),
    SitioRegistrado: () => ({ texto: `Sitio registrado: ${d.nombre}` }),
    VersionPublicada: () => ({ texto: `Versión ${d.version} del sitio ${d.id} publicada` }),
    OrigenCambiado: () => ({ texto: `Dominio ${d.origen} ${d.permitido ? "autorizado" : "retirado"}` }),
    SitioDetenido: () => ({ texto: d.detenido ? `Sitio ${d.id} detenido` : `Sitio ${d.id} reanudado` }),
    OfertaPublicada: () => ({ texto: `Oferta de crédito ${d.id} para ${d.cupos} ${Number(d.cupos) === 1 ? "persona" : "personas"}`, monto: BigInt(d.monto) * BigInt(d.cupos), signo: "entra" }),
    OfertaRetirada: () => ({ texto: `Oferta de crédito ${d.id} retirada`, monto: monto(d.devuelto), signo: "sale" }),
    PrestamoEntregado: () => ({ texto: `Préstamo ${d.id} entregado con reputación`, monto: monto(d.monto), signo: "sale" }),
    Abono: () => ({ texto: `Pago al préstamo ${d.id}`, monto: monto(d.monto) }),
    PrestamoPagado: () => ({ texto: `Préstamo ${d.id} pagado ${d.aTiempo ? "a tiempo" : "tarde"}` }),
    PrestamoVencido: () => ({ texto: `Préstamo ${d.id} vencido sin pagar`, monto: monto(d.falta) }),
    RecursoPublicado: () => ({ texto: `Acceso publicado: ${d.nombre}` }),
    RecursoCambiado: () => ({ texto: `Acceso ${d.id} ${d.activo ? "actualizado" : "en pausa"}` }),
    PaseEntregado: () => ({ texto: `Pase entregado para el acceso ${d.id}` }),
    CuentaCreada: () => ({ texto: "Cuenta inteligente creada" }),
    TandaCreada: () => ({ texto: `Tanda creada: ${d.nombre}` }),
    Entro: () => ({ texto: `Ingreso a la tanda ${d.id}, lugar ${d.lugar}` }),
    Salio: () => ({ texto: `Salida de la tanda ${d.id}` }),
    Empezo: () => ({ texto: `Tanda ${d.id} iniciada` }),
    Aporto: () => ({ texto: `Aporte de la ronda ${ronda} en la tanda ${d.id}` }),
    Fallo: () => ({ texto: d.cubierto ? `Cuota de la ronda ${ronda} cubierta con garantía` : `Cuota de la ronda ${ronda} sin pagar` }),
    Recibio: () => ({ texto: `Ronda ${ronda} de la tanda ${d.id} entregada`, monto: monto(d.entregado), signo: "sale" }),
    Compensado: () => ({ texto: `Compensación en la tanda ${d.id}`, monto: monto(d.monto), signo: "sale" }),
    Termino: () => ({ texto: `Tanda ${d.id} terminada` }),
  };
  return casos[s.evento]?.() ?? { texto: s.evento };
}

/** A dónde ir para ver aquello de lo que habla el suceso. */
export function rutaDe(s: Suceso): string | undefined {
  const id = s.datos.id;
  if (s.modulo === "tratos") return `escrow/${id}`;
  if (s.modulo === "tandas") return `tandas/${id}`;
  if (s.modulo === "recompensas") return "recompensas";
  if (s.modulo === "segundos") return "por-segundo";
  if (s.modulo === "credito") return "credito";
  if (s.modulo === "accesos") return "accesos";
  if (s.modulo === "reputacion") return "reputacion";
  if (s.modulo === "sello") return "integridad";
  return undefined;
}

export const montoDe = (l: Lectura) => (l.monto === undefined ? "" : dinero(l.monto));
