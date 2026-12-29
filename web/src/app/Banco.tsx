import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { estado, useCuenta } from "../nucleo/estado.ts";
import { cumplir } from "../nucleo/operar.ts";
import { api, buscarRed } from "../nucleo/red.ts";
import { Accion, Interruptor } from "../piezas/piezas.tsx";

type Mundo = {
  repos: { nombre: string; prs: { numero: number; titulo: string; aprobado: boolean; fusionado: boolean }[] }[];
  apis: { nombre: string; viva: boolean }[];
  desfase: number;
};

/** Solo en la red simulada: hace de reloj, de GitHub, de servidor en producción y de cliente. */
export function Banco({ abierto, cerrar }: { abierto: boolean; cerrar: () => void }) {
  const c = useCuenta();
  const info = estado.usar((e) => e.info)!;
  const cajon = useRef<HTMLDialogElement>(null);
  const [m, setM] = useState<Mundo | null>(null);
  const mirar = async () => setM(await api<Mundo>("/practica"));

  useEffect(() => {
    if (abierto && !cajon.current?.open) cajon.current?.showModal();
    if (!abierto) return cajon.current?.close();
    void mirar().catch(() => {});
    const r = setInterval(() => void mirar().catch(() => {}), 4000);
    return () => clearInterval(r);
  }, [abierto]);

  const hacer = (f: () => Promise<unknown>, hecho?: string) => () =>
    cumplir(async () => {
      await f();
      await mirar();
      await buscarRed();
    }, hecho);

  return (
    <dialog ref={cajon} className="cajon" aria-labelledby="banco-titulo" onClose={cerrar} onClick={(e) => e.target === cajon.current && cerrar()}>
      {abierto && (
        <>
          <header>
            <h2 id="banco-titulo">Banco de pruebas</h2>
            <button className="icono" aria-label="Cerrar" onClick={cerrar}>
              <X size={20} />
            </button>
          </header>
          <p className="nota">Solo existe en la red local de tu computadora. Aquí provocas lo que en la vida real pasaría en GitHub, en tu servidor o con los días.</p>

          <section>
          <h3>Adelantar el reloj</h3>
          <p className="nota">Vas {info.desfase < 3600 ? "a la hora real" : `${(info.desfase / 86_400).toFixed(1)} días adelante`}.</p>
          <div className="acciones">
            {([[3600, "1 hora"], [86_400, "1 día"], [604_800, "1 semana"]] as const).map(([s, t]) => (
              <Accion key={s} className="claro chico" hacer={hacer(() => api("/practica/tiempo", { segundos: s }), `El reloj avanzó ${t}`)}>
                {t}
              </Accion>
            ))}
          </div>

          </section>
          {c && (
            <section>
              <h3>Que alguien te contrate</h3>
              <Accion className="claro chico" hacer={hacer(() => api("/practica/encargo", { para: c.direccion }), "Rosa te mandó un acuerdo de tres tramos. Míralo en Escrow.")}>
                Pedirle un encargo a Rosa
              </Accion>
            </section>
          )}

          <section>
          <h3>API de práctica</h3>
          {m?.apis.map((a) => (
            <Interruptor key={a.nombre} nombre={`practica://${a.nombre} responde`} valor={a.viva} poner={(viva) => void hacer(() => api("/practica/api", { nombre: a.nombre, viva }))()} />
          ))}

          </section>
          <section>
          <h3>Pull Requests de práctica</h3>
          <ul className="simple">
            {m?.repos.flatMap((r) =>
              r.prs.map((p) => (
                <li key={r.nombre + p.numero}>
                  <span>
                    <strong>{p.numero}</strong> {p.titulo}
                  </span>
                  {p.fusionado ? (
                    <small>Fusionado</small>
                  ) : (
                    <Accion className="claro chico" hacer={hacer(() => api("/practica/pr/mover", { repo: r.nombre, numero: p.numero, que: p.aprobado ? "fusionar" : "aprobar" }))}>
                      {p.aprobado ? "Fusionar" : "Aprobar"}
                    </Accion>
                  )}
                </li>
              )),
            )}
          </ul>
          </section>
        </>
      )}
    </dialog>
  );
}
