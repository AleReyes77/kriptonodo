import { useEffect, useState } from "react";
import { LECTOR, LIMITE_RECURSO } from "../../../compartido/accesos.ts";
import { sha256Hex } from "../../../compartido/condiciones.ts";
import { bajarContenido, subirContenido, usarLector, type Recurso } from "../nucleo/accesos.ts";
import type { Cuenta } from "../nucleo/cuenta.ts";
import { avisar, useCuenta, useLectura } from "../nucleo/estado.ts";
import { cuando, igual } from "../nucleo/formato.ts";
import { probar, useIdentidad } from "../nucleo/identidad.ts";
import { cumplir, operar } from "../nucleo/operar.ts";
import { ahora, api, leer, leerTodos } from "../nucleo/red.ts";
import { Accion, Cabecera, Campo, CampoTexto, Cargando, Dato, Estado, Lineas, Opciones, Panel, Persona, Vacio } from "../piezas/piezas.tsx";
import { colorDe, NIVELES } from "./modulos.ts";
import { Registro } from "./Resumen.tsx";

const DIA = 86_400;
type Oferta = { id: bigint; v: Recurso; hasta: bigint; clase: "lector" | "archivo"; listo: boolean };

export function Accesos({ resto }: { resto: string }) {
  if (resto === "publicar") return <Publicar />;
  return /^\d+$/.test(resto) ? <Abierto id={BigInt(resto)} /> : <Lista />;
}

function useRecursos(c: Cuenta) {
  return useLectura(`accesos-${c.id}`, async (): Promise<Oferta[]> => {
    const [todos, { lista }] = await Promise.all([
      leerTodos<Recurso>("accesos", "total", "ver"),
      api<{ lista: { id: string; clase: "lector" | "archivo"; listo: boolean }[] }>("/accesos"),
    ]);
    const estados = new Map(lista.map((x) => [x.id, x]));
    return Promise.all(
      todos.map(async ({ id, v }) => {
        const x = estados.get(String(id));
        return { id, v, hasta: await leer<bigint>("accesos", "hasta", [id, c.direccion]), clase: x?.clase ?? "archivo", listo: x?.listo ?? false };
      }),
    );
  });
}

function Lista() {
  const c = useCuenta()!;
  const { datos } = useRecursos(c);
  const [cumple, programa] = [useIdentidad(0).mia, useIdentidad(1).mia];
  const visibles = datos?.filter((x) => (x.v.activo && x.listo) || igual(x.v.publica, c.direccion) || x.hasta > BigInt(ahora()));
  return (
    <div style={colorDe("--m-accesos")}>
      <Cabecera
        titulo="Accesos"
        acciones={
          <a className="boton claro" href="#/app/accesos/publicar">
            Publicar contenido
          </a>
        }
      >
        Contenido y herramientas que se abren con tu reputación. Sin tarjeta, sin correo y sin documentos: basta con demostrar que perteneces al
        grupo.
      </Cabecera>
      {!visibles ? (
        <Cargando filas={6} />
      ) : (
        <div className="rejilla">
          <div className="columna">
            {visibles.length === 0 && <Vacio titulo="Todavía no hay nada publicado" />}
            {visibles.map((x) => (
              <Tarjeta key={String(x.id)} x={x} identidad={x.v.nivel === 0 ? cumple : programa} />
            ))}
          </div>
          <div className="columna">
            <Panel titulo="Qué se sabe de ti al entrar">
              <Lineas
                datos={[
                  ["Que una cuenta entró", "Público"],
                  ["Cuál miembro del grupo eres", "Nadie lo sabe"],
                  ["Tu historial y tu saldo", "No se muestran"],
                  ["Pases por persona", "Uno en cada periodo"],
                ]}
              />
              <p className="nota separado">Entra desde una cuenta nueva y nadie podrá relacionarla con la de tu historial.</p>
            </Panel>
            <Registro modulo="accesos" />
          </div>
        </div>
      )}
    </div>
  );
}

const dura = (s: number) => (s % DIA ? `${Math.round(s / 3600)} horas` : s === DIA ? "1 día" : `${s / DIA} días`);

