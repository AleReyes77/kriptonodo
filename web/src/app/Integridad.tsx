import { ShieldAlert, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { keccak256, toHex, type Address, type Hex } from "viem";
import { abis } from "../../../compartido/abis.ts";
import { raizDe, sha256Hex, type Manifiesto } from "../../../compartido/condiciones.ts";
import { firmarHuella, huellaMensaje, llaveDeNavegador, nuevoPar } from "../../../compartido/firmas.ts";
import { estado, useCuenta, useLectura } from "../nucleo/estado.ts";
import { cuando, igual } from "../nucleo/formato.ts";
import { vigilar } from "../nucleo/guardia.ts";
import { cumplir, operar } from "../nucleo/operar.ts";
import { api, leer, leerTodos, publico } from "../nucleo/red.ts";
import { Accion, Cabecera, Campo, CampoTexto, Dato, Estado, Interruptor, Lineas, Panel } from "../piezas/piezas.tsx";
import { colorDe } from "./modulos.ts";

type Sitio = [
  { dueno: Address; detenido: boolean; version: bigint; publicado: bigint; raiz: Hex; nombre: string; cid: string },
  string[],
];
const corta = (h: string) => `${h.slice(0, 14)}…${h.slice(-8)}`;

const VEREDICTO: Record<string, string> = {
  revisando: "Revisando esta página…",
  original: "Esta página es la original",
  clon: "Esta página es una copia",
  copia: "Esta dirección no está registrada",
  codigo: "El código no es el publicado",
  detenido: "El sitio está detenido",
  "sin-red": "Sin conexión: se verificará al volver",
  "sin-huella": "Esta página no trae su huella",
};

export function Integridad(_: { resto: string }) {
  const cuenta = useCuenta();
  const guardia = estado.usar((e) => e.guardia);
  const info = estado.usar((e) => e.info)!;
  const { datos } = useLectura("sitio", () => leer<Sitio>("sello", "ver", [BigInt(info.sitio)]));
  return (
    <div style={colorDe("--m-sello")}>
      <Cabecera titulo="Integridad web">
        Una copia puede verse idéntica, pero no puede firmar por ti: cada firma lleva el dominio y la huella del código, y el contrato rechaza las
        que no coinciden con el registro.
      </Cabecera>
      <div className="columna">
        <div className="pares">
          <Panel
            titulo={
              <span className={`pila ${guardia.tipo === "original" ? "bien" : guardia.tipo === "revisando" || guardia.tipo === "sin-red" ? "" : "fallo"}`}>
                {guardia.tipo === "original" ? <ShieldCheck size={22} aria-hidden="true" /> : <ShieldAlert size={22} aria-hidden="true" />}
                {VEREDICTO[guardia.tipo]}
              </span>
            }
          >
            <div className="formulario">
              <Lineas
                datos={[
                  ["Dominio actual", <span key="d" className="mono">{location.origin}</span>],
                  ["Dominio registrado", <span key="r" className="mono">{datos ? datos[1].join(", ") : "…"}</span>],
                  ["Huella de esta página", "raiz" in guardia ? <Dato key="a" valor={guardia.raiz} largo={8} /> : "…"],
                  ["Huella publicada", datos ? <Dato key="b" valor={datos[0].raiz} largo={8} /> : "…"],
                  ["Copia en IPFS", datos?.[0].cid ? <Dato key="c" valor={datos[0].cid} largo={8} /> : "Sin registrar en esta red"],
                  ["Versión", datos ? `${datos[0].version}, publicada ${cuando(datos[0].publicado)}` : "…"],
                ]}
              />
              {"alterados" in guardia && guardia.alterados.length > 0 && <p className="fallo">Archivos cambiados: {guardia.alterados.join(", ")}</p>}
              <div className="acciones">
                <Accion className="claro" hacer={vigilar}>
                  Verificar otra vez
                </Accion>
                {info.clon && location.port !== String(info.clon) && (
                  <a className="boton claro" href={`http://localhost:${info.clon}/#/app`} target="_blank" rel="noopener">
                    Abrir la copia falsa
                  </a>
                )}
              </div>
            </div>
          </Panel>
          <Laboratorio publicada={datos?.[0].raiz} original={datos?.[1][0]} />
        </div>
        <Revisar />
        {cuenta && <Mios />}
      </div>
    </div>
  );
}

let deLaboratorio: { par: CryptoKeyPair; cuenta: Address } | undefined;

const RESPUESTAS = [
  "Aceptada. La dirección y el código son los originales.",
  "Rechazada: la firma salió de otra dirección.",
  "Rechazada: el código de esa página no es el publicado.",
  "Rechazada: el sitio está detenido.",
  "Rechazada: la llave no es de la cuenta.",
  "Rechazada: formato desconocido.",
  "Rechazada: la firma no corresponde.",
];

/** Firma de verdad con una llave desechable y le pregunta al contrato, igual que lo haría un estafador. */
function Laboratorio({ publicada, original }: { publicada?: Hex; original?: string }) {
  const [origen, setOrigen] = useState("https://kript0nodo.app");
  const [alterado, setAlterado] = useState(false);
  const [r, setR] = useState<number | null>(null);
  const probar = () =>
    cumplir(async () => {
      if (!publicada) return;
      let limpio: string;
      try {
        limpio = new URL(origen).origin;
      } catch {
        throw new Error("Escribe la dirección completa, con https://");
      }
      if (!deLaboratorio) {
        const par = await nuevoPar();
        const { qx, qy } = await llaveDeNavegador(par, location.origin);
        deLaboratorio = { par, cuenta: (await api<{ cuenta: Address }>("/cuenta", { qx, qy })).cuenta };
      }
      const { par, cuenta } = deLaboratorio;
      const raiz = alterado ? keccak256(publicada) : publicada;
      const contenido = toHex(crypto.getRandomValues(new Uint8Array(32)));
      const firma = await firmarHuella(await llaveDeNavegador(par, limpio), raiz, huellaMensaje(cuenta, estado.ver().info!.cadena.id, contenido));
      setR(await publico().readContract({ address: cuenta, abi: abis.cuenta, functionName: "revisarFirma", args: [contenido, firma] }));
    });
  return (
    <Panel titulo="Prueba de suplantación">
      <div className="formulario">
        <p className="nota">Firma con una llave desechable desde el dominio que quieras. Responde el contrato real, no esta página.</p>
        <CampoTexto
          nombre="Dominio desde donde se firma"
          valor={origen}
          poner={(v) => (setOrigen(v), setR(null))}
          spellCheck={false}
          ayuda={
            original && origen !== original ? (
              <button type="button" className="enlace" onClick={() => (setOrigen(original), setR(null))}>
                Usar la original
              </button>
            ) : undefined
          }
        />
        <Interruptor nombre="Alterar el código de la página" valor={alterado} poner={(v) => (setAlterado(v), setR(null))} />
        <Accion hacer={probar}>Firmar y consultar al contrato</Accion>
        {r !== null && (
          <p role="status">
            <Estado tono={r === 0 ? "bien" : "mal"}>{RESPUESTAS[r]}</Estado>
          </p>
        )}
      </div>
    </Panel>
  );
}

type Informe = { origen: string; veredicto: string; sitio?: { nombre: string; origenes: string[] }; raiz?: Hex; alterados: string[] };

function Revisar() {
  const info = estado.usar((e) => e.info)!;
  const [url, setUrl] = useState("");
  const [r, setR] = useState<Informe | null>(null);
  const texto = (x: Informe) =>
    ({
      original: `Es el original de ${x.sitio?.nombre}. La dirección y cada archivo coinciden con lo publicado.`,
      alterado: `Cuidado: es la dirección de ${x.sitio?.nombre}, pero ${x.alterados.length ? `cambiaron archivos (${x.alterados.slice(0, 3).join(", ")})` : "el código no es el publicado"}.`,
      copia: `Es una copia de ${x.sitio?.nombre}. La dirección verdadera es ${x.sitio?.origenes.join(" o ")}.`,
      desconocido: "Nadie ha registrado este sitio. Eso no lo hace falso, pero no hay con qué compararlo.",
    })[x.veredicto];
  return (
    <Panel titulo="Verificar otro sitio">
      <p className="nota separado">Pega la dirección de una página y se compara su código con el registro.</p>
      <div className="formulario enfila">
        <CampoTexto
          nombre="Dirección"
          valor={url}
          poner={setUrl}
          placeholder="https://"
          spellCheck={false}
          ayuda={
            info.clon ? (
              <button type="button" className="enlace" onClick={() => setUrl(`http://localhost:${info.clon}`)}>
                Probar con la copia falsa
              </button>
            ) : undefined
          }
        />
        <Accion disabled={!url.trim()} hacer={() => cumplir(async () => setR(await api<Informe>("/sello/revisar", { url: url.trim() })))}>
          Verificar
        </Accion>
      </div>
      {r && (
        <p role="status" className="separado">
          <Estado tono={r.veredicto === "original" ? "bien" : r.veredicto === "desconocido" ? "neutro" : "mal"}>{texto(r)}</Estado>
        </p>
      )}
    </Panel>
  );
}

function Mios() {
  const c = useCuenta()!;
  const [archivos, setArchivos] = useState<{ m: Manifiesto; raiz: Hex; n: number } | null>(null);
  const [nombre, setNombre] = useState("");
  const [origen, setOrigen] = useState("");
  const { datos } = useLectura(`sitios-${c.id}`, async () =>
    (await leerTodos<Sitio>("sello", "total", "ver")).filter(({ v }) => igual(v[0].dueno, c.direccion)),
  );
  let limpio: string | null = null;
  try {
    const u = new URL(origen.trim());
    limpio = u.protocol === "https:" || u.hostname === "localhost" ? u.origin : null;
  } catch {
    // todavía no está completa
  }

  const leerCarpeta = (lista: FileList | null) =>
    cumplir(async () => {
      if (!lista?.length) return;
      if (lista.length > 2000) throw new Error("Elige la carpeta ya construida del sitio, no la del código fuente");
      const m: Manifiesto = {};
      for (const f of lista) {
        const ruta = f.webkitRelativePath.split("/").slice(1).join("/") || f.name;
        if (ruta === "manifiesto.json") continue;
        m[ruta] = await sha256Hex(new Uint8Array(await f.arrayBuffer()));
      }
      setArchivos({ m, raiz: await raizDe(m), n: Object.keys(m).length });
    });

  const guardarManifiesto = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(archivos!.m, null, 1)], { type: "application/json" }));
    Object.assign(document.createElement("a"), { href: url, download: "manifiesto.json" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const previo = datos?.find(({ v }) => limpio && v[1].includes(limpio));

  return (
    <Panel titulo="Proteger mi propio sitio">
      <div className="formulario angosto">
        <p className="nota">Elige la carpeta que subes a tu servidor o a IPFS. Los archivos no salen de aquí: solo se registra su huella.</p>
        <Campo nombre="Carpeta del sitio" ayuda={archivos ? `${archivos.n} archivos, huella ${corta(archivos.raiz)}` : undefined}>
          {(id, d) => <input id={id} aria-describedby={d} type="file" {...{ webkitdirectory: "" }} onChange={(e) => void leerCarpeta(e.target.files)} />}
        </Campo>
        <div className="pareja">
          <CampoTexto nombre="Nombre del sitio" valor={nombre} poner={setNombre} maxLength={80} />
          <CampoTexto nombre="Dirección donde vive" valor={origen} poner={setOrigen} placeholder="https://" spellCheck={false} error={origen && !limpio ? "Debe empezar con https://" : null} />
        </div>
        <div className="acciones">
          <Accion
            disabled={!archivos || !limpio || (!previo && !nombre.trim())}
            hacer={() =>
              operar(
                c,
                [
                  previo
                    ? { contrato: "sello", funcion: "publicar", args: [previo.id, archivos!.raiz, "", 3600n] }
                    : { contrato: "sello", funcion: "registrar", args: [nombre.trim(), archivos!.raiz, "", [limpio!]] },
                ],
                {
                  titulo: previo ? "Publicar una versión nueva" : "Registrar tu sitio",
                  lineas: [
                    ["Sitio", previo ? previo.v[0].nombre : nombre.trim()],
                    ["Dirección", limpio!],
                    ["Huella", corta(archivos!.raiz)],
                  ],
                  nota: previo ? "La versión anterior sigue siendo válida por una hora, para quien la tenga abierta." : undefined,
                  boton: previo ? "Publicar" : "Registrar",
                  hecho: "Huella registrada. Sube también manifiesto.json a tu sitio.",
                },
              )
            }
          >
            {previo ? "Publicar versión nueva" : "Registrar"}
          </Accion>
          {archivos && (
            <button className="boton claro" onClick={guardarManifiesto}>
              Descargar manifiesto.json
            </button>
          )}
        </div>
      </div>
      {datos && datos.length > 0 && (
        <ul className="simple separado">
          {datos.map(({ id, v: [s, origenes] }) => (
            <li key={String(id)}>
              <span>
                <strong>{s.nombre}</strong>{" "}
                <small>
                  {origenes.join(", ")}, versión {String(s.version)}
                  {s.detenido && ", detenido"}
                </small>
              </span>
              <Accion
                className="claro chico"
                hacer={() =>
                  operar(c, [{ contrato: "sello", funcion: "detener", args: [id, !s.detenido] }], {
                    titulo: s.detenido ? "Reanudar el sitio" : "Detener el sitio",
                    lineas: [["Sitio", s.nombre]],
                    nota: s.detenido ? undefined : "Mientras esté detenido, ninguna firma hecha en él será aceptada.",
                    boton: s.detenido ? "Reanudar" : "Detener",
                    hecho: s.detenido ? "Sitio reanudado" : "Sitio detenido",
                  })
                }
              >
                {s.detenido ? "Reanudar" : "Detener"}
              </Accion>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

