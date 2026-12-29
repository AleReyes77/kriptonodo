import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Info } from "./red.ts";
import type { Cuenta } from "./cuenta.ts";
import type { Guardia } from "./guardia.ts";

export function almacen<T extends object>(inicial: T) {
  let actual = inicial;
  const oyentes = new Set<() => void>();
  const escuchar = (f: () => void) => {
    oyentes.add(f);
    return () => void oyentes.delete(f);
  };
  return {
    ver: () => actual,
    poner(cambio: Partial<T>) {
      actual = { ...actual, ...cambio };
      for (const f of oyentes) f();
    },
    usar: <S>(elegir: (v: T) => S): S => useSyncExternalStore(escuchar, () => elegir(actual)),
  };
}

export type Hoja = {
  titulo: string;
  lineas: [string, string][];
  boton: string;
  nota?: string;
  si: () => void;
  no: () => void;
};

export const estado = almacen({
  info: null as Info | null,
  conexion: "buscando" as "buscando" | "si" | "no",
  /** Corte de prueba: la aplicación se comporta como si no hubiera internet. */
  corte: false,
  cuentas: [] as Cuenta[],
  activa: null as string | null,
  cargadas: false,
  guardia: { tipo: "revisando" } as Guardia,
  hoja: null as Hoja | null,
  avisos: [] as { id: number; texto: string; malo: boolean }[],
  /** Sube con cada cambio en la red para que las pantallas vuelvan a leer. */
  pulso: 0,
});

let siguiente = 1;
export function avisar(texto: string, malo = false) {
  const id = siguiente++;
  estado.poner({ avisos: [...estado.ver().avisos.slice(-2), { id, texto, malo }] });
  setTimeout(() => estado.poner({ avisos: estado.ver().avisos.filter((a) => a.id !== id) }), malo ? 8000 : 4500);
}

export const latir = () => estado.poner({ pulso: estado.ver().pulso + 1 });

export const useCuenta = (): Cuenta | null =>
  estado.usar((e) => e.cuentas.find((c) => c.id === e.activa) ?? null);

export const useEnLinea = () => estado.usar((e) => e.conexion === "si" && !e.corte);

/** Lee algo de la red, y lo vuelve a leer cuando algo cambia, cada cierto tiempo o al volver a la pestaña. */
export function useLectura<T>(clave: string, leer: () => Promise<T>, cada = 5000) {
  const pulso = estado.usar((e) => e.pulso);
  const enLinea = useEnLinea();
  const [r, setR] = useState<{ clave: string; datos?: T; error?: string }>({ clave });
  const ultima = useRef(leer);
  ultima.current = leer;

  useEffect(() => {
    if (!enLinea) return;
    let vivo = true;
    const una = async () => {
      if (document.hidden) return;
      try {
        const datos = await ultima.current();
        if (vivo) setR({ clave, datos });
      } catch (e) {
        if (vivo) setR((x) => ({ clave, datos: x.clave === clave ? x.datos : undefined, error: (e as Error).message }));
      }
    };
    void una();
    const reloj = setInterval(una, cada);
    document.addEventListener("visibilitychange", una);
    return () => {
      vivo = false;
      clearInterval(reloj);
      document.removeEventListener("visibilitychange", una);
    };
  }, [clave, cada, pulso, enLinea]);

  const mia = r.clave === clave ? r : { clave };
  return { datos: mia.datos as T | undefined, error: mia.error as string | undefined };
}