function Tarjeta({ x: { id, v, hasta, listo }, identidad }: { x: Oferta; identidad: string | null }) {
  const c = useCuenta()!;
  const mio = igual(v.publica, c.direccion);
  const vigente = hasta > BigInt(ahora());
  const [archivo, setArchivo] = useState<File | null>(null);
  const entrar = async () => {
    const bien = await operar(
      c,
      async () => [{ contrato: "accesos", funcion: "entrar", args: [id, await probar(v.nivel, await leer<bigint>("accesos", "alcanceDe", [id]), c.direccion)] }],
      {
        titulo: `Entrar a «${v.nombre}»`,
        lineas: [
          ["Demuestras", NIVELES[v.nivel]],
          ["No se revela", "Quién eres, tu historial ni tu saldo"],
          ["El pase dura", dura(v.dura)],
          ["Cuesta", "Nada"],
        ],
        nota: igual(identidad ?? "", c.direccion) ? "Estás usando la misma cuenta de tu historial. Si no quieres que se relacionen, entra desde otra cuenta tuya." : undefined,
        boton: "Demostrar y entrar",
        hecho: "Ya tienes tu pase",
      },
    );
    if (bien) location.hash = `#/app/accesos/${id}`;
  };
  return (
    <article className="panel servicio">
      <div className="formulario">
        <div>
          <h2>{v.nombre}</h2>
          <p className="nota">{v.detalle}</p>
        </div>
        <Lineas
          datos={[
            ["Publica", <Persona key="p" d={v.publica} />],
            ["Huella del contenido", <Dato key="h" valor={v.contenido} />],
          ]}
        />
      </div>
      <div className="formulario">
        <Lineas
          datos={[
            ["Demuestras", NIVELES[v.nivel]],
            ["El pase dura", dura(v.dura)],
            ["Estado", <Estado key="e" tono={vigente ? "bien" : v.activo && listo ? "bajo" : "neutro"}>{vigente ? `Tu pase vence ${cuando(hasta)}` : !listo ? "Falta el contenido" : v.activo ? "Disponible" : "En pausa"}</Estado>],
          ]}
        />
        {mio && !listo ? (
          <>
            <CampoArchivo archivo={archivo} poner={setArchivo} />
            <Accion disabled={!archivo} hacer={() => cumplir(async () => subirContenido(c, id, new Uint8Array(await archivo!.arrayBuffer()), archivo!.name), "Contenido guardado")}>
              Subir el contenido
            </Accion>
          </>
        ) : vigente || mio ? (
          <div className="acciones">
            <a className="boton" href={`#/app/accesos/${id}`}>
              Abrir
            </a>
            {mio && (
              <Accion
                className="claro"
                hacer={() =>
                  operar(c, [{ contrato: "accesos", funcion: "cambiar", args: [id, !v.activo, v.contenido] }], {
                    titulo: v.activo ? "Dejar de dar pases" : "Volver a dar pases",
                    lineas: [["Contenido", v.nombre]],
                    nota: v.activo ? "Quien ya entró conserva su pase hasta que venza." : undefined,
                    boton: v.activo ? "Pausar" : "Reanudar",
                    hecho: v.activo ? "En pausa" : "Otra vez disponible",
                  })
                }
              >
                {v.activo ? "Pausar" : "Reanudar"}
              </Accion>
            )}
          </div>
        ) : identidad ? (
          <Accion hacer={entrar}>Demostrar y entrar</Accion>
        ) : (
          <>
            <p className="nota">Todavía no estás en el grupo «{NIVELES[v.nivel]}».</p>
            <a className="boton claro" href="#/app/reputacion">
              Ver cómo se consigue
            </a>
          </>
        )}
      </div>
    </article>
  );
}

function CampoArchivo({ archivo, poner }: { archivo: File | null; poner: (f: File | null) => void }) {
  return (
    <Campo nombre="Archivo, hasta 10 MB" error={archivo && archivo.size > LIMITE_RECURSO ? "Pesa más de 10 MB" : null}>
      {(id, d) => <input id={id} aria-describedby={d} type="file" onChange={(e) => poner(e.target.files?.[0] ?? null)} />}
    </Campo>
  );
}

// ——— Lo que hay del otro lado ———

