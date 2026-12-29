import { useEffect, useState } from "react";
import { avisar, estado, useCuenta, useLectura } from "../nucleo/estado.ts";
import { explicar } from "../nucleo/errores.ts";
import { corta, dinero, igual, leerMonto, reloj } from "../nucleo/formato.ts";
import { operar, permiso } from "../nucleo/operar.ts";
import { api, leer, leerTodos } from "../nucleo/red.ts";
import { probar, useIdentidad } from "../nucleo/identidad.ts";
import { costoDe, empezar, nuevaLlave, pausar, sesion, terminar } from "../nucleo/sesion.ts";
import { Accion, Cabecera, CampoMonto, CampoTexto, Cargando, Estado, Interruptor, Lineas, Opciones, Panel, Persona, Riel, Vacio } from "../piezas/piezas.tsx";
import { colorDe, NIVELES } from "./modulos.ts";
import { Registro } from "./Resumen.tsx";
import type { Servicio } from "./tipos.ts";

export function PorSegundo({ resto }: { resto: string }) {
  const viva = sesion.usar((s) => s.viva);
  // Salir de esta pantalla es dejar de usar: se cierra la cuenta en ese momento.
  useEffect(() => () => void terminar("Saliste de la pantalla"), []);
  if (viva) return <EnCurso />;
  return resto === "publicar" ? <Publicar /> : <Lista />;
}

const porMinuto = (tarifaHora: bigint) => dinero(tarifaHora / 60n, tarifaHora / 60n < 10_000n);

function Lista() {
  const c = useCuenta()!;
  const ultima = sesion.usar((s) => s.ultima);
  const { datos } = useLectura("servicios", () => leerTodos<Servicio>("segundos", "totalServicios", "verServicio"));
  return (
    <div style={colorDe("--m-segundos")}>
      <Cabecera
        titulo="Pago por segundo"
        acciones={
          <a className="boton claro" href="#/app/por-segundo/publicar">
            Publicar un servicio
          </a>
        }
      >
        Pones un tope y pagas solo el tiempo que de verdad usas. El flujo se corta en cuanto cierras o escondes la pestaña, y lo que sobra vuelve
        a tu cuenta.
      </Cabecera>
      {ultima && (
        <Panel titulo="Última sesión" className="cierre">
          <div className="pares" role="status">
            <div className="formulario">
              <div>
                <p className="numero">{dinero(ultima.cobrado, true)}</p>
                <p className="nota">por {reloj(ultima.segundos)} de {ultima.nombre}</p>
              </div>
              <Riel grueso partes={[{ monto: ultima.cobrado, estado: "pagado" }, { monto: ultima.vuelto, estado: "devuelto" }]} />
            </div>
            <Lineas datos={[["Motivo del cierre", ultima.motivo], ["Volvió a tu cuenta", dinero(ultima.vuelto, true)]]} />
          </div>
        </Panel>
      )}
      {!datos ? <Cargando /> : datos.length === 0 && <Vacio titulo="Nadie ha publicado un servicio todavía" />}
      <div className="columna">
        {datos?.map(({ id, v }) => (v.activo || igual(v.proveedor, c.direccion) ? <Tarjeta key={String(id)} id={id} s={v} /> : null))}
        <Registro modulo="segundos" />
      </div>
    </div>
  );
}

