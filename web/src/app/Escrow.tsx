import { Check, Lock, Undo2 } from "lucide-react";
import { useState } from "react";
import { hexToBytes, keccak256, toHex, type Hex } from "viem";
import { API, ARCHIVO, describir, leerApi, leerNota, leerPR, PULL_REQUEST, REPO, sha256Hex, VISTO_BUENO } from "../../../compartido/condiciones.ts";
import { dominio, NOMBRES, TIPO_ACCESO } from "../../../compartido/firmas.ts";
import { meter, sacar } from "../nucleo/baul.ts";
import { enviar, firmarTipado, type Cuenta } from "../nucleo/cuenta.ts";
import { avisar, estado, useCuenta, useLectura } from "../nucleo/estado.ts";
import { buscarPersona, cuando, dinero, igual, leerMonto, nombreDe } from "../nucleo/formato.ts";
import { confirmar, cumplir, operar, permiso } from "../nucleo/operar.ts";
import { useActividad } from "../nucleo/actividad.ts";
import { usePosiciones } from "../nucleo/pendientes.ts";
import { ahora, api, dirDe, horaDeLaRed, leer } from "../nucleo/red.ts";
import { Accion, Cabecera, Campo, CampoMonto, CampoPersona, CampoTexto, Cargando, Dato, Estado, Lineas, Panel, Persona, Riel, Vacio } from "../piezas/piezas.tsx";
import { colorDe } from "./modulos.ts";
import { Posiciones, Registro } from "./Resumen.tsx";
import type { Tramo, Trato } from "./tipos.ts";

const ESTADOS = ["Esperando respuesta", "En marcha", "Terminado", "Cancelado"];

export function Escrow({ resto }: { resto: string }) {
  if (resto === "nuevo") return <Nuevo />;
  if (/^\d+$/.test(resto)) return <Detalle id={BigInt(resto)} />;
  return <Lista />;
}

function Lista() {
  const c = useCuenta()!;
  const { datos } = usePosiciones(c.direccion);
  const mios = datos?.filter((p) => p.contrato === "tratos");
  const { datos: todos } = usePosiciones();
  const otros = todos?.filter((p) => p.contrato === "tratos" && !mios?.some((m) => m.clave === p.clave));
  return (
    <>
      <Cabecera
        titulo="Escrow"
        acciones={
          <a className="boton" href="#/app/escrow/nuevo">
            Nuevo escrow
          </a>
        }
      >
        El cliente deposita todo al inicio. Cada tramo se libera solo cuando se comprueba la entrega: un Pull Request aprobado, una API que
        responde en producción o un archivo cifrado.
      </Cabecera>
      <div className="columna">
      <Panel titulo="Tus acuerdos">
        {!mios ? (
          <Cargando />
        ) : mios.length === 0 ? (
          <Vacio titulo="No tienes acuerdos todavía">
            <p>Crea uno para contratar a alguien, o comparte tu dirección para que te contraten.</p>
            <a className="boton claro" href="#/app/escrow/nuevo">
              Crear el primero
            </a>
          </Vacio>
        ) : (
          <Posiciones lista={mios} propias />
        )}
      </Panel>
      {otros && otros.length > 0 && (
        <Panel titulo="Otros acuerdos en la red">
          <Posiciones lista={otros} propias={false} />
        </Panel>
      )}
      <Registro modulo="tratos" />
      </div>
    </>
  );
}

type Borrador = { nota: string; monto: string; condicion: number; repo: string; pr: string; exige: string; url: string; codigo: string; contiene: string };
const vacio = (): Borrador => ({ nota: "", monto: "", condicion: PULL_REQUEST, repo: "", pr: "", exige: "fusionado", url: "", codigo: "200", contiene: "" });