function Abierto({ id }: { id: bigint }) {
  const c = useCuenta()!;
  const { datos: v } = useLectura(`acceso-${id}`, () => leer<Recurso>("accesos", "ver", [id]));
  const { datos: puede } = useLectura(`puede-${id}-${c.id}`, () => leer<boolean>("accesos", "puede", [id, c.direccion]));
  if (!v || puede === undefined) return <Cargando filas={6} />;
  return (
    <div style={colorDe("--m-accesos")}>
      <Cabecera titulo={v.nombre || "Ese acceso no existe"} volver={["accesos", "Accesos"]}>
        {v.detalle}
      </Cabecera>
      {!puede ? (
        <Vacio titulo="Tu cuenta no tiene un pase vigente">
          <p className="nota">Los pases vencen. Vuelve a demostrar tu reputación para abrirlo otra vez.</p>
          <a className="boton" href="#/app/accesos">
            Ver los accesos
          </a>
        </Vacio>
      ) : v.contenido === LECTOR ? (
        <Lector key={c.id} id={id} />
      ) : (
        <Contenido key={c.id} id={id} v={v} />
      )}
    </div>
  );
}

const TEXTO = /\.(md|txt|csv|json|ts|tsx|js|sol|py|rs|html|css)$/i;

function Contenido({ id, v }: { id: bigint; v: Recurso }) {
  const c = useCuenta()!;
  const [x, setX] = useState<{ nombre: string; datos: Uint8Array } | null>(null);
  const enlace = useEnlace(x);
  if (!x)
    return (
      <Panel className="angosto">
        <div className="formulario">
          <p>Tu pase está vigente. Firma con tu cuenta para que el servidor te entregue el contenido: la firma dura diez minutos y no mueve dinero.</p>
          <Accion hacer={() => cumplir(async () => setX(await bajarContenido(c, id, v)))}>Firmar y abrir</Accion>
        </div>
      </Panel>
    );
  return (
    <div className="rejilla">
      <Panel className="lectura">{TEXTO.test(x.nombre) ? <Texto texto={new TextDecoder().decode(x.datos)} /> : <p>Este contenido es un archivo. Descárgalo para abrirlo.</p>}</Panel>
      <Panel titulo="Archivo">
        <div className="formulario">
          <Lineas
            datos={[
              ["Nombre", x.nombre],
              ["Tamaño", `${(x.datos.length / 1024).toFixed(1)} KB`],
              ["Publica", <Persona key="p" d={v.publica} />],
              ["Huella", <Estado key="h" tono="bien">Igual a la del contrato</Estado>],
            ]}
          />
          <a className="boton claro" href={enlace} download={x.nombre}>
            Descargar
          </a>
        </div>
      </Panel>
    </div>
  );
}

function useEnlace(x: { datos: Uint8Array } | null) {
  const [enlace, setEnlace] = useState<string>();
  useEffect(() => {
    if (!x) return;
    const u = URL.createObjectURL(new Blob([x.datos as BlobPart], { type: "application/octet-stream" }));
    setEnlace(u);
    return () => URL.revokeObjectURL(u);
  }, [x]);
  return enlace;
}