function Tarjeta({ id, s }: { id: bigint; s: Servicio }) {
  const c = useCuenta()!;
  const mio = igual(s.proveedor, c.direccion);
  const [tope, setTope] = useState("1");
  const { mia } = useIdentidad(s.nivel);
  const [conRep, setConRep] = useState(false);
  const m = leerMonto(tope);
  const usa = conRep && Boolean(mia);
  const tarifa = usa ? (s.tarifaHora * BigInt(10_000 - s.descuento)) / 10_000n : s.tarifaHora;

  const abrir = async () => {
    if (!m) return avisar("Escribe un tope", true);
    const llave = nuevaLlave();
    const bien = await operar(
      c,
      async () => [
        permiso("segundos", m),
        usa
          ? {
              contrato: "segundos",
              funcion: "abrirConReputacion",
              args: [id, m, llave.address, await probar(s.nivel, await leer<bigint>("segundos", "alcanceDeHoy", [id]), c.direccion)],
            }
          : { contrato: "segundos", funcion: "abrir", args: [id, m, llave.address] },
      ],
      {
        titulo: `Empezar ${s.nombre}`,
        lineas: [
          ["Precio", `${porMinuto(tarifa)} por minuto`],
          ["Tope", dinero(m)],
          ["Dura hasta", reloj(Number((m * 3600n) / tarifa))],
          ...(usa ? [["Demuestras", `${NIVELES[s.nivel]}, sin decir quién eres`] as [string, string]] : []),
        ],
        nota: "Lo que no uses vuelve a tu cuenta al cerrar.",
        boton: "Empezar",
        hecho: "Ya está corriendo",
      },
    );
    if (bien) await empezar(id, s, llave).catch((e) => avisar(explicar(e), true));
  };

  return (
    <article className="panel servicio">
      <div className="formulario">
        <div>
          <h2>{s.nombre}</h2>
          <p className="nota">{s.detalle}</p>
        </div>
        <Lineas
          datos={[
            ["Proveedor", <Persona key="p" d={s.proveedor} />],
            ["Tarifa", `${dinero(s.tarifaHora)} por hora`],
            ["Descuento con reputación", s.descuento ? `${s.descuento / 100}% si demuestras «${NIVELES[s.nivel]}»` : "No ofrece"],
            ["Estado", <Estado key="e" tono={s.activo ? "bien" : "neutro"}>{s.activo ? "Disponible" : "En pausa"}</Estado>],
          ]}
        />
      </div>
      <div className="formulario">
        <div>
          <p className="numero">{porMinuto(tarifa)}</p>
          <p className="nota">por minuto de uso</p>
        </div>
        {mio ? (
          <MiServicio id={id} s={s} />
        ) : (
          <>
            <CampoMonto nombre="Tope de la sesión" valor={tope} poner={setTope} error={m ? null : "Escribe un monto"} />
            {s.descuento > 0 &&
              (mia ? (
                <Interruptor
                  nombre={`Usar mi reputación: ${s.descuento / 100}% menos`}
                  ayuda="Una vez al día. El proveedor sabe que alguien del grupo entró, no quién."
                  valor={conRep}
                  poner={setConRep}
                />
              ) : (
                <p className="nota">
                  Si demuestras «{NIVELES[s.nivel]}» cuesta {s.descuento / 100}% menos. <a href="#/app/reputacion">Ver cómo se consigue</a>
                </p>
              ))}
            <Accion hacer={abrir}>Abrir sesión</Accion>
          </>
        )}
      </div>
    </article>
  );
}

type Vista = { servicio: bigint; usuario: string; segundos: bigint; tarifaHora: bigint; tope: bigint; cerrada: boolean };

function MiServicio({ id, s }: { id: bigint; s: Servicio }) {
  const c = useCuenta()!;
  const { datos } = useLectura(`ventas-${id}`, async () => {
    const x = (await leerTodos<Vista>("segundos", "totalSesiones", "verSesion")).filter(({ v }) => v.servicio === id);
    return {
      abiertas: x.filter(({ v }) => !v.cerrada).length,
      ganado: x.reduce((t, { v }) => t + (v.cerrada ? costoDe(v, Number(v.segundos)) : 0n), 0n),
      veces: x.length,
    };
  });
  return (
    <>
      <p>
        {datos ? `${datos.veces} ${datos.veces === 1 ? "sesión" : "sesiones"}, ${datos.abiertas} en curso. Ganaste ${dinero(datos.ganado, true)}.` : "…"}
      </p>
      <Accion
        className="claro"
        hacer={() =>
          operar(c, [{ contrato: "segundos", funcion: "cambiar", args: [id, !s.activo, s.tarifaHora, s.descuento] }], {
            titulo: s.activo ? "Pausar tu servicio" : "Reanudar tu servicio",
            lineas: [["Servicio", s.nombre]],
            boton: s.activo ? "Pausar" : "Reanudar",
            hecho: s.activo ? "Servicio en pausa" : "Servicio activo",
          })
        }
      >
        {s.activo ? "Pausar" : "Reanudar"}
      </Accion>
    </>
  );
}

type Leccion = { clave: string; nombre: string; texto: string[]; codigo: string; ojo: string; total: number };
const LECCIONES = ["El depósito va primero", "Primero anota, después paga", "Traer un hecho del mundo real", "Siempre una salida"];

/** El contenido solo sale del servidor a cambio del último segundo firmado. */
function useLeccion(id: bigint, n: number, activa: boolean) {
  const [r, setR] = useState<{ n: number; leccion?: Leccion; error?: string } | null>(null);
  useEffect(() => {
    if (!activa || r?.n === n && r.leccion) return;
    let vivo = true;
    const pedir = async (intento: number): Promise<void> => {
      const firma = sesion.ver().viva?.firma;
      if (!vivo || !firma) return;
      try {
        const leccion = await api<Leccion>(`/segundos/${id}/curso/${n}`, undefined, { headers: { "x-latido": firma } });
        if (vivo) setR({ n, leccion });
      } catch (e) {
        // Entre pedir y responder pudo llegar otro segundo firmado: se prueba con el más nuevo.
        if (intento < 4) return new Promise((bien) => setTimeout(() => bien(pedir(intento + 1)), 600));
        if (vivo) setR({ n, error: explicar(e) });
      }
    };
    void pedir(0);
    return () => void (vivo = false);
  }, [id, n, activa]);
  return r;
}

