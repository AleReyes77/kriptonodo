import { BaseError, decodeErrorResult, isHex, type Hex } from "viem";
import { abis } from "../../../compartido/abis.ts";
import { ErrorDeKriptoNodo } from "./red.ts";

const FIRMA = [
  "",
  "El contrato rechazó la firma: se hizo en una dirección que no es la de KriptoNodo.",
  "El contrato rechazó la firma: el código de la página no es el publicado. Recarga e intenta de nuevo.",
  "El sitio está detenido por seguridad. Tu dinero sigue en tu cuenta.",
  "Esa llave no pertenece a esta cuenta.",
  "La firma llegó con un formato que no se reconoce.",
  "La firma no corresponde a esta operación. Intenta de nuevo.",
];

const TEXTOS: Record<string, string> = {
  ERC20InsufficientBalance: "No te alcanza el saldo para esta operación.",
  ERC20InsufficientAllowance: "Falta el permiso para mover ese monto. Intenta de nuevo.",
  TodaviaNo: "Todavía no se cumple el plazo.",
  TodaviaEnPlazo: "El plazo del trato todavía no vence.",
  OrdenVencida: "Pasó demasiado tiempo entre firmar y enviar. Firma otra vez.",
  EstadoIncorrecto: "Eso ya no se puede hacer en el estado actual.",
  NoTeCorresponde: "Eso le corresponde a la otra parte.",
  DatosInvalidos: "Revisa los datos: hay algo fuera de lo permitido.",
  LlaveIncorrecta: "Esa llave no abre el archivo que subiste.",
  ValeUsado: "Ese vale ya se cobró o se rompió.",
  ValeVencido: "Ese vale ya venció.",
  ValeInvalido: "Ese vale no es válido.",
  FirmaInvalida: "La firma del vale no corresponde a sus datos.",
  SinFondos: "La bolsa de quien firmó no alcanza para pagar este vale completo.",
  SesionYaCerrada: "Esa sesión ya se cerró.",
  YaEstas: "Ya estás en esta tanda.",
  NoEstas: "No estás en esta tanda.",
  YaAportaste: "Ya aportaste en esta ronda.",
  PideReputacion: "Esta tanda pide demostrar buena reputación para entrar.",
  NoCumpleLosRequisitos: "Todavía te falta historial para entrar a este grupo.",
  YaEstaEnElGrupo: "Tu cuenta ya entró a este grupo.",
  PruebaRepetida: "Ya usaste tu reputación para esto. Una persona cuenta una sola vez.",
  PruebaAjena: "Esa prueba la hizo otra cuenta.",
  PruebaInvalida: "La prueba de reputación no pasó la revisión.",
  Semaphore__MerkleTreeRootIsNotPartOfTheGroup: "La prueba no corresponde a este grupo. Intenta de nuevo.",
  OtraIdentidad: "Esta cuenta ya usa otro secreto de reputación. Restaura tu respaldo en este dispositivo para seguir.",
  SinCupos: "Ya no queda nada disponible en esa oferta.",
  DebesOtroPrestamo: "Tienes un préstamo sin pagar. Termínalo antes de pedir otro.",
  ReputacionDeOtraCuenta: "Tu reputación ya pidió crédito con otra cuenta tuya. Usa esa misma cuenta.",
  RecursoEnPausa: "Quien lo publicó dejó de dar pases por ahora.",
  Semaphore__MerkleTreeRootIsExpired: "El grupo cambió mientras se hacía la prueba. Intenta de nuevo.",
  YaTermino: "Eso ya terminó.",
  UltimaLlave: "Es la única llave de la cuenta: agrega otra antes de quitarla.",
  NoEsTuSitio: "Solo quien registró el sitio puede cambiarlo.",
};

export function contratoDe(e: unknown): { nombre: string; datos: string[] } | undefined {
  if (e instanceof ErrorDeKriptoNodo) return e.contrato;
  if (!(e instanceof BaseError)) return;
  let r: { nombre: string; datos: string[] } | undefined;
  e.walk((x) => {
    const o = x as { raw?: unknown; data?: unknown };
    const d = [o.raw, o.data].find((v): v is Hex => typeof v === "string" && isHex(v) && v.length >= 10);
    if (!d) return false;
    try {
      const x2 = decodeErrorResult({ abi: abis.errores, data: d });
      r = { nombre: x2.errorName, datos: (x2.args ?? []).map(String) };
    } catch {
      // no es un error de nuestros contratos
    }
    return false;
  });
  return r;
}

/** Convierte cualquier error en una frase que diga qué pasó. */
export function explicar(e: unknown): string {
  const c = contratoDe(e);
  if (c?.nombre === "FirmaRechazada") return FIRMA[Number(c.datos[0])] || "El contrato rechazó la firma.";
  if (c && TEXTOS[c.nombre]) return TEXTOS[c.nombre];
  if (c) return `El contrato rechazó la operación (${c.nombre}).`;
  if (e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "AbortError")) return "No se firmó nada.";
  if (e instanceof BaseError) {
    if (/User rejected|denied/i.test(e.message)) return "No se firmó nada.";
    return e.shortMessage;
  }
  return e instanceof Error ? e.message : "Algo falló";
}