function armar(b: Borrador): { detalle: string } | { error: string } {
  const nota = b.nota.trim() || undefined;
  try {
    if (b.condicion === PULL_REQUEST) {
      if (!REPO.test(b.repo.trim())) return { error: "Escribe el repositorio como dueño/nombre" };
      const detalle = JSON.stringify({ nota, repo: b.repo.trim(), pr: Number(b.pr), exige: b.exige });
      leerPR(detalle);
      return { detalle };
    }
    if (b.condicion === API) {
      const detalle = JSON.stringify({ nota, url: b.url.trim(), codigo: Number(b.codigo), contiene: b.contiene.trim() || undefined });
      leerApi(detalle);
      return { detalle };
    }
    return { detalle: JSON.stringify({ nota }) };
  } catch (e) {
    return { error: e instanceof TypeError ? "Escribe la dirección completa, con https://" : (e as Error).message };
  }
}

function Nuevo() {
  const c = useCuenta()!;
  const local = estado.usar((e) => e.info?.local);
  const [titulo, setTitulo] = useState("");
  const [quien, setQuien] = useState("");
  const [dias, setDias] = useState("14");
  const [tramos, setTramos] = useState<Borrador[]>([vacio()]);
  const [revisado, setRevisado] = useState(false);
  const cambiar = (i: number, x: Partial<Borrador>) => setTramos(tramos.map((t, j) => (j === i ? { ...t, ...x } : t)));

  const persona = buscarPersona(quien);
  const montos = tramos.map((t) => leerMonto(t.monto));
  const armados = tramos.map(armar);
  const total = montos.reduce<bigint>((s, m) => s + (m ?? 0n), 0n);
  const plazo = Number(dias);
  const errores = {
    titulo: titulo.trim() ? null : "Ponle un nombre al trabajo",
    quien: !persona ? "Elige a alguien o pega su dirección" : igual(persona, c.direccion) ? "No puedes contratarte a ti mismo" : null,
    dias: plazo >= 1 && plazo <= 729 ? null : "Entre 1 y 729 días",
  };
  const bien = !errores.titulo && !errores.quien && !errores.dias && montos.every(Boolean) && armados.every((a) => "detalle" in a);

  const crear = async () => {
    setRevisado(true);
    if (!bien || !persona) return avisar("Falta completar algunos datos", true);
    const listo = await operar(
      c,
      [
        permiso("tratos", total),
        {
          contrato: "tratos",
          funcion: "proponer",
          args: [
            persona,
            titulo.trim(),
            BigInt(ahora() + plazo * 86_400),
            tramos.map((t, i) => ({ monto: montos[i]!, condicion: t.condicion, detalle: (armados[i] as { detalle: string }).detalle })),
          ],
        },
      ],
      {
        titulo: "Crear el escrow",
        lineas: [
          ["Trabajo", titulo.trim()],
          ["Para", nombreDe(persona)],
          ["Depositas ahora", dinero(total)],
          ["Tramos", String(tramos.length)],
          ["Plazo", `${plazo} días`],
        ],
        nota: "El dinero queda en el contrato. Si no acepta, o si vence sin entregar, vuelve a tu cuenta.",
        boton: "Depositar y crear",
        hecho: "Escrow creado",
      },
    );
    if (listo) location.hash = `#/app/escrow/${await leer<bigint>("tratos", "total")}`;
  };

  return (
    <>
      <Cabecera titulo="Nuevo escrow" volver={["escrow", "Escrow"]}>
        Define qué se entrega, cuánto vale cada tramo y cómo se comprueba.
      </Cabecera>
      <div className="rejilla">
      <Panel>
      <div className="formulario">
        <CampoTexto nombre="Qué trabajo es" valor={titulo} poner={setTitulo} maxLength={120} placeholder="Tienda en línea" error={revisado ? errores.titulo : null} />
        <div className="pareja">
          <CampoPersona nombre="Quién lo hace" valor={quien} poner={setQuien} error={revisado ? errores.quien : null} ayuda={local ? "Prueba con Elías: acepta en segundos" : undefined} />
          <CampoTexto nombre="Días de plazo" valor={dias} poner={setDias} inputMode="numeric" error={errores.dias} />
        </div>
        <ol className="tramos" style={colorDe("--m-tratos")}>
          {tramos.map((t, i) => {
            const a = armados[i];
            return (
              <li key={i}>
                <span className="nodo">{i + 1}</span>
                <fieldset className="formulario">
                  <legend className="solo-lector">Tramo {i + 1}</legend>
                  <div className="pareja">
                    <CampoTexto nombre="Qué se entrega" valor={t.nota} poner={(v) => cambiar(i, { nota: v })} maxLength={120} />
                    <CampoMonto nombre="Pago" valor={t.monto} poner={(v) => cambiar(i, { monto: v })} error={revisado && !montos[i] ? "Escribe un monto" : null} />
                  </div>
                  <Campo nombre="Se paga cuando">
                    {(id) => (
                      <select id={id} value={t.condicion} onChange={(e) => cambiar(i, { condicion: Number(e.target.value) })}>
                        <option value={PULL_REQUEST}>se acepte un Pull Request</option>
                        <option value={API}>una API responda bien</option>
                        <option value={ARCHIVO}>se entregue un archivo cifrado</option>
                        <option value={VISTO_BUENO}>yo dé el visto bueno</option>
                      </select>
                    )}
                  </Campo>
                  {t.condicion === PULL_REQUEST && (
                    <div className="terna">
                      <CampoTexto nombre="Repositorio" valor={t.repo} poner={(v) => cambiar(i, { repo: v })} placeholder="dueño/nombre" spellCheck={false} ayuda={local && !t.repo ? <button type="button" className="enlace" onClick={() => cambiar(i, { repo: "practica/tienda-del-mercado", pr: "12", exige: "aprobado" })}>Usar el de práctica</button> : undefined} />
                      <CampoTexto nombre="Número" valor={t.pr} poner={(v) => cambiar(i, { pr: v })} inputMode="numeric" />
                      <Campo nombre="Debe quedar">
                        {(id) => (
                          <select id={id} value={t.exige} onChange={(e) => cambiar(i, { exige: e.target.value })}>
                            <option value="fusionado">fusionado</option>
                            <option value="aprobado">aprobado</option>
                          </select>
                        )}
                      </Campo>
                    </div>
                  )}
                  {t.condicion === API && (
                    <div className="terna">
                      <CampoTexto nombre="Dirección" valor={t.url} poner={(v) => cambiar(i, { url: v })} placeholder="https://" spellCheck={false} ayuda={local && !t.url ? <button type="button" className="enlace" onClick={() => cambiar(i, { url: "practica://salud" })}>Usar la de práctica</button> : undefined} />
                      <CampoTexto nombre="Código" valor={t.codigo} poner={(v) => cambiar(i, { codigo: v })} inputMode="numeric" />
                      <CampoTexto nombre="Que contenga (opcional)" valor={t.contiene} poner={(v) => cambiar(i, { contiene: v })} />
                    </div>
                  )}
                  {t.condicion === ARCHIVO && (
                    <p className="nota">El archivo se cifra en el dispositivo de quien trabaja. Tú recibes la llave en el mismo instante en que se paga.</p>
                  )}
                  {revisado && "error" in a && (
                    <p className="fallo" role="alert">
                      {a.error}
                    </p>
                  )}
                  {tramos.length > 1 && (
                    <button type="button" className="enlace" onClick={() => setTramos(tramos.filter((_, j) => j !== i))}>
                      Quitar este tramo
                    </button>
                  )}
                </fieldset>
              </li>
            );
          })}
        </ol>
        {tramos.length < 12 && (
          <button type="button" className="boton claro chico" onClick={() => setTramos([...tramos, vacio()])}>
            Agregar otro tramo
          </button>
        )}
      </div>
      </Panel>
      <Panel titulo="Depósito" className="fijo">
        <div className="formulario" style={colorDe("--m-tratos")}>
          <p className="numero">{dinero(total)}</p>
          <Riel grueso partes={montos.map((m) => ({ monto: m ?? 0n, estado: "bajo" }))} />
          <Lineas
            datos={[
              ["Tramos", String(tramos.length)],
              ["Plazo", plazo > 0 ? `${plazo} días` : "Sin definir"],
              ["Recibe", persona ? <Persona key="p" d={persona} /> : "Sin definir"],
            ]}
          />
          <p className="nota">Queda en el contrato. Si la otra parte no acepta, o si vence sin entregar, vuelve a tu cuenta.</p>
          <Accion hacer={crear}>Depositar y crear</Accion>
        </div>
      </Panel>
      </div>
    </>
  );
}

