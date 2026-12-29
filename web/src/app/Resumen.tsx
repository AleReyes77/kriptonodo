import { CalendarClock, CircleUser } from "lucide-react";
import { useState } from "react";
import { contar, montoDe, useActividad, type Suceso } from "../nucleo/actividad.ts";
import { useCuenta, useLectura } from "../nucleo/estado.ts";
import { cuando, dinero, hace, nombreDe } from "../nucleo/formato.ts";
import { usePosiciones, type Posicion } from "../nucleo/pendientes.ts";
import { leer } from "../nucleo/red.ts";
import { Balance, CAPAS, Leyenda } from "../piezas/Grafica.tsx";
import { Avatar, Cargando, Estado, Panel, Riel } from "../piezas/piezas.tsx";
import { colorDe, moduloDe } from "./modulos.ts";

export function Resumen() {
  const c = useCuenta();
  const [tabla, setTabla] = useState(false);
  const { datos: a } = useActividad();
  const { datos: todas } = usePosiciones();
  const { datos: mias } = usePosiciones(c?.direccion ?? "nadie");
  const { datos: mio } = useLectura(`mio-${c?.id}`, async () => {
    if (!c) return null;
    const [saldo, bolsa] = await Promise.all([leer<bigint>("dolar", "balanceOf", [c.direccion]), leer<bigint>("vales", "bolsa", [c.direccion])]);
    return { saldo, bolsa };
  });
  const total = a ? CAPAS.reduce((s, x) => s + BigInt(a.fondos[x.m]), 0n) : 0n;
  const suma = (m: string) => (mias ?? []).filter((p) => p.contrato === m).reduce((s, p) => s + p.mio, 0n);
  const mioEn: Record<string, bigint> = { tratos: suma("tratos"), tandas: suma("tandas"), recompensas: suma("recompensas"), credito: suma("credito"), vales: mio?.bolsa ?? 0n };
  const amarrado = Object.values(mioEn).reduce((s, v) => s + v, 0n);

  const propias = c && mias?.length ? mias : null;
  const lista = (propias ?? todas ?? []).slice().sort((x, y) => Number(Boolean(y.toca)) - Number(Boolean(x.toca)) || Number(y.abierta) - Number(x.abierta));
  const proximas = lista.filter((p) => p.abierta && p.vence).sort((x, y) => Number(x.vence! - y.vence!)).slice(0, 4);

  return (
    <div className="resumen">
      <section className="panel balance">
        <div>
          <h1>
            Balance bajo
            {" "}
            <br />
            contrato
          </h1>
          <p>
            Todo el sistema, últimos 30 días.{" "}
            <button className="enlace" onClick={() => setTabla(!tabla)}>
              {tabla ? "Ver la gráfica" : "Ver como tabla"}
            </button>
          </p>
        </div>
        {a ? <Balance serie={a.serie} fondos={a.fondos} tabla={tabla} /> : <Cargando />}
        <Leyenda />
      </section>

      <div className="cifras">
        <div>
          <span>{c ? "Tu saldo" : "Bajo contrato"}</span>
          <strong>{c ? (mio ? dinero(mio.saldo) : "…") : a ? dinero(total) : "…"}</strong>
          <small>{c ? "Disponible para usar" : "En los nueve módulos"}</small>
        </div>
        <div>
          <span>{c ? "Tuyo bajo contrato" : "Operaciones"}</span>
          <strong>{c ? (mio && mias ? dinero(amarrado) : "…") : a ? a.total.toLocaleString("es-NI") : "…"}</strong>
          <small>{c ? "Vuelve o se paga según las reglas" : `Hasta el bloque ${a?.bloque ?? "…"}`}</small>
        </div>
        {(["tratos", "tandas", "vales", "recompensas"] as const).map((m) => {
          const { Icono, ruta, color } = moduloDe(m)!;
          return (
            <a key={m} href={`#/app/${ruta}`} style={colorDe(color)}>
              <span>
                <Icono aria-hidden="true" />
                {CAPAS.find((x) => x.m === m)!.nombre}
              </span>
              <strong>{a ? dinero(BigInt(a.fondos[m])) : "…"}</strong>
              <small>{c ? `Tuyo: ${dinero(mioEn[m])}` : "En todo el sistema"}</small>
            </a>
          );
        })}
      </div>

      <Panel titulo={propias ? "Tus próximas fechas" : "Próximas fechas"}>
        {!todas ? (
          <Cargando filas={3} />
        ) : proximas.length === 0 ? (
          <p className="nota">Nada por vencer.</p>
        ) : (
          <ul className="agenda">
            {proximas.map((p) => (
              <li key={p.clave}>
                <a href={`#/app/${p.ruta}`}>
                  <CalendarClock aria-hidden="true" />
                  <span>
                    <strong>{p.titulo}</strong>
                    <span className="fichas">
                      {p.con.slice(0, 2).map((d) => (
                        <span key={d}>{nombreDe(d)}</span>
                      ))}
                      {p.con.length > 2 && <span>+{p.con.length - 2}</span>}
                    </span>
                  </span>
                  <span className="der">
                    {cuando(p.vence!)}
                    <small>{dinero(p.partes.find((x) => x.estado === "bajo")?.monto ?? p.total)}</small>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel className="ancho2" titulo={propias ? "Tus posiciones" : "Acuerdos en curso"} lado={<Empezar />}>
        {todas ? <Posiciones lista={lista.slice(0, 8)} propias={Boolean(propias)} /> : <Cargando />}
      </Panel>

      <Panel titulo="Movimientos" lado={<a href="#/app/actividad">Ver todos</a>}>
        {a ? <Movimientos lista={a.sucesos.slice(0, 9)} /> : <Cargando />}
      </Panel>
    </div>
  );
}

const Empezar = () => (
  <span className="acciones">
    <a className="boton chico" href="#/app/escrow/nuevo">
      Nuevo escrow
    </a>
    <a className="boton claro chico" href="#/app/tandas/nueva">
      Nueva tanda
    </a>
  </span>
);

export function Posiciones({ lista, propias }: { lista: Posicion[]; propias: boolean }) {
  return (
    <div className="tabla">
      <table className="plegable">
        <thead>
          <tr>
            <th>Acuerdo</th>
            <th>{propias ? "Con" : "Entre"}</th>
            <th>Liberado</th>
            <th className="der">Monto</th>
            <th>Estado</th>
          </tr>
        </thead>
        <tbody>
          {lista.map((p) => {
            const m = moduloDe(p.contrato)!;
            return (
              <tr key={p.clave} style={colorDe(m.color)} data-ir onClick={() => (location.hash = `#/app/${p.ruta}`)}>
                <td>
                  <span className="pila">
                    <span className="marcado">
                      <m.Icono aria-hidden="true" />
                    </span>
                    <span>
                      <a className="fila" href={`#/app/${p.ruta}`} onClick={(e) => e.stopPropagation()}>
                        {p.titulo}
                      </a>
                      <small>{m.nombre}</small>
                    </span>
                  </span>
                </td>
                <td data-n={propias ? "Con" : "Entre"}>
                  <span className="grupo">
                    {p.con.slice(0, 5).map((d) => (
                      <Avatar key={d} d={d} tam={24} />
                    ))}
                    {p.con.length === 1 && <span>{nombreDe(p.con[0])}</span>}
                  </span>
                </td>
                <td data-n="Liberado">
                  <Riel partes={p.partes} />
                </td>
                <td className="der" data-n="Monto">
                  {dinero(p.total)}
                </td>
                <td data-n="Estado">
                  <Estado tono={p.toca ? "marca" : p.abierta ? "bajo" : p.estado === "Cancelado" || p.estado === "Devuelta" || p.estado === "Deshecha" ? "neutro" : "bien"}>{p.toca ?? p.estado}</Estado>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function Movimientos({ lista }: { lista: Suceso[] }) {
  if (!lista.length) return <p className="nota">Todavía no hay movimientos.</p>;
  return (
    <ul className="movimientos">
      {lista.map((s) => {
        const l = contar(s);
        const m = moduloDe(s.modulo);
        const quien = s.quienes.find((q) => BigInt(q) !== 0n);
        return (
          <li key={s.n}>
            <a href={`#/app/actividad/${s.hash}`} style={colorDe(m?.color ?? "--suave")}>
              {quien ? <Avatar d={quien} tam={34} /> : <span className="marcado">{m ? <m.Icono aria-hidden="true" /> : <CircleUser aria-hidden="true" />}</span>}
              <span>{l.texto}</span>
              <span className="der">
                {montoDe(l)}
                <small>{hace(s.t)}</small>
              </span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

/** Historial de una sola cosa: un trato, una tanda, una recompensa. */
export function Registro({ modulo, id }: { modulo: Suceso["modulo"]; id?: bigint }) {
  const { datos } = useActividad({ modulo, id });
  return <Panel titulo="Registro en la cadena">{datos ? <Movimientos lista={datos.sucesos.slice(0, 14)} /> : <Cargando filas={3} />}</Panel>;
}
