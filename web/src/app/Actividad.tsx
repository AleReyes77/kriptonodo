import { CircleUser } from "lucide-react";
import { useState } from "react";
import { decodeEventLog, decodeFunctionData, type Abi, type Hex } from "viem";
import { abis } from "../../../compartido/abis.ts";
import { contar, montoDe, rutaDe, useActividad } from "../nucleo/actividad.ts";
import { estado, useCuenta, useLectura } from "../nucleo/estado.ts";
import { hace, igual } from "../nucleo/formato.ts";
import { publico, type Contrato } from "../nucleo/red.ts";
import { Cabecera, Cargando, Dato, Estado, Lineas, Opciones, Panel, Persona, Vacio } from "../piezas/piezas.tsx";
import { colorDe, moduloDe } from "./modulos.ts";

const POR_PAGINA = 25;
const fechaLarga = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "medium" });

export function Actividad({ resto }: { resto: string }) {
  return /^0x[0-9a-f]{64}$/i.test(resto) ? <Operacion hash={resto as Hex} /> : <Lista />;
}

function Lista() {
  const c = useCuenta();
  const [modulo, setModulo] = useState<"todos" | Contrato>("todos");
  const [mias, setMias] = useState<"todas" | "mias">("todas");
  const [pagina, setPagina] = useState(0);
  const { datos } = useActividad({ modulo: modulo === "todos" ? undefined : modulo, quien: mias === "mias" ? c?.direccion : undefined });
  const lista = datos?.sucesos ?? [];
  const ver = lista.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA);
  const paginas = Math.ceil(lista.length / POR_PAGINA);
  return (
    <>
      <Cabecera titulo="Actividad" acciones={datos && <span className="pastilla">Bloque <span className="mono">{datos.bloque}</span></span>}>
        Cada movimiento de los contratos, leído de la cadena. Es la misma información para todos.
      </Cabecera>
      <div className="acciones filtros">
        <Opciones
          nombre="Módulo"
          valor={modulo}
          poner={(v) => (setModulo(v), setPagina(0))}
          opciones={[
            ["todos", "Todo"],
            ["tratos", "Escrow"],
            ["vales", "Sin conexión"],
            ["segundos", "Por segundo"],
            ["tandas", "Tandas"],
            ["recompensas", "Recompensas"],
            ["reputacion", "Reputación"],
            ["sello", "Integridad"],
          ]}
        />
        {c && <Opciones nombre="De quién" valor={mias} poner={(v) => (setMias(v), setPagina(0))} opciones={[["todas", "De todos"], ["mias", "Míos"]]} />}
      </div>
      <Panel>
        {!datos ? (
          <Cargando filas={8} />
        ) : lista.length === 0 ? (
          <Vacio titulo="Sin movimientos con este filtro" />
        ) : (
          <div className="tabla">
            <table className="plegable">
              <thead>
                <tr>
                  <th>Movimiento</th>
                  <th>Participan</th>
                  <th className="der">Monto</th>
                  <th>Cuándo</th>
                  <th>Bloque</th>
                  <th>Operación</th>
                </tr>
              </thead>
              <tbody>
                {ver.map((s) => {
                  const m = moduloDe(s.modulo);
                  const l = contar(s);
                  const ruta = rutaDe(s);
                  const quienes = [...new Set(s.quienes)].filter((q) => BigInt(q) !== 0n).slice(0, 2);
                  return (
                    <tr key={s.n} style={colorDe(m?.color ?? "--suave")}>
                      <td>
                        <span className="pila">
                          <span className="marcado">{m ? <m.Icono aria-hidden="true" /> : <CircleUser aria-hidden="true" />}</span>
                          {ruta ? (
                            <a className="fila" href={`#/app/${ruta}`}>
                              {l.texto}
                            </a>
                          ) : (
                            <strong>{l.texto}</strong>
                          )}
                        </span>
                      </td>
                      <td data-n="Participan">
                        {quienes.length > 0 && (
                          <span className="gente">
                            {quienes.map((q) => (
                              <Persona key={q} d={q} />
                            ))}
                          </span>
                        )}
                      </td>
                      <td className="der" data-n="Monto">
                        {montoDe(l)}
                      </td>
                      <td data-n="Cuándo" title={fechaLarga.format(s.t * 1000)}>
                        {hace(s.t)}
                      </td>
                      <td data-n="Bloque">
                        <span className="mono">{s.bloque}</span>
                      </td>
                      <td data-n="Operación">
                        <Dato valor={s.hash} largo={4} enlace={`#/app/actividad/${s.hash}`} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {paginas > 1 && (
        <div className="acciones paginas">
          <button className="boton claro chico" disabled={pagina === 0} onClick={() => setPagina(pagina - 1)}>
            Más nuevos
          </button>
          <span className="nota">
            {pagina + 1} de {paginas}
          </span>
          <button className="boton claro chico" disabled={pagina + 1 >= paginas} onClick={() => setPagina(pagina + 1)}>
            Más antiguos
          </button>
        </div>
      )}
    </>
  );
}

const NOMBRES: Record<string, string> = { dolar: "Dólar de prueba", cuenta: "Cuenta inteligente", fabrica: "Fábrica de cuentas", verificadores: "Verificadores" };
const corto = (v: unknown): string => {
  const t = typeof v === "bigint" ? v.toString() : typeof v === "object" ? JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)) : String(v);
  return t.length > 90 ? `${t.slice(0, 60)}…${t.slice(-16)}` : t;
};

/** La operación completa, decodificada: quién la envió, qué función llamó y qué cambió. */
function Operacion({ hash }: { hash: Hex }) {
  const direcciones = estado.usar((e) => e.info?.direcciones);
  const { datos, error } = useLectura(
    `op-${hash}`,
    async () => {
      const [tx, recibo] = await Promise.all([publico().getTransaction({ hash }), publico().getTransactionReceipt({ hash })]);
      const bloque = await publico().getBlock({ blockNumber: recibo.blockNumber });
      return { tx, recibo, t: Number(bloque.timestamp) };
    },
    60_000,
  );
  const quien = (d?: string | null): keyof typeof abis | undefined => (Object.entries(direcciones ?? {}).find(([, x]) => igual(x, d ?? ""))?.[0] as Contrato | undefined) ?? undefined;
  if (error && !datos) return <Vacio titulo="Esa operación no está en esta red" />;
  if (!datos) return <Cargando filas={6} />;
  const { tx, recibo, t } = datos;
  const destino = quien(tx.to);
  let funcion = "";
  for (const k of destino ? [destino] : (["cuenta"] as const)) {
    try {
      funcion = decodeFunctionData({ abi: abis[k] as unknown as Abi, data: tx.input }).functionName;
    } catch {
      // contrato que no es de KriptoNodo
    }
  }
  const eventos = recibo.logs.map((l) => {
    const de = quien(l.address) ?? "cuenta";
    try {
      const e = decodeEventLog({ abi: abis[de] as unknown as Abi, data: l.data, topics: l.topics });
      return { de, nombre: e.eventName ?? "Evento", args: (e.args ?? {}) as unknown as Record<string, unknown>, direccion: l.address };
    } catch {
      return { de, nombre: "Evento de otro contrato", args: {}, direccion: l.address };
    }
  });
  const nombreDe = (k: string) => moduloDe(k as Contrato)?.nombre ?? NOMBRES[k] ?? k;
  return (
    <>
      <Cabecera titulo="Operación" volver={["actividad", "Actividad"]}>
        <Dato valor={hash} largo={14} />
      </Cabecera>
      <div className="pares">
        <Panel titulo="Detalle">
          <Lineas
            datos={[
              ["Resultado", recibo.status === "success" ? <Estado key="r" tono="bien">Confirmada</Estado> : <Estado key="r" tono="mal">Rechazada</Estado>],
              ["Bloque", <span key="b" className="mono">{String(recibo.blockNumber)}</span>],
              ["Fecha", fechaLarga.format(t * 1000)],
              ["Enviada por", <Dato key="d" valor={tx.from} />],
              ["Contrato", tx.to ? <span key="c">{destino ? nombreDe(destino) : "Cuenta inteligente"} <Dato valor={tx.to} /></span> : "Creación de contrato"],
              ["Función", <code key="f">{funcion || tx.input.slice(0, 10)}</code>],
              ["Gas usado", Number(recibo.gasUsed).toLocaleString("es-NI")],
            ]}
          />
        </Panel>
        <Panel titulo={eventos.length === 1 ? "1 evento" : `${eventos.length} eventos`}>
          <div className="eventos">
            {eventos.map((e, i) => (
              <details key={i} open={eventos.length < 4 || (e.de !== "dolar" && e.de !== "cuenta")}>
                <summary>
                  {nombreDe(e.de)}: <code>{e.nombre}</code>
                </summary>
                <Lineas datos={Object.entries(e.args).map(([k, v]) => [k, <code key={k}>{corto(v)}</code>])} />
              </details>
            ))}
          </div>
        </Panel>
      </div>
    </>
  );
}
