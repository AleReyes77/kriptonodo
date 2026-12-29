import { estado, avisar, latir } from "./estado.ts";
import { enviar, type Cuenta, type Paso } from "./cuenta.ts";
import { explicar } from "./errores.ts";
import { dirDe, type Contrato } from "./red.ts";

type Pedido = { titulo: string; lineas: [string, string][]; boton: string; nota?: string };

/** Muestra en palabras lo que se va a firmar y espera la decisión. */
export function confirmar(p: Pedido): Promise<boolean> {
  return new Promise((bien) => {
    const cerrar = (v: boolean) => {
      estado.poner({ hoja: null });
      bien(v);
    };
    estado.poner({ hoja: { ...p, si: () => cerrar(true), no: () => cerrar(false) } });
  });
}

/** Confirma, firma, envía y avisa. Devuelve true solo si quedó hecho en la red. */
export async function operar(c: Cuenta, pasos: Paso[] | (() => Promise<Paso[]>), p: Pedido & { hecho: string }): Promise<boolean> {
  if (!(await confirmar(p))) return false;
  return cumplir(async () => {
    await enviar(c, typeof pasos === "function" ? await pasos() : pasos);
  }, p.hecho);
}

/** Corre algo que puede fallar y convierte el resultado en un aviso claro. */
export async function cumplir(f: () => Promise<unknown>, hecho?: string): Promise<boolean> {
  try {
    await f();
    if (hecho) avisar(hecho);
    return true;
  } catch (e) {
    avisar(explicar(e), true);
    return false;
  } finally {
    latir();
  }
}

/** Permiso por el monto exacto: los contratos nunca quedan con acceso abierto a tu saldo. */
export const permiso = (contrato: Contrato, monto: bigint): Paso => ({
  contrato: "dolar",
  funcion: "approve",
  args: [dirDe(contrato), monto],
});