function Detalle({ id }: { id: bigint }) {
  const c = useCuenta()!;
  const { datos, error } = useLectura(`trato-${id}`, () => leer<Trato>("tratos", "ver", [id]), 2500);
  if (error && !datos) return <p className="fallo">{error}</p>;
  if (!datos) return <Cargando filas={6} />;
  const [t, tramos] = datos;
  if (BigInt(t.cliente) === 0n) return <Vacio titulo="Ese acuerdo no existe" />;
  const soyCliente = igual(t.cliente, c.direccion);
  const soyTrabajador = igual(t.trabajador, c.direccion);
  const total = tramos.reduce((s, x) => s + x.monto, 0n);
  const vencido = Number(t.plazo) + 3600 < ahora();
  const queda = tramos.reduce((s, x) => s + (x.estado === 0 ? x.monto : 0n), 0n);
  const liberado = tramos.reduce((s, x) => s + (x.estado === 1 ? x.monto : 0n), 0n);
  const cancelar = (titulo: string, linea: string, monto: bigint, boton: string, hecho: string, nota?: string) => () =>
    operar(c, [{ contrato: "tratos", funcion: "cancelar", args: [id] }], { titulo, lineas: [[linea, dinero(monto)]], boton, hecho, nota });

  return (
    <div style={colorDe("--m-tratos")}>
      <Cabecera titulo={t.titulo} volver={["escrow", "Escrow"]} acciones={<Estado tono={t.estado === 2 ? "bien" : t.estado === 3 ? "neutro" : t.estado === 0 ? "marca" : "bajo"}>{ESTADOS[t.estado]}</Estado>} />

      {t.estado === 0 && soyTrabajador && (
        <div className="franja">
          <p>El dinero ya está depositado. Al aceptar, el cliente no se puede arrepentir a medio trabajo.</p>
          <div className="acciones">
            <Accion hacer={() => operar(c, [{ contrato: "tratos", funcion: "aceptar", args: [id] }], { titulo: "Aceptar el acuerdo", lineas: [["Trabajo", t.titulo], ["Te pagarán", dinero(total)], ["Vence", cuando(t.plazo)]], nota: "Si no entregas antes de que venza, cuenta como promesa rota en tu reputación.", boton: "Aceptar", hecho: "Acuerdo aceptado" })}>
              Aceptar
            </Accion>
            <Accion className="claro" hacer={cancelar("Rechazar el acuerdo", "Vuelve al cliente", total, "Rechazar", "Acuerdo rechazado")}>
              Rechazar
            </Accion>
          </div>
        </div>
      )}
      {t.estado === 0 && soyCliente && (
        <div className="franja">
          <p>La otra parte todavía no acepta. Mientras tanto puedes deshacerlo y recuperar todo.</p>
          <Accion className="claro" hacer={cancelar("Deshacer el acuerdo", "Vuelve a tu cuenta", total, "Deshacer", "El dinero volvió a tu cuenta")}>
            Deshacer
          </Accion>
        </div>
      )}
      {t.estado === 1 && vencido && soyCliente && queda > 0n && (
        <div className="franja">
          <p>El plazo venció. Lo que no se entregó es tuyo otra vez.</p>
          <Accion hacer={() => operar(c, [{ contrato: "tratos", funcion: "recuperar", args: [id] }], { titulo: "Recuperar lo no entregado", lineas: [["Vuelve a tu cuenta", dinero(queda)]], boton: "Recuperar", hecho: "El dinero volvió a tu cuenta" })}>
            Recuperar {dinero(queda)}
          </Accion>
        </div>
      )}

      <div className="rejilla">
        <Panel titulo="Tramos">
          <ol className="tramos">
            {tramos.map((x, i) => (
              <li key={i} className={x.estado === 1 ? "pagado" : ""}>
                <span className="nodo">{x.estado === 1 ? <Check size={16} aria-label="Liberado" /> : x.estado === 2 || t.estado === 3 ? <Undo2 size={15} aria-label="Devuelto" /> : <Lock size={14} aria-label="Bajo contrato" />}</span>
                <div className="tramo">
                  <div>
                    <h3>{leerNota(x.detalle) || `Tramo ${i + 1}`}</h3>
                    <strong>{dinero(x.monto)}</strong>
                  </div>
                  <p>{x.estado === 2 || (t.estado === 3 && x.estado === 0) ? "Devuelto al cliente" : describir(x.condicion, x.detalle)}</p>
                  {x.estado === 1 && <Evidencia id={id} n={i} />}
                  {t.estado === 1 && x.estado === 0 && (
                    <AccionesDeTramo c={c} id={id} n={i} x={x} titulo={t.titulo} soyCliente={soyCliente} soyTrabajador={soyTrabajador} />
                  )}
                  {x.condicion === ARCHIVO && x.estado === 1 && (soyCliente || soyTrabajador) && <Descargar c={c} id={id} n={i} x={x} />}
                </div>
              </li>
            ))}
          </ol>
        </Panel>
        <div className="columna">
          <Panel titulo="Fondos">
            <div className="formulario">
              <div>
                <p className="numero">{dinero(queda)}</p>
                <p className="nota">bajo contrato, de {dinero(total)}</p>
              </div>
              <Riel grueso partes={tramos.map((x) => ({ monto: x.monto, estado: x.estado === 1 ? "pagado" : x.estado === 2 || t.estado === 3 ? "devuelto" : "bajo" }))} />
              <Lineas
                datos={[
                  ["Liberado", dinero(liberado)],
                  ["Paga", <Persona key="a" d={t.cliente} />],
                  ["Cobra", <Persona key="b" d={t.trabajador} />],
                  ["Plazo", cuando(t.plazo)],
                  ["Acuerdo", <span key="n" className="mono">{String(id)}</span>],
                ]}
              />
              {t.estado === 1 && soyTrabajador && queda > 0n && (
                <Accion className="claro" hacer={cancelar("Renunciar a lo que falta", "Vuelve al cliente", queda, "Renunciar", "Renunciaste a lo que faltaba", "Lo que ya cobraste es tuyo.")}>
                  Renunciar a lo que falta
                </Accion>
              )}
            </div>
          </Panel>
          <Registro modulo="tratos" id={id} />
        </div>
      </div>
    </div>
  );
}