/** Muestra títulos, listas, párrafos y código. Lo que no reconoce sale como texto: nunca se interpreta como página. */
function Texto({ texto }: { texto: string }) {
  const partes = texto.replaceAll("\r\n", "\n").split(/^```.*$/m);
  return partes.map((parte, i) =>
    i % 2 ? (
      <pre key={i}>{parte.trim()}</pre>
    ) : (
      parte.split(/\n{2,}/).map((x, j) => {
        const t = x.trim();
        if (!t) return null;
        const titulo = /^(#{1,3}) (.*)$/.exec(t);
        if (titulo) return titulo[1].length === 1 ? <h2 key={j}>{titulo[2]}</h2> : <h3 key={j}>{titulo[2]}</h3>;
        if (t.startsWith("- "))
          return (
            <ul key={j}>
              {t.split("\n").map((l) => (
                <li key={l}>{l.replace(/^- /, "")}</li>
              ))}
            </ul>
          );
        return <p key={j}>{t}</p>;
      })
    ),
  );
}

type DatoLeido = { nombre: string; tipo: string; valor: unknown };
type Llamada = { contrato: string; direccion?: string; funcion: string; datos: DatoLeido[]; dentro?: Llamada[] };
type Lectura =
  | { clase: "operacion"; bien: boolean; bloque: string; hora: string; de: string; gas: string; llamada: Llamada; eventos: { contrato: string; evento: string; datos: DatoLeido[] }[] }
  | { clase: "llamada"; llamada: Llamada }
  | { clase: "error"; error: string; datos: DatoLeido[] };

const HEX = /^0x([0-9a-f]{2})+$/i;

function Lector({ id }: { id: bigint }) {
  const c = useCuenta()!;
  const [dato, setDato] = useState("");
  const [r, setR] = useState<Lectura | null>(null);
  const t = dato.trim();
  const { datos: ultima } = useLectura("ultima-operacion", async () => (await api<{ sucesos: { hash: string }[] }>("/actividad")).sucesos[0]?.hash ?? "", 60_000);
  return (
    <div className="columna">
      <Panel>
        <div className="formulario enfila">
          <CampoTexto
            nombre="Hash de una operación, o datos de una llamada o de un error"
            valor={dato}
            poner={setDato}
            spellCheck={false}
            autoComplete="off"
            className="mono"
            placeholder="0x…"
            error={t && !HEX.test(t) ? "Tiene que empezar con 0x y llevar solo números y letras de la a a la f" : null}
            ayuda={!t && ultima ? <button type="button" className="enlace" onClick={() => setDato(ultima)}>Usar la última operación del sistema</button> : undefined}
          />
          <Accion disabled={!HEX.test(t)} hacer={() => cumplir(async () => (setR(null), setR(await usarLector<Lectura>(c, id, t))))}>
            Leer
          </Accion>
        </div>
      </Panel>
      {r && (
        <div className="columna" role="status">
          {r.clase === "operacion" && (
            <Panel titulo="Operación">
              <Lineas
                datos={[
                  ["Resultado", <Estado key="r" tono={r.bien ? "bien" : "mal"}>{r.bien ? "Se completó" : "Falló"}</Estado>],
                  ["Bloque", r.bloque],
                  ["Hora", new Date(Number(r.hora) * 1000).toLocaleString("es-NI")],
                  ["La envió", <Dato key="d" valor={r.de} />],
                  ["Gas usado", Number(r.gas).toLocaleString("es-NI")],
                ]}
              />
            </Panel>
          )}
          {r.clase === "error" ? (
            <Panel titulo={`Error: ${r.error}`}>{r.datos.length ? <Datos lista={r.datos} /> : <p className="nota">Este error no lleva datos.</p>}</Panel>
          ) : (
            <Panel titulo="Llamadas">
              <Llamado x={r.llamada} />
            </Panel>
          )}
          {r.clase === "operacion" && r.eventos.length > 0 && (
            <Panel titulo="Lo que respondieron los contratos">
              <div className="eventos">
                {r.eventos.map((e, i) => (
                  <details key={i} open={i === 0}>
                    <summary>
                      <code>{e.evento.length > 60 ? `${e.evento.slice(0, 18)}…` : e.evento}</code> en {e.contrato}
                    </summary>
                    <Datos lista={e.datos} />
                  </details>
                ))}
              </div>
            </Panel>
          )}
        </div>
      )}
    </div>
  );
}

function Llamado({ x }: { x: Llamada }) {
  return (
    <div className="llamada">
      <h3>
        <code>
          {x.contrato}.{x.funcion}
        </code>
      </h3>
      <Datos lista={x.datos} />
      {x.dentro?.map((y, i) => (
        <Llamado key={i} x={y} />
      ))}
    </div>
  );
}

const enTexto = (v: unknown): string => (typeof v === "object" && v !== null ? JSON.stringify(v) : String(v));

const Datos = ({ lista }: { lista: DatoLeido[] }) =>
  lista.length === 0 ? null : (
    <Lineas
      datos={lista.map((d) => {
        const t = enTexto(d.valor);
        return [d.nombre, t.length > 24 ? <Dato key={d.nombre} valor={t} largo={10} /> : <span key={d.nombre} className="mono">{t || "vacío"}</span>];
      })}
    />
  );

// ——— Publicar ———

function Publicar() {
  const c = useCuenta()!;
  const [nombre, setNombre] = useState("");
  const [detalle, setDetalle] = useState("");
  const [nivel, setNivel] = useState<"0" | "1">("0");
  const [dias, setDias] = useState("30");
  const [modo, setModo] = useState<"texto" | "archivo">("texto");
  const [texto, setTexto] = useState("");
  const [archivo, setArchivo] = useState<File | null>(null);
  const d = Number(dias);
  const hay = modo === "texto" ? texto.trim().length > 0 : archivo !== null && archivo.size > 0 && archivo.size <= LIMITE_RECURSO;
  const bien = nombre.trim() && hay && Number.isInteger(d) && d >= 1 && d <= 365;

  const publicar = async () => {
    const datos = modo === "texto" ? new TextEncoder().encode(texto) : new Uint8Array(await archivo!.arrayBuffer());
    const contenido = `0x${await sha256Hex(datos)}`;
    const listo = await operar(c, [{ contrato: "accesos", funcion: "publicar", args: [Number(nivel), d * DIA, contenido, nombre.trim(), detalle.trim()] }], {
      titulo: "Publicar con acceso por reputación",
      lineas: [
        ["Contenido", nombre.trim()],
        ["Entra quien demuestre", NIVELES[Number(nivel)]],
        ["Cada pase dura", dura(d * DIA)],
        ["Queda público", "El nombre, la descripción y la huella"],
      ],
      nota: "El contenido lo guarda el servidor de KriptoNodo y lo entrega solo a quien tenga un pase. Quien lo administra podría leerlo.",
      boton: "Publicar",
      hecho: "Publicado",
    });
    if (!listo) return;
    await cumplir(async () => {
      const mio = (await leerTodos<Recurso>("accesos", "total", "ver")).find(({ v }) => igual(v.publica, c.direccion) && v.contenido === contenido);
      if (!mio) throw new Error("La red todavía no muestra tu publicación. Sube el contenido desde la lista.");
      await subirContenido(c, mio.id, datos, modo === "texto" ? "contenido.md" : archivo!.name);
      avisar("El contenido ya se puede abrir");
    });
    location.hash = "#/app/accesos";
  };

  return (
    <div style={colorDe("--m-accesos")}>
      <Cabecera titulo="Publicar contenido" volver={["accesos", "Accesos"]}>
        Una guía, una plantilla o un archivo para gente que cumple. No le pides datos a nadie, y tampoco sabrás quién entró.
      </Cabecera>
      <Panel className="angosto">
        <div className="formulario">
          <CampoTexto nombre="Nombre" valor={nombre} poner={setNombre} maxLength={70} placeholder="Plantilla de contrato de servicios" />
          <CampoTexto nombre="Qué encuentra la persona" valor={detalle} poner={setDetalle} maxLength={200} />
          <div className="campo">
            <span className="rotulo">Quién puede entrar</span>
            <Opciones nombre="Quién puede entrar" valor={nivel} poner={setNivel} opciones={[["0", "Quien cumple a tiempo"], ["1", "Quien desarrolla"]]} />
          </div>
          <CampoTexto nombre="Días que dura cada pase" valor={dias} poner={setDias} inputMode="numeric" error={Number.isInteger(d) && d >= 1 && d <= 365 ? null : "Entre 1 y 365"} />
          <div className="campo">
            <span className="rotulo">Contenido</span>
            <Opciones nombre="Contenido" valor={modo} poner={setModo} opciones={[["texto", "Escribirlo aquí"], ["archivo", "Subir un archivo"]]} />
          </div>
          {modo === "texto" ? (
            <Campo nombre="Texto" ayuda="Puedes usar «# » para títulos, «- » para listas y ``` para código.">
              {(id, describe) => <textarea id={id} aria-describedby={describe} rows={9} value={texto} onChange={(e) => setTexto(e.target.value)} />}
            </Campo>
          ) : (
            <CampoArchivo archivo={archivo} poner={setArchivo} />
          )}
          <Accion disabled={!bien} hacer={publicar}>
            Publicar
          </Accion>
        </div>
      </Panel>
    </div>
  );
}
