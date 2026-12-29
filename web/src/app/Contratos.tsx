import { abis } from "../../../compartido/abis.ts";
import { estado, useLectura } from "../nucleo/estado.ts";
import { dinero } from "../nucleo/formato.ts";
import { leer, publico, type Contrato } from "../nucleo/red.ts";
import { Cabecera, Cargando, Dato, Lineas, Panel } from "../piezas/piezas.tsx";
import { colorDe, moduloDe } from "./modulos.ts";

const QUE: Record<Contrato, [string, string]> = {
  tratos: ["Escrow", "Guarda el depósito y libera cada tramo cuando dos verificadores confirman la entrega."],
  vales: ["Pagos sin conexión", "Guarda la bolsa de cada persona y liquida los vales firmados sin internet."],
  segundos: ["Pago por segundo", "Guarda el tope de cada sesión y cobra solo los segundos firmados."],
  tandas: ["Tandas", "Guarda aportes y garantías, y entrega cada ronda a quien le toca."],
  recompensas: ["Recompensas", "Guarda el premio de cada error hasta que se fusiona la solución."],
  reputacion: ["Reputación", "Anota promesas cumplidas y acepta pruebas de conocimiento cero."],
  credito: ["Crédito", "Guarda lo que se ofrece en préstamo y las garantías, y anota quién pagó a tiempo."],
  accesos: ["Accesos", "Entrega pases con vencimiento a quien demuestra una reputación."],
  sello: ["Integridad web", "Registra el dominio y la huella del código de cada sitio."],
  fabrica: ["Fábrica de cuentas", "Crea la cuenta inteligente de cada persona a partir de su llave."],
  verificadores: ["Verificadores", "Define quién puede confirmar entregas y cuántas firmas hacen falta."],
  dolar: ["Dólar de prueba", "Moneda de práctica con seis decimales, como USDC."],
};
const ORDEN = Object.keys(QUE) as Contrato[];
const CON_FONDOS = new Set<Contrato>(["tratos", "vales", "segundos", "tandas", "recompensas", "credito"]);

export function Contratos() {
  const info = estado.usar((e) => e.info)!;
  const { datos } = useLectura("contratos", async () => {
    const [minimo, ...filas] = await Promise.all([
      leer<bigint | number>("verificadores", "MINIMO").catch(() => 2),
      ...ORDEN.map(async (c) => ({
        c,
        bytes: ((await publico().getCode({ address: info.direcciones[c] }))?.length ?? 2) / 2 - 1,
        fondos: CON_FONDOS.has(c) ? await leer<bigint>("dolar", "balanceOf", [info.direcciones[c]]) : null,
      })),
    ]);
    return { minimo: Number(minimo), filas: filas as { c: Contrato; bytes: number; fondos: bigint | null }[] };
  });
  return (
    <>
      <Cabecera titulo="Contratos">Las reglas del sistema viven aquí. Ninguno de estos contratos tiene una función para que KriptoNodo retire el dinero de otros.</Cabecera>
      <div className="rejilla">
        <Panel>
          {!datos ? (
            <Cargando filas={8} />
          ) : (
            <div className="tabla">
              <table className="plegable">
                <thead>
                  <tr>
                    <th>Contrato</th>
                    <th>Dirección</th>
                    <th className="der">Fondos</th>
                    <th className="der">Código</th>
                  </tr>
                </thead>
                <tbody>
                  {datos.filas.map(({ c, bytes, fondos }) => {
                    const m = moduloDe(c);
                    return (
                      <tr key={c} style={colorDe(m?.color ?? "--suave")}>
                        <td>
                          <strong>{QUE[c][0]}</strong>
                          <small>{QUE[c][1]}</small>
                        </td>
                        <td data-n="Dirección">
                          <Dato valor={info.direcciones[c]} enlace={info.explorador ? `${info.explorador}/address/${info.direcciones[c]}` : undefined} />
                        </td>
                        <td className="der" data-n="Fondos">
                          {fondos === null ? "" : dinero(fondos)}
                        </td>
                        <td className="der" data-n="Código">
                          {(bytes / 1024).toFixed(1)} KB
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <div className="columna">
          <Panel titulo="Red">
            <Lineas
              datos={[
                ["Nombre", info.local ? "Red local simulada" : info.cadena.nombre],
                ["Identificador", <span key="i" className="mono">{info.cadena.id}</span>],
                ["Verificadores", datos ? `${datos.minimo} de ${info.testigos} firmas` : "…"],
                ["Paga el gas", <Dato key="g" valor={info.relevo} />],
                ["Lenguaje", "Solidity 0.8.30"],
              ]}
            />
          </Panel>
          <Panel titulo="Funciones por contrato">
            <div className="eventos">
              {ORDEN.filter((c) => moduloDe(c)).map((c) => {
                const escribe = (abis[c] as readonly { type: string; name?: string; stateMutability?: string; inputs?: readonly { type: string }[] }[]).filter(
                  (f) => f.type === "function" && f.stateMutability === "nonpayable",
                );
                return (
                  <details key={c}>
                    <summary>
                      {QUE[c][0]} ({escribe.length})
                    </summary>
                    <ul className="funciones">
                      {escribe.map((f, i) => (
                        <li key={i}>
                          <code>
                            {f.name}({f.inputs?.map((x) => x.type.replace("uint256", "uint").replace("tuple", "struct")).join(", ")})
                          </code>
                        </li>
                      ))}
                    </ul>
                  </details>
                );
              })}
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