function EnCurso() {
  const v = sesion.usar((s) => s.viva)!;
  const [n, setN] = useState(0);
  const local = estado.usar((e) => e.info?.local);
  const curso = v.servicio === 1n && local === true;
  const corre = v.lista && !v.pausada && !v.escondida;
  const costo = costoDe(v, v.usados);
  const { leccion, error } = useLeccion(v.id, n, curso && v.firma !== null) ?? {};

  return (
    <div className="encurso" style={colorDe("--m-segundos")}>
      <header className="panel medidor">
        <div>
          <h1>{v.nombre}</h1>
          <p role="status">
            <Estado tono={corre ? "bien" : "bajo"}>
              {corre ? "Corriendo" : v.escondida ? "En pausa: no estás mirando" : v.pausada ? "En pausa" : "Esperando conexión: no se cobra"}
            </Estado>
          </p>
        </div>
        <p className="gasto" aria-label={`Llevas ${dinero(costo, true)}`}>
          <span aria-hidden="true">${(Number(costo) / 1e6).toFixed(6)}</span>
          <small>
            {reloj(v.usados)} de {reloj(Number((v.tope * 3600n) / v.tarifaHora))}
          </small>
        </p>
        <div className="acciones">
          <button className="boton claro" onClick={() => pausar(!v.pausada)}>
            {v.pausada ? "Seguir" : "Pausar"}
          </button>
          <Accion hacer={() => terminar()}>Terminar y pagar</Accion>
        </div>
        <i className="tope" style={{ "--p": Math.min(1, Number(costo) / Number(v.tope)) } as React.CSSProperties} aria-hidden="true" />
      </header>

      {error && <p className="fallo">{error}</p>}
      {curso ? (
        <div className={`leccion ${corre ? "" : "quieta"}`}>
          <nav className="panel" aria-label="Lecciones">
            {LECCIONES.map((x, i) => (
              <button key={x} aria-current={i === n ? "step" : undefined} onClick={() => setN(i)}>
                {x}
              </button>
            ))}
          </nav>
          {leccion ? (
            <article className="panel">
              <h2>{leccion.nombre}</h2>
              {leccion.texto.map((x) => (
                <p key={x}>{x}</p>
              ))}
              <pre>{leccion.codigo}</pre>
              <p className="nota">{leccion.ojo}</p>
            </article>
          ) : (
            <Cargando filas={5} />
          )}
        </div>
      ) : (
        <Panel>
          <p>La sesión está abierta. El contador corre mientras tengas esta pantalla a la vista.</p>
        </Panel>
      )}
    </div>
  );
}

function Publicar() {
  const c = useCuenta()!;
  const relevo = estado.usar((e) => e.info!.relevo);
  const [nombre, setNombre] = useState("");
  const [detalle, setDetalle] = useState("");
  const [tarifa, setTarifa] = useState("");
  const [rebaja, setRebaja] = useState("0");
  const [nivel, setNivel] = useState<"0" | "1">("0");
  const m = leerMonto(tarifa);
  const r = Number(rebaja);
  const bien = nombre.trim() && m && r >= 0 && r <= 90;
  return (
    <>
      <Cabecera titulo="Publicar un servicio" volver={["por-segundo", "Pago por segundo"]}>
        Sirve para asesorías, clases, cursos o herramientas en línea. Cobras el tiempo exacto que alguien te use.
      </Cabecera>
      <Panel className="angosto">
      <div className="formulario">
        <CampoTexto nombre="Nombre" valor={nombre} poner={setNombre} maxLength={80} placeholder="Asesoría de contabilidad" />
        <CampoTexto nombre="Qué recibe la persona" valor={detalle} poner={setDetalle} maxLength={300} />
        <div className="pareja">
          <CampoMonto nombre="Precio por hora" valor={tarifa} poner={setTarifa} ayuda={m ? `${porMinuto(m)} por minuto` : undefined} />
          <CampoTexto nombre="Descuento con reputación (%)" valor={rebaja} poner={setRebaja} inputMode="numeric" error={r >= 0 && r <= 90 ? null : "Entre 0 y 90"} />
        </div>
        {r > 0 && (
          <div className="campo">
            <span className="rotulo">Quién recibe el descuento</span>
            <Opciones nombre="Quién recibe el descuento" valor={nivel} poner={setNivel} opciones={[["0", "Quien cumple a tiempo"], ["1", "Quien desarrolla"]]} />
          </div>
        )}
        <Accion
          disabled={!bien}
          hacer={async () => {
            const listo = await operar(c, [{ contrato: "segundos", funcion: "publicar", args: [relevo, nombre.trim(), detalle.trim(), m!, Math.round(r * 100), Number(nivel)] }], {
              titulo: "Publicar tu servicio",
              lineas: [
                ["Servicio", nombre.trim()],
                ["Precio", `${dinero(m!)} por hora`],
                ["Descuento con reputación", r ? `${r}% a quien demuestre «${NIVELES[Number(nivel)]}»` : "Ninguno"],
              ],
              nota: `El servidor de KriptoNodo (${corta(relevo)}) cuenta los segundos firmados y cierra cada sesión. Nunca puede cobrar más de lo que firmó quien te usa.`,
              boton: "Publicar",
              hecho: "Servicio publicado",
            });
            if (listo) location.hash = "#/app/por-segundo";
          }}
        >
          Publicar
        </Accion>
      </div>
      </Panel>
    </>
  );
}
