import { Check, Shield } from "lucide-react";
import { useState } from "react";
import { estado, useCuenta, useLectura } from "../nucleo/estado.ts";
import { cuando, dinero, duracion, igual, leerMonto, nombreDe } from "../nucleo/formato.ts";
import { probar, useIdentidad } from "../nucleo/identidad.ts";
import { cumplir, operar, permiso } from "../nucleo/operar.ts";
import { useActividad } from "../nucleo/actividad.ts";
import { usePosiciones } from "../nucleo/pendientes.ts";
import { ahora, api, leer } from "../nucleo/red.ts";
import { Accion, Cabecera, Campo, CampoMonto, CampoTexto, Cargando, Estado, Interruptor, Lineas, Panel, Persona, Riel, Vacio } from "../piezas/piezas.tsx";
import { colorDe } from "./modulos.ts";
import { Posiciones, Registro } from "./Resumen.tsx";
import type { Miembro, Tanda } from "./tipos.ts";

const ESTADOS = ["Juntando gente", "En marcha", "Terminada", "Deshecha"];

export function Tandas({ resto }: { resto: string }) {
  if (resto === "nueva") return <Nueva />;
  if (/^\d+$/.test(resto)) return <Detalle id={BigInt(resto)} />;
  return <Lista />;
}

function Lista() {
  const c = useCuenta()!;
  const { datos: todas } = usePosiciones();
  const { datos: mias } = usePosiciones(c.direccion);
  const pendiente = useLectura(`por-retirar-${c.id}`, () => leer<bigint>("tandas", "porRetirar", [c.direccion])).datos ?? 0n;
  const dentro = mias?.filter((p) => p.contrato === "tandas") ?? [];
  const otras = todas?.filter((p) => p.contrato === "tandas" && !dentro.some((d) => d.clave === p.clave));
  return (
    <>
      <Cabecera
        titulo="Tandas"
        acciones={
          <a className="boton" href="#/app/tandas/nueva">
            Organizar una tanda
          </a>
        }
      >
        Tanda, cuchubal, susu o natillera: todos aportan y cada ronda recibe uno. Los fondos los guarda el contrato, las reglas no se pueden
        cambiar y nadie se puede ir con el dinero.
      </Cabecera>
      {pendiente > 0n && (
        <div className="franja">
          <p>Hay {dinero(pendiente)} que no se pudo enviar a tu cuenta.</p>
          <Accion hacer={() => operar(c, [{ contrato: "tandas", funcion: "retirarPendiente", args: [] }], { titulo: "Retirar lo pendiente", lineas: [["Recibes", dinero(pendiente)]], boton: "Retirar", hecho: "Dinero retirado" })}>
            Retirar
          </Accion>
        </div>
      )}
      <div className="columna">
        {dentro.length > 0 && (
          <Panel titulo="Tus tandas">
            <Posiciones lista={dentro} propias />
          </Panel>
        )}
        <Panel titulo={dentro.length ? "Otras tandas" : "Todas las tandas"}>
          {!otras ? <Cargando /> : otras.length ? <Posiciones lista={otras} propias={false} /> : <Vacio titulo="No hay otras tandas" />}
        </Panel>
      </div>
    </>
  );
}

const fecha = new Intl.DateTimeFormat("es", { day: "numeric", month: "short" });

