import { hashTypedData, type Address, type Hex } from "viem";
import { dominio, NOMBRES } from "./firmas.ts";

/** Pedido de corta duración para abrir algo cuyo pase ya está en el contrato. */
export const TIPO_PASE = {
  Pase: [
    { name: "recurso", type: "uint256" },
    { name: "cuenta", type: "address" },
    { name: "vence", type: "uint256" },
  ],
} as const;
export type Pase = { recurso: bigint; cuenta: Address; vence: bigint };

export const dominioPase = (cadena: number, contrato: Address) => dominio(NOMBRES.accesos, cadena, contrato);
export const huellaPase = (cadena: number, contrato: Address, message: Pase): Hex =>
  hashTypedData({ domain: dominioPase(cadena, contrato), types: TIPO_PASE, primaryType: "Pase", message });

/** Una herramienta no tiene archivo: su huella es la de este texto, «kriptonodo:lector-de-operaciones:1». */
export const LECTOR = "0x75329a3637be5dad0518349c98dfa60c6165c98adc5ceb3ab110f8369eaebd2c" as Hex;

export const LIMITE_RECURSO = 10 * 1024 * 1024;

/** Lo publica el propio servidor, con estos datos, en cada red donde se instala. */
export const FICHA_DEL_LECTOR = [
  1,
  30 * 86_400,
  LECTOR,
  "Lector de operaciones",
  "Pega el hash de una operación, o los datos de una llamada que falló, y mira qué función se llamó, con qué datos y qué respondió cada contrato.",
] as const;