const DATO: Record<string, string> = { url: "Dirección", codigo: "Respuesta", repo: "Repositorio", estado: "Estado", pr: "Pull Request", commit: "Commit", huella: "Huella", archivo: "Archivo" };

/** Lo que vieron los verificadores al liberar el tramo, tal como quedó escrito en la cadena. */
function Evidencia({ id, n }: { id: bigint; n: number }) {
  const { datos } = useActividad({ modulo: "tratos", id }, 15_000);
  const pago = datos?.sucesos.find((s) => s.evento === "TramoPagado" && Number(s.datos.tramo) === n);
  if (!pago) return null;
  let partes: [string, unknown][] = [];
  try {
    const o = JSON.parse(String(pago.datos.evidencia || "null")) as Record<string, unknown> | null;
    if (o && typeof o === "object") partes = Object.entries(o);
  } catch {
    // la evidencia puede ser un texto suelto
  }
  return (
    <div className="evidencia">
      <Estado tono="bien">{partes.length ? "Comprobado por los verificadores" : "Aprobado por el cliente"}</Estado>
      {partes.map(([k, v]) => (
        <span key={k}>
          {DATO[k] ?? k}
          <code>{String(v).length > 24 ? `${String(v).slice(0, 10)}…${String(v).slice(-6)}` : String(v)}</code>
        </span>
      ))}
      <Dato valor={pago.hash} largo={4} enlace={`#/app/actividad/${pago.hash}`} />
    </div>
  );
}

