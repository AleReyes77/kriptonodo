import { useState } from "react";
import { REPO } from "../../../compartido/condiciones.ts";
import { avisar, estado, useCuenta, useLectura } from "../nucleo/estado.ts";
import { cuando, dinero, igual, leerMonto } from "../nucleo/formato.ts";
import { cumplir, operar, permiso } from "../nucleo/operar.ts";
import { ahora, api, leer, leerTodos } from "../nucleo/red.ts";
import { Accion, Cabecera, CampoMonto, CampoTexto, Cargando, copiar, Estado, Panel, Persona, Vacio } from "../piezas/piezas.tsx";
import { colorDe } from "./modulos.ts";
import type { Recompensa } from "./tipos.ts";

const DE_PRACTICA = "practica/tienda-del-mercado";

export function Recompensas({ resto }: { resto: string }) {
  return resto === "nueva" ? <Nueva /> : <Lista />;
}

function Lista() {
  const { datos } = useLectura("recompensas", () => leerTodos<Recompensa>("recompensas", "total", "ver"), 3500);
  const abiertas = datos?.filter(({ v }) => BigInt(v.ganador) === 0n && v.fondo > 0n) ?? [];
  const pagadas = datos?.filter(({ v }) => BigInt(v.ganador) !== 0n) ?? [];
  return (
    <div style={colorDe("--m-recompensas")}>
      <Cabecera
        titulo="Recompensas"
        acciones={
          <a className="boton" href="#/app/recompensas/nueva">
            Publicar recompensa
          </a>
        }
      >
        Pon un premio sobre un error concreto, desde un dólar. La primera solución que se fusione cobra al instante, sin facturas ni
        intermediarios.
      </Cabecera>
      {!datos ? (
        <Cargando />
      ) : (
        <div className="rejilla">
          <div className="columna">
            {abiertas.length === 0 && <Vacio titulo="No hay recompensas abiertas" />}
            {abiertas.map(({ id, v }) => (
              <Abierta key={String(id)} id={id} r={v} />
            ))}
          </div>
          <Panel titulo="Pagadas">
            {pagadas.length === 0 ? (
              <p className="nota">Todavía ninguna.</p>
            ) : (
              <ul className="simple">
                {pagadas.map(({ id, v }) => (
                  <li key={String(id)}>
                    <span>
                      {v.titulo}
                      {" "}
                      <br />
                      <small>
                        <Persona d={v.ganador} />
                      </small>
                    </span>
                    <strong>{dinero(v.fondo)}</strong>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}

function Abierta({ id, r }: { id: bigint; r: Recompensa }) {
  const c = useCuenta()!;
  const local = estado.usar((e) => e.info?.local);
  const practica = r.repositorio === DE_PRACTICA;
  const [abierta, setAbierta] = useState(false);
  const [pr, setPr] = useState("");
  const [monto, setMonto] = useState("");
  const [motivo, setMotivo] = useState("");
  const m = leerMonto(monto);
  const { datos: aporte } = useLectura(`aporte-${id}-${c.id}`, () => leer<bigint>("recompensas", "aporteDe", [id, c.direccion]));
  const vencida = Number(r.vence) + 3600 < ahora();
  const lineas = `Fixes #${r.numero}\nkriptonodo:${c.direccion}`;

  const cobrar = () =>
    cumplir(async () => {
      if (!/^\d+$/.test(pr.trim())) throw new Error("Escribe el número del Pull Request");
      const x = await api<{ pagado: boolean; motivo?: string; ganador?: string }>("/verificar/recompensa", { id, pr: Number(pr) });
      setMotivo(x.motivo ?? "");
      if (x.pagado) avisar(igual(x.ganador, c.direccion) ? `Cobraste ${dinero(r.fondo)}` : `Se pagó a quien lo resolvió`);
    });

  return (
    <Panel>
      <div className="premio">
        <div>
          <h2>{r.titulo}</h2>
          <p className="nota">
            {practica ? (
              <code>
                {r.repositorio} #{String(r.numero)}
              </code>
            ) : (
              <a href={`https://github.com/${r.repositorio}/issues/${r.numero}`} target="_blank" rel="noreferrer noopener">
                <code>
                  {r.repositorio} #{String(r.numero)}
                </code>
              </a>
            )}
          </p>
        </div>
        <div className="der">
          <p className="numero">{dinero(r.fondo)}</p>
          <Estado tono={vencida ? "mal" : "bajo"}>
            {vencida ? "Venció" : "Vence"} {cuando(r.vence)}
          </Estado>
        </div>
      </div>
        <div className="acciones">
          <button className="boton claro chico" aria-expanded={abierta} onClick={() => setAbierta(!abierta)}>
            Presentar solución
          </button>
          {vencida && aporte !== undefined && aporte > 0n && (
            <Accion className="claro" hacer={() => operar(c, [{ contrato: "recompensas", funcion: "recuperar", args: [id] }], { titulo: "Recuperar tu aporte", lineas: [["Vuelve a tu cuenta", dinero(aporte)]], boton: "Recuperar", hecho: "Aporte recuperado" })}>
              Recuperar {dinero(aporte)}
            </Accion>
          )}
        </div>
        {abierta && (
          <div className="formulario resolver">
            <p>Abre tu Pull Request con estas dos líneas en la descripción. La segunda dice a quién se le paga:</p>
            <pre>{lineas}</pre>
            <div className="acciones">
              <button className="boton claro chico" onClick={async () => avisar((await copiar(lineas)) ? "Líneas copiadas" : "No se pudo copiar", false)}>
                Copiar las líneas
              </button>
              {local && practica && (
                <Accion
                  className="claro chico"
                  hacer={() =>
                    cumplir(async () => {
                      const x = await api<{ numero: number }>("/practica/pr", { repo: r.repositorio, error: Number(r.numero), direccion: c.direccion });
                      await api("/practica/pr/mover", { repo: r.repositorio, numero: x.numero, que: "fusionar" });
                      setPr(String(x.numero));
                    }, "Pull Request de práctica abierto y fusionado")
                  }
                >
                  Hacer un Pull Request de práctica
                </Accion>
              )}
            </div>
            <CampoTexto nombre="Número del Pull Request fusionado" valor={pr} poner={setPr} inputMode="numeric" />
            <Accion hacer={cobrar}>Comprobar y cobrar</Accion>
            {motivo && <p className="fallo">{motivo}</p>}
          </div>
        )}
        {!vencida && (
          <details className="separado">
            <summary>Sumar fondos</summary>
            <div className="formulario enfila">
              <CampoMonto nombre="Cuánto sumas" valor={monto} poner={setMonto} />
              <Accion className="claro" disabled={!m} hacer={async () => {
                if (await operar(c, [permiso("recompensas", m!), { contrato: "recompensas", funcion: "sumar", args: [id, m!] }], { titulo: "Sumar a la recompensa", lineas: [["Error", r.titulo], ["Sumas", dinero(m!)]], nota: "Si vence sin solución, lo tuyo vuelve a ti.", boton: "Sumar", hecho: "Recompensa más grande" })) setMonto("");
              }}>
                Sumar
              </Accion>
            </div>
          </details>
        )}
    </Panel>
  );
}

function Nueva() {
  const c = useCuenta()!;
  const local = estado.usar((e) => e.info?.local);
  const [enlace, setEnlace] = useState("");
  const [titulo, setTitulo] = useState("");
  const [monto, setMonto] = useState("");
  const [dias, setDias] = useState("30");
  const m = leerMonto(monto);
  const d = Number(dias);
  const x = /^(?:https:\/\/github\.com\/)?([^/\s]+\/[^/\s#]+)(?:\/issues\/|#)(\d+)\/?$/.exec(enlace.trim());
  const repo = x && REPO.test(x[1]) ? x[1] : null;
  const bien = repo && titulo.trim() && m && d >= 1 && d <= 364;
  return (
    <>
      <Cabecera titulo="Publicar recompensa" volver={["recompensas", "Recompensas"]}>
        El dinero se deposita ahora. Si nadie lo resuelve antes de la fecha, vuelve a ti.
      </Cabecera>
      <Panel className="angosto">
      <div className="formulario">
        <CampoTexto
          nombre="Enlace del error en GitHub"
          valor={enlace}
          poner={setEnlace}
          spellCheck={false}
          placeholder="https://github.com/dueño/repo/issues/42"
          error={enlace && !repo ? "Pega el enlace completo del error, o dueño/repo#42" : null}
          ayuda={local && !enlace ? <button type="button" className="enlace" onClick={() => (setEnlace(`${DE_PRACTICA}#15`), setTitulo("El buscador no ignora los acentos"))}>Usar uno de práctica</button> : undefined}
        />
        <CampoTexto nombre="Qué hay que arreglar" valor={titulo} poner={setTitulo} maxLength={140} />
        <div className="pareja">
          <CampoMonto nombre="Recompensa" valor={monto} poner={setMonto} />
          <CampoTexto nombre="Días abierta" valor={dias} poner={setDias} inputMode="numeric" error={d >= 1 && d <= 364 ? null : "Entre 1 y 364"} />
        </div>
        <Accion
          disabled={!bien}
          hacer={async () => {
            const listo = await operar(
              c,
              [permiso("recompensas", m!), { contrato: "recompensas", funcion: "crear", args: [repo!, BigInt(x![2]), titulo.trim(), BigInt(ahora() + d * 86_400), m!] }],
              {
                titulo: "Poner la recompensa",
                lineas: [
                  ["Error", `${repo} ${x![2]}`],
                  ["Depositas", dinero(m!)],
                  ["Abierta por", `${d} días`],
                ],
                nota: "Cobra la primera solución que se fusione. Si nadie lo resuelve, el dinero vuelve a ti.",
                boton: "Depositar",
                hecho: "Recompensa publicada",
              },
            );
            if (listo) location.hash = "#/app/recompensas";
          }}
        >
          Depositar y publicar
        </Accion>
      </div>
      </Panel>
    </>
  );
}
