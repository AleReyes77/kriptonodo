import type { Address, Hex } from "viem";

export type Tramo = {
  monto: bigint;
  condicion: number;
  estado: number;
  detalle: string;
  archivo: Hex;
  candado: Hex;
  llave: Hex;
};
export type Trato = [
  { cliente: Address; trabajador: Address; creado: bigint; plazo: bigint; estado: number; pendientes: number; titulo: string },
  Tramo[],
];
export type Miembro = {
  quien: Address;
  garantia: bigint;
  retenido: bigint;
  falta: bigint;
  recibido: bigint;
  aportes: number;
  pagadaHasta: number;
  recibio: boolean;
  retirado: boolean;
};
export type Tanda = [
  {
    organiza: Address;
    aporte: bigint;
    periodo: number;
    lugares: number;
    garantias: number;
    blindada: boolean;
    conReputacion: boolean;
    estado: number;
    ronda: number;
    cierre: bigint;
    fondo: bigint;
    nombre: string;
  },
  Miembro[],
];
export type Recompensa = {
  creador: Address;
  numero: bigint;
  vence: bigint;
  ganador: Address;
  fondo: bigint;
  repositorio: string;
  titulo: string;
};
export type Servicio = {
  proveedor: Address;
  operador: Address;
  tarifaHora: bigint;
  descuento: number;
  nivel: number;
  activo: boolean;
  nombre: string;
  detalle: string;
};
export type Oferta = {
  presta: Address;
  monto: bigint;
  cargo: bigint;
  garantia: bigint;
  plazo: number;
  disponibles: number;
  nivel: number;
  nota: string;
};
/** Estado: 0 activo, 1 pagado, 2 vencido y sin saldar, 3 saldado después de vencer. */
export type Prestamo = {
  oferta: bigint;
  presta: Address;
  debe: Address;
  monto: bigint;
  total: bigint;
  garantia: bigint;
  pagado: bigint;
  vence: bigint;
  estado: number;
};
/** El contrato da un día de gracia antes de aceptar que alguien no pagó. */
export const VENCE_CON_GRACIA = (vence: bigint) => Number(vence) + 86_400;