type PropsTramo = { c: Cuenta; id: bigint; n: number; x: Tramo };

function AccionesDeTramo({ c, id, n, x, titulo, soyCliente, soyTrabajador }: PropsTramo & { titulo: string; soyCliente: boolean; soyTrabajador: boolean }) {
  const [motivo, setMotivo] = useState("");
  const comprobable = x.condicion === PULL_REQUEST || x.condicion === API;
  const comprobar = () =>
    cumplir(async () => {
      const r = await api<{ pagado: boolean; motivo?: string }>("/verificar/trato", { id, tramo: n });
      setMotivo(r.pagado ? "" : (r.motivo ?? ""));
      if (r.pagado) avisar(`Entrega comprobada: se pagaron ${dinero(x.monto)}`);
    });
  return (
    <>
      <div className="acciones">
        {comprobable && (
          <Accion className="chico" hacer={comprobar}>Comprobar ahora</Accion>
        )}
        {x.condicion === ARCHIVO && soyTrabajador && <Entregar c={c} id={id} n={n} x={x} />}
        {soyCliente && (
          <Accion
            className={comprobable || x.condicion === ARCHIVO ? "claro chico" : "chico"}
            hacer={() => operar(c, [{ contrato: "tratos", funcion: "aprobar", args: [id, BigInt(n)] }], { titulo: "Dar el visto bueno", lineas: [["Trabajo", titulo], ["Se paga ahora", dinero(x.monto)]], nota: x.condicion === ARCHIVO ? "Si pagas así no recibes la llave del archivo. Es mejor esperar la entrega." : undefined, boton: `Pagar ${dinero(x.monto)}`, hecho: "Tramo pagado" })}
          >
            {comprobable || x.condicion === ARCHIVO ? "Aprobar sin esperar" : `Aprobar y pagar ${dinero(x.monto)}`}
          </Accion>
        )}
      </div>
      {motivo && <p className="nota">{motivo}</p>}
      {comprobable && !motivo && <p className="nota">También se revisa solo, cada cierto tiempo.</p>}
    </>
  );
}

