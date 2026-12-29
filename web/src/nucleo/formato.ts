import { isAddress, type Address } from "viem";
import { estado } from "./estado.ts";
import { ahora } from "./red.ts";

const numero = (min: number, max: number) => new Intl.NumberFormat("es-NI", { minimumFractionDigits: min, maximumFractionDigits: max });
const normal = numero(2, 2);
const fino = numero(2, 6);

/** 12500000 → «$12.50». Los montos chicos muestran más decimales para no aparecer como cero. */
export function dinero(v: bigint, exacto = false): string {
  const n = Number(v) / 1e6;
  return `$${(exacto || (n !== 0 && Math.abs(n) < 0.01) ? fino : normal).format(n)}`;
}

/** Lo que alguien escribe en un campo de dinero, en millonésimas. Devuelve null si no se entiende. */
export function leerMonto(texto: string): bigint | null {
  const t = texto.trim().replace(/^\$/, "").replace(/\s/g, "");
  if (!/^\d{1,9}([.,]\d{1,6})?$/.test(t)) return null;
  const [entero, resto = ""] = t.split(/[.,]/);
  const v = BigInt(entero) * 1_000_000n + BigInt(resto.padEnd(6, "0"));
  return v > 0n ? v : null;
}

export const corta = (d: string) => `${d.slice(0, 6)}…${d.slice(-4)}`;

export function nombreDe(d: string): string {
  const e = estado.ver();
  const mia = e.cuentas.find((c) => c.direccion.toLowerCase() === d.toLowerCase());
  if (mia) return mia.id === e.activa ? "Tú" : mia.nombre;
  if (e.info && e.info.relevo.toLowerCase() === d.toLowerCase()) return "KriptoNodo";
  return e.info?.personas.find((p) => p.direccion.toLowerCase() === d.toLowerCase())?.nombre ?? corta(d);
}

export function buscarPersona(texto: string): Address | null {
  const t = texto.trim();
  if (isAddress(t, { strict: false })) return t;
  const e = estado.ver();
  const p = e.info?.personas.find((x) => x.nombre.toLowerCase() === t.toLowerCase());
  return p?.direccion ?? e.cuentas.find((c) => c.nombre.toLowerCase() === t.toLowerCase())?.direccion ?? null;
}

export const igual = (a?: string, b?: string) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());

const relativo = new Intl.RelativeTimeFormat("es", { numeric: "auto" });
/** «en 3 días», «hace 2 horas». */
/** Algo que ya pasó. El reloj de la red puede ir unos segundos adelante del de este dispositivo. */
export const hace = (segundo: bigint | number) => cuando(Math.min(Number(segundo), ahora() - 1));

export function cuando(segundo: bigint | number): string {
  const d = Number(segundo) - ahora();
  const a = Math.abs(d);
  if (a < 60) return d >= 0 ? "en menos de un minuto" : "hace un momento";
  if (a < 3600) return relativo.format(Math.round(d / 60), "minute");
  if (a < 86_400 * 1.5) return relativo.format(Math.round(d / 3600), "hour");
  if (a < 86_400 * 60) return relativo.format(Math.round(d / 86_400), "day");
  return relativo.format(Math.round(d / 2_592_000), "month");
}

export function duracion(s: number): string {
  if (s % 86_400 === 0) return s === 86_400 ? "cada día" : s === 604_800 ? "cada semana" : `cada ${s / 86_400} días`;
  if (s % 3600 === 0) return s === 3600 ? "cada hora" : `cada ${s / 3600} horas`;
  return `cada ${Math.round(s / 60)} minutos`;
}

export const reloj = (s: number) =>
  `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
