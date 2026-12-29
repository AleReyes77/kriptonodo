import { Bug, Fingerprint, GitPullRequestArrow, HandCoins, KeyRound, ShieldCheck, Timer, UsersRound, WifiOff, type LucideIcon } from "lucide-react";
import type { Contrato } from "../nucleo/red.ts";

export type Modulo = { ruta: string; nombre: string; grupo: "Pagos" | "Reputación" | "Seguridad" | "Comunidad"; contrato: Contrato; color: string; Icono: LucideIcon };

export const MODULOS: Modulo[] = [
  { ruta: "escrow", nombre: "Escrow", grupo: "Pagos", contrato: "tratos", color: "--m-tratos", Icono: GitPullRequestArrow },
  { ruta: "sin-conexion", nombre: "Pagos sin conexión", grupo: "Pagos", contrato: "vales", color: "--m-vales", Icono: WifiOff },
  { ruta: "por-segundo", nombre: "Pago por segundo", grupo: "Pagos", contrato: "segundos", color: "--m-segundos", Icono: Timer },
  { ruta: "integridad", nombre: "Integridad web", grupo: "Seguridad", contrato: "sello", color: "--m-sello", Icono: ShieldCheck },
  { ruta: "reputacion", nombre: "Reputación", grupo: "Reputación", contrato: "reputacion", color: "--m-reputacion", Icono: Fingerprint },
  { ruta: "credito", nombre: "Crédito", grupo: "Reputación", contrato: "credito", color: "--m-credito", Icono: HandCoins },
  { ruta: "accesos", nombre: "Accesos", grupo: "Reputación", contrato: "accesos", color: "--m-accesos", Icono: KeyRound },
  { ruta: "tandas", nombre: "Tandas", grupo: "Comunidad", contrato: "tandas", color: "--m-tandas", Icono: UsersRound },
  { ruta: "recompensas", nombre: "Recompensas", grupo: "Comunidad", contrato: "recompensas", color: "--m-recompensas", Icono: Bug },
];
/** Las dos reputaciones que se pueden demostrar, en el orden del contrato. */
export const NIVELES = ["Cumple a tiempo", "Desarrollo activo"];
export const moduloDe = (c: Contrato) => MODULOS.find((m) => m.contrato === c);
export const colorDe = (v: string) => ({ "--m": `var(${v})` }) as React.CSSProperties;