// ——— Archivos: se cifran aquí, y la llave solo sale al cobrar ———

async function permisoDeArchivo(c: Cuenta, accion: "subir" | "bajar", id: bigint, n: number) {
  const vence = BigInt((await horaDeLaRed()) + 600);
  const firma = await firmarTipado(c, dominio(NOMBRES.acceso, estado.ver().info!.cadena.id, dirDe("tratos")), TIPO_ACCESO, "Acceso", {
    accion,
    trato: id,
    tramo: BigInt(n),
    vence,
  });
  return { "x-vence": String(vence), "x-firma": firma };
}

const TIPO = "application/octet-stream";

/** Formato: 12 bytes de vector + contenido. Adentro va el nombre original para poder recuperarlo. */
async function cifrar(f: File, llave: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", llave as BufferSource, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const nombre = new TextEncoder().encode(f.name.slice(0, 200));
  const largo = new Uint8Array([nombre.length >> 8, nombre.length & 255]);
  const claro = await new Blob([largo, nombre, f]).arrayBuffer();
  const cifrado = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, claro);
  return new Uint8Array(await new Blob([iv, cifrado]).arrayBuffer());
}

async function descifrar(datos: Uint8Array, llave: Hex): Promise<File> {
  const k = await crypto.subtle.importKey("raw", hexToBytes(llave) as BufferSource, "AES-GCM", false, ["decrypt"]);
  const claro = new Uint8Array(
    await crypto.subtle.decrypt({ name: "AES-GCM", iv: datos.slice(0, 12) }, k, datos.slice(12)).catch(() => {
      throw new Error("La llave no abre este archivo");
    }),
  );
  const largo = (claro[0] << 8) + claro[1];
  return new File([claro.slice(2 + largo)], new TextDecoder().decode(claro.slice(2, 2 + largo)) || "entrega", { type: TIPO });
}