/** Quién ha puesto en cada ronda. Es el libro de cuentas de la tanda, a la vista de todos. */
function Matriz({ id, t, ms, yo }: { id: bigint; t: Tanda[0]; ms: Miembro[]; yo: string }) {
  const { datos } = useActividad({ modulo: "tandas", id });
  const fallos = new Set(datos?.sucesos.filter((s) => s.evento === "Fallo").map((s) => `${String(s.datos.quien).toLowerCase()}-${s.datos.ronda}`));
  const rondas = Array.from({ length: t.lugares }, (_, r) => r);
  const cierra = (r: number) => (t.estado === 1 ? fecha.format((Number(t.cierre) + (r - t.ronda) * t.periodo) * 1000) : "");
  const celda = (m: Miembro, k: number, r: number) => {
    const recibe = k === r ? " recibe" : "";
    if (fallos.has(`${m.quien.toLowerCase()}-${r}`)) return ["cubierta" + recibe, "Cubierta con su garantía", <Shield key="s" aria-hidden="true" />] as const;
    if (t.estado === 2 || (t.estado === 1 && r < Math.max(t.ronda, m.pagadaHasta))) return ["si" + recibe, "Pagada", <Check key="c" aria-hidden="true" />] as const;
    if (t.estado === 1 && r === t.ronda && !m.retirado) return (m.retenido >= t.aporte ? ["si" + recibe, "Apartada", <Check key="c" aria-hidden="true" />] : ["debe" + recibe, "Falta pagar", null]) as readonly [string, string, React.ReactNode];
    return [recibe, "Por venir", null] as const;
  };
  return (
    <>
      <div className="tabla" tabIndex={0} role="region" aria-label="Aportes por ronda">
        <table className="matriz">
          <thead>
            <tr>
              <th>Persona</th>
              {rondas.map((r) => (
                <th key={r} className={t.estado === 1 && r === t.ronda ? "hoy" : ""}>
                  {r + 1}
                  {" "}
                  <br />
                  {cierra(r)}
                </th>
              ))}
              <th className="der">Garantía</th>
              <th className="der">Recibió</th>
            </tr>
          </thead>
          <tbody>
            {ms.map((m, k) => (
              <tr key={m.quien}>
                <td>
                  {igual(m.quien, yo) ? <strong><Persona d={m.quien} /></strong> : <Persona d={m.quien} />}
                </td>
                {rondas.map((r) => {
                  const [clase, texto, icono] = celda(m, k, r);
                  return (
                    <td key={r}>
                      <span className={`celda ${clase}`} role="img" aria-label={`Ronda ${r + 1}: ${texto}${k === r ? ", recibe" : ""}`} title={texto}>
                        {icono}
                      </span>
                    </td>
                  );
                })}
                <td className="der">{dinero(m.garantia)}</td>
                <td className="der">{m.recibio ? dinero(m.recibido) : m.retirado ? "Fuera" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="clave">
        <span><i className="celda si" /> Pagada</span>
        <span><i className="celda debe" /> Falta pagar</span>
        <span><i className="celda cubierta" /> Cubierta con garantía</span>
        <span><i className="celda recibe" /> Recibe esa ronda</span>
      </p>
    </>
  );
}

function Detalle({ id }: { id: bigint }) {
  const c = useCuenta()!;
  const local = estado.usar((e) => e.info?.local);
  const { mia } = useIdentidad(0);
  const { datos, error } = useLectura(`tanda-${id}`, () => leer<Tanda>("tandas", "ver", [id]), 2500);
  if (error && !datos) return <p className="fallo">{error}</p>;
  if (!datos) return <Cargando filas={6} />;
  const [t, ms] = datos;
  if (BigInt(t.organiza) === 0n) return <Vacio titulo="Esa tanda no existe" />;
  const i = ms.findIndex((m) => igual(m.quien, c.direccion));
  const yo = ms[i];
  const garantia = t.aporte * BigInt(t.garantias);
  const debo = yo && t.estado === 1 && !yo.retirado && yo.pagadaHasta <= t.ronda && yo.retenido < t.aporte;
  const vencida = t.estado === 1 && Number(t.cierre) < ahora();
  const faltan = ms.filter((m) => !m.retirado && m.pagadaHasta <= t.ronda && m.retenido < t.aporte);
  const expuesto = t.aporte * BigInt(Math.max(0, t.lugares - 1 - t.garantias));

  const entrar = () =>
    operar(
      c,
      async () => [
        permiso("tandas", garantia),
        t.conReputacion
          ? { contrato: "tandas", funcion: "entrarConReputacion", args: [id, await probar(0, await leer<bigint>("tandas", "alcanceDe", [id]), c.direccion)] }
          : { contrato: "tandas", funcion: "entrar", args: [id] },
      ],
      {
        titulo: `Entrar a ${t.nombre}`,
        lineas: [
          ["Aportas", `${dinero(t.aporte)} ${duracion(t.periodo)}`],
          ["Tu lugar", `Recibes en la ronda ${ms.length + 1}`],
          ["Dejas en garantía", garantia ? dinero(garantia) : "Nada"],
        ],
        nota: "La garantía vuelve al final. Si te atrasas, de ahí se cubre tu cuota.",
        boton: garantia ? `Dejar ${dinero(garantia)} y entrar` : "Entrar",
        hecho: "Ya estás en la tanda",
      },
    );

  return (
    <div style={colorDe("--m-tandas")}>
      <Cabecera titulo={t.nombre} volver={["tandas", "Tandas"]} acciones={<Estado tono={t.estado === 1 ? "bajo" : t.estado === 2 ? "bien" : t.estado === 0 ? "marca" : "neutro"}>{ESTADOS[t.estado]}</Estado>}>
        La organiza <Persona d={t.organiza} />
        {t.estado === 1 && `. La ronda ${t.ronda + 1} cierra ${cuando(t.cierre)}`}.
      </Cabecera>
      <div className="rejilla">
        <div className="columna">
          {ms.length > 0 && (
            <Panel titulo="Aportes por ronda">
              <Matriz id={id} t={t} ms={ms} yo={c.direccion} />
            </Panel>
          )}
          <Registro modulo="tandas" id={id} />
        </div>
        <Panel titulo="Cada ronda entrega" className="fijo">
        <div className="formulario">
          <p className="numero">{dinero(t.aporte * BigInt(t.lugares))}</p>
          <Riel grueso partes={Array.from({ length: t.lugares }, (_, r) => ({ monto: 1n, estado: t.estado === 2 || (t.estado === 1 && r < t.ronda) ? "pagado" : "bajo" }))} />
          {t.estado === 0 && !yo && (
            <>
              <p>
                {t.lugares - ms.length === 1 ? "Queda 1 lugar" : `Quedan ${t.lugares - ms.length} lugares`}. Empieza sola cuando se llena.
              </p>
              {t.conReputacion && !mia ? (
                <p className="nota">
                  Esta tanda pide demostrar buena reputación. <a href="#/app/reputacion">Ver qué te falta</a>
                </p>
              ) : (
                <Accion hacer={entrar}>Tomar el lugar {ms.length + 1}</Accion>
              )}
            </>
          )}
          {t.estado === 0 && yo && (
            <>
              <p>
                Estás dentro, en el lugar {i + 1}. Faltan {t.lugares - ms.length}.
              </p>
              <Accion className="claro" hacer={() => operar(c, [{ contrato: "tandas", funcion: "salir", args: [id] }], { titulo: "Salir de la tanda", lineas: [["Vuelve a tu cuenta", dinero(yo.garantia)]], boton: "Salir", hecho: "Saliste de la tanda" })}>
                Salir y recuperar mi garantía
              </Accion>
            </>
          )}
          {local && t.estado === 0 && (
            <Accion className="claro" hacer={() => cumplir(() => api("/practica/invitar", { tanda: id }), "Los vecinos van a ocupar los lugares libres")}>
              Invitar a los vecinos de práctica
            </Accion>
          )}
          {t.estado === 1 && !vencida && debo && (
            <Accion hacer={() => operar(c, [permiso("tandas", t.aporte), { contrato: "tandas", funcion: "aportar", args: [id] }], { titulo: `Aportar a ${t.nombre}`, lineas: [["Aportas", dinero(t.aporte)], ["Recibe esta ronda", nombreDe(ms[t.ronda].quien)]], boton: `Aportar ${dinero(t.aporte)}`, hecho: "Aporte recibido" })}>
              Aportar {dinero(t.aporte)}
            </Accion>
          )}
          {t.estado === 1 && !vencida && yo && !debo && !yo.retirado && (
            <p>
              Ya pusiste lo de esta ronda.{" "}
              {faltan.length > 0 && `Falta ${faltan.map((m) => nombreDe(m.quien)).join(", ")}. `}
              Si alguien no paga a tiempo, responde su garantía.
            </p>
          )}
          {vencida && (
            <>
              <p>La ronda venció. Al cerrarla se entrega el fondo y responden las garantías de quien no pagó.</p>
              <Accion hacer={() => operar(c, [{ contrato: "tandas", funcion: "cerrarRonda", args: [id] }], { titulo: "Cerrar la ronda", lineas: [["Recibe", nombreDe(ms[t.ronda].quien)]], boton: "Cerrar ronda", hecho: "Ronda cerrada" })}>
                Cerrar la ronda
              </Accion>
            </>
          )}
          <Lineas
            datos={[
              ["Aporte", `${dinero(t.aporte)} ${duracion(t.periodo)}`],
              ["Garantía por persona", garantia ? dinero(garantia) : "Ninguna"],
              ["Si alguien cobra y se va", t.blindada || expuesto === 0n ? "No se pierde nada" : `El grupo podría perder hasta ${dinero(expuesto)}`],
              ...(yo ? ([["Has recibido", dinero(yo.recibido)]] as [string, string][]) : []),
              ...(yo && yo.retenido > 0n ? ([["Apartado para tus cuotas", dinero(yo.retenido)]] as [string, string][]) : []),
            ]}
          />
          {t.blindada && <p className="nota">Es una tanda blindada: a quien cobra temprano se le aparta lo que todavía debe aportar, y de ahí salen sus cuotas.</p>}
        </div>
        </Panel>
      </div>
    </div>
  );
}

const PERIODOS = [
  [86_400, "cada día"],
  [604_800, "cada semana"],
  [1_209_600, "cada dos semanas"],
  [2_592_000, "cada mes"],
] as const;

function Nueva() {
  const c = useCuenta()!;
  const [nombre, setNombre] = useState("");
  const [aporte, setAporte] = useState("");
  const [lugares, setLugares] = useState("5");
  const [periodo, setPeriodo] = useState(604_800);
  const [garantias, setGarantias] = useState("1");
  const [blindada, setBlindada] = useState(true);
  const [conRep, setConRep] = useState(false);
  const m = leerMonto(aporte);
  const n = Number(lugares);
  const g = Number(garantias);
  const errN = Number.isInteger(n) && n >= 2 && n <= 24 ? null : "Entre 2 y 24 personas";
  const errG = Number.isInteger(g) && g >= 0 && g < n ? null : `Entre 0 y ${Math.max(0, n - 1)}`;
  const bien = nombre.trim() && m && !errN && !errG;
  return (
    <>
      <Cabecera titulo="Organizar una tanda" volver={["tandas", "Tandas"]}>
        Las reglas se fijan al crearla. Después nadie las puede cambiar, tampoco quien la organiza.
      </Cabecera>
      <Panel className="angosto">
      <div className="formulario">
        <CampoTexto nombre="Nombre" valor={nombre} poner={setNombre} maxLength={80} placeholder="Tanda de las primas" />
        <div className="terna">
          <CampoMonto nombre="Cada quien aporta" valor={aporte} poner={setAporte} />
          <Campo nombre="Cada cuánto">
            {(id) => (
              <select id={id} value={periodo} onChange={(e) => setPeriodo(Number(e.target.value))}>
                {PERIODOS.map(([v, t]) => (
                  <option key={v} value={v}>
                    {t}
                  </option>
                ))}
              </select>
            )}
          </Campo>
          <CampoTexto nombre="Personas" valor={lugares} poner={setLugares} inputMode="numeric" error={errN} />
        </div>
        <CampoTexto nombre="Cuotas en garantía" valor={garantias} poner={setGarantias} inputMode="numeric" error={errG} ayuda="Lo que cada quien deja al entrar por si se atrasa. Vuelve al final." />
        <Interruptor nombre="Blindar la tanda" ayuda="A quien cobra temprano se le aparta lo que todavía debe. Recibe menos de golpe, pero nadie puede perder." valor={blindada} poner={setBlindada} />
        <Interruptor nombre="Pedir buena reputación" ayuda="Solo entra quien demuestre que cumple, sin decir quién es ni entregar documentos." valor={conRep} poner={setConRep} />
        {bien && (
          <p className="nota">
            Cada ronda reparte {dinero(m! * BigInt(n))}. {blindada || g === n - 1 ? "Nadie puede perder dinero aunque alguien se vaya." : `Si quien cobra primero se va, el grupo podría perder hasta ${dinero(m! * BigInt(n - 1 - g))}.`}
          </p>
        )}
        <Accion
          disabled={!bien}
          hacer={async () => {
            const listo = await operar(c, [{ contrato: "tandas", funcion: "crear", args: [nombre.trim(), m!, n, periodo, g, blindada, conRep] }], {
              titulo: "Crear la tanda",
              lineas: [
                ["Nombre", nombre.trim()],
                ["Aporte", `${dinero(m!)} ${duracion(periodo)}`],
                ["Personas", String(n)],
                ["Garantía", g ? dinero(m! * BigInt(g)) : "Ninguna"],
              ],
              nota: "Las reglas quedan fijas: ni tú las puedes cambiar después.",
              boton: "Crear",
              hecho: "Tanda creada. Entra tú también para tomar un lugar.",
            });
            if (listo) location.hash = `#/app/tandas/${await leer<bigint>("tandas", "total")}`;
          }}
        >
          Crear tanda
        </Accion>
      </div>
      </Panel>
    </>
  );
}