function Entregar({ c, id, n, x }: PropsTramo) {
  const [archivo, setArchivo] = useState<File | null>(null);
  const clave = `llave-${estado.ver().info!.genesis}-${id}-${n}`;

  const cobrar = async (llave: Hex) => {
    const v = await api<{ evidencia: string; vence: string; firmas: Hex[] }>("/verificar/archivo", { id, tramo: n });
    return [{ contrato: "tratos" as const, funcion: "entregarLlave", args: [id, BigInt(n), llave, v.evidencia, BigInt(v.vence), v.firmas] }];
  };

  const entregar = async () => {
    if (!archivo) return avisar("Elige el archivo primero", true);
    if (archivo.size > 25 * 1024 * 1024 - 1024) return avisar("El archivo no puede pasar de 25 MB", true);
    const si = await confirmar({
      titulo: "Entregar el archivo y cobrar",
      lineas: [["Archivo", archivo.name], ["Cobras", dinero(x.monto)]],
      nota: "Se cifra en este dispositivo antes de subir. La llave se entrega en la misma operación en la que cobras.",
      boton: "Cifrar y entregar",
    });
    if (!si) return;
    await cumplir(async () => {
      const llave = crypto.getRandomValues(new Uint8Array(32));
      const cifrado = await cifrar(archivo, llave);
      const huella = `0x${await sha256Hex(cifrado)}` as Hex;
      // La llave se guarda antes de subir nada: si algo se corta, se puede terminar después.
      await meter(clave, { llave: toHex(llave), huella });
      const cabeceras = await permisoDeArchivo(c, "subir", id, n);
      await api(`/archivos/${id}/${n}`, undefined, { method: "PUT", body: cifrado as BodyInit, headers: { ...cabeceras, "content-type": TIPO } });
      await enviar(c, [{ contrato: "tratos", funcion: "depositarArchivo", args: [id, BigInt(n), huella, keccak256(llave)] }]);
      await enviar(c, await cobrar(toHex(llave)));
    }, `Archivo entregado: cobraste ${dinero(x.monto)}`);
  };

  const terminar = () =>
    cumplir(async () => {
      const g = await sacar<{ llave: Hex; huella: Hex }>(clave);
      if (!g || g.huella !== x.archivo) throw new Error("La llave de ese archivo no está en este dispositivo. Entrégalo otra vez.");
      await enviar(c, await cobrar(g.llave));
    }, `Cobraste ${dinero(x.monto)}`);

  return (
    <div className="entregar">
      <label className="boton claro chico">
        {archivo ? archivo.name : "Elegir archivo"}
        <input type="file" className="solo-lector" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
      </label>
      <Accion className="chico" hacer={entregar} disabled={!archivo}>
        Entregar y cobrar
      </Accion>
      {BigInt(x.archivo) !== 0n && (
        <Accion className="claro chico" hacer={terminar}>
          Terminar la entrega anterior
        </Accion>
      )}
    </div>
  );
}

function Descargar({ c, id, n, x }: PropsTramo) {
  if (BigInt(x.llave) === 0n) return null;
  const bajar = () =>
    cumplir(async () => {
      const cabeceras = await permisoDeArchivo(c, "bajar", id, n);
      const r = (await api(`/archivos/${id}/${n}`, undefined, { headers: cabeceras })) as Response;
      const datos = new Uint8Array(await r.arrayBuffer());
      if (`0x${await sha256Hex(datos)}` !== x.archivo) throw new Error("El archivo que llegó no es el que se entregó");
      const f = await descifrar(datos, x.llave);
      const url = URL.createObjectURL(f);
      const a = Object.assign(document.createElement("a"), { href: url, download: f.name });
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    }, "Archivo descifrado y guardado");
  return (
    <Accion className="claro chico" hacer={bajar}>
      Descargar y descifrar
    </Accion>
  );
}
