import { useState } from "react";
import { useCuenta, useLectura } from "../nucleo/estado.ts";
import { cuando, dinero, igual, leerMonto } from "../nucleo/formato.ts";
import { probar, useIdentidad } from "../nucleo/identidad.ts";
import { operar, permiso } from "../nucleo/operar.ts";
import { ahora, leer, leerTodos } from "../nucleo/red.ts";
import { Accion, Cabecera, CampoMonto, CampoTexto, Cargando, Estado, Lineas, Opciones, Panel, Persona, Riel, Vacio } from "../piezas/piezas.tsx";
import { colorDe, NIVELES } from "./modulos.ts";
import { Registro } from "./Resumen.tsx";
import { VENCE_CON_GRACIA, type Oferta, type Prestamo } from "./tipos.ts";

const DIA = 86_400;
const TOPE = 200_000_000n;
const plazo = (s: number) => `${Math.round(s / DIA)} ${s === DIA ? "día" : "días"}`;
type Con<T> = { id: bigint; v: T };

export function Credito({ resto }: { resto: string }) {
  return resto === "prestar" ? <Prestar /> : <Lista />;
}

function Lista() {
  const c = useCuenta()!;
  const { datos } = useLectura(`credito-${c.id}`, async () => {
    const [ofertas, prestamos, porRetirar, pendiente] = await Promise.all([
      leerTodos<Oferta>("credito", "totalOfertas", "verOferta"),
      leerTodos<Prestamo>("credito", "totalPrestamos", "verPrestamo"),
      leer<bigint>("credito", "porRetirar", [c.direccion]),
      leer<bigint>("credito", "pendienteDe", [c.direccion]),
    ]);
    const debo = pendiente ? { id: pendiente, v: await leer<Prestamo>("credito", "verPrestamo", [pendiente]) } : null;
    return { ofertas, prestamos, porRetirar, debo };
  });
  const [cumple, programa] = [useIdentidad(0).mia, useIdentidad(1).mia];
  const debo = datos?.debo;
  const mios = datos?.prestamos.filter(({ v }) => igual(v.debe, c.direccion) && v.estado !== 0 && v.estado !== 2) ?? [];
  const abiertas = datos?.ofertas.filter(({ v }) => v.disponibles > 0) ?? [];
  const mias = datos?.ofertas.filter(({ v }) => igual(v.presta, c.direccion)) ?? [];

  return (
    <div style={colorDe("--m-credito")}>
      <Cabecera
        titulo="Crédito"
        acciones={
          <a className="boton claro" href="#/app/credito/prestar">
            Ofrecer un préstamo
          </a>
        }
      >
        Préstamos entre personas. En lugar de documentos o tarjeta, quien pide demuestra que cumple, sin decir quién es ni cuánto tiene.
      </Cabecera>
      {!datos ? (
        <Cargando filas={6} />
      ) : (
        <div className="rejilla">
          <div className="columna">
            {debo && <Deuda {...debo} />}
            <Panel titulo="Ofertas abiertas">
              {abiertas.length === 0 ? (
                <Vacio titulo="Nadie está prestando ahora">
                  <p className="nota">Cuando alguien publique una oferta aparecerá aquí con sus condiciones completas.</p>
                </Vacio>
              ) : (
                <div className="tabla">
                  <table className="plegable">
                    <thead>
                      <tr>
                        <th>Presta</th>
                        <th className="der">Recibes</th>
                        <th className="der">Devuelves</th>
                        <th className="der">Garantía</th>
                        <th>Plazo</th>
                        <th>Demuestras</th>
                        <th>
                          <span className="solo-lector">Acción</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {abiertas.map((x) => (
                        <Fila key={String(x.id)} {...x} identidad={x.v.nivel === 0 ? cumple : programa} debe={Boolean(debo)} />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
            <Registro modulo="credito" />
          </div>
          <div className="columna">
            {datos.porRetirar > 0n && (
              <Panel titulo="Dinero por retirar">
                <div className="formulario">
                  <p>Un envío de {dinero(datos.porRetirar)} no pudo llegar a tu cuenta y quedó guardado.</p>
                  <Accion hacer={() => operar(c, [{ contrato: "credito", funcion: "retirarPendiente", args: [] }], { titulo: "Retirar tu dinero", lineas: [["Vuelve a tu cuenta", dinero(datos.porRetirar)]], boton: "Retirar", hecho: "Dinero en tu cuenta" })}>Retirar</Accion>
                </div>
              </Panel>
            )}
            {mias.length > 0 && <Prestado ofertas={mias} prestamos={datos.prestamos.filter(({ v }) => igual(v.presta, c.direccion))} />}
            <Panel titulo="Cómo queda protegido">
              <Lineas
                datos={[
                  ["Quien presta ve", "Que perteneces al grupo"],
                  ["Quien presta no ve", "Quién eres ni tu saldo"],
                  ["Préstamos a la vez", "Uno por reputación"],
                  ["Sin garantía", `Hasta ${dinero(TOPE)}`],
                  ["Cargo", "Fijo, no crece con el atraso"],
                ]}
              />
            </Panel>
            {mios.length > 0 && (
              <Panel titulo="Tus préstamos anteriores">
                <ul className="simple">
                  {mios.map(({ id, v }) => (
                    <li key={String(id)}>
                      <span>
                        {dinero(v.monto)} <small>de</small> <Persona d={v.presta} />
                      </span>
                      <Estado tono={v.estado === 1 ? "bien" : "mal"}>{v.estado === 1 ? "Pagado" : "Pagado tarde"}</Estado>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Fila({ id, v, identidad, debe }: Con<Oferta> & { identidad: string | null; debe: boolean }) {
  const c = useCuenta()!;
  const pedir = () =>
    operar(
      c,
      async () => [
        ...(v.garantia ? [permiso("credito", v.garantia)] : []),
        { contrato: "credito", funcion: "pedir", args: [id, v.monto, await probar(v.nivel, await leer<bigint>("credito", "alcance"), c.direccion)] },
      ],
      {
        titulo: `Pedir ${dinero(v.monto)}`,
        lineas: [
          ["Recibes hoy", dinero(v.monto)],
          ...(v.garantia ? [["Dejas en garantía", dinero(v.garantia)] as [string, string]] : []),
          ["Devuelves", `${dinero(v.monto + v.cargo)} ${cuando(ahora() + v.plazo)}`],
          ["Demuestras", `${NIVELES[v.nivel]}, sin decir quién eres`],
        ],
        nota: `Tu reputación queda atada a esta cuenta para el crédito.${igual(identidad ?? "", c.direccion) ? " Es la misma cuenta de tu historial: si no quieres que se relacionen, pide desde otra cuenta tuya." : ""} Si no pagas a tiempo ${v.garantia ? "pierdes la garantía, " : ""}queda anotado y no podrás pedir otro hasta saldar.`,
        boton: `Pedir ${dinero(v.monto)}`,
        hecho: "El dinero ya está en tu cuenta",
      },
    );
  return (
    <tr>
      <td>
        <Persona d={v.presta} />
        <small>{v.nota}</small>
      </td>
      <td className="der" data-n="Recibes">
        <span>
          <strong>{dinero(v.monto)}</strong>
          <small>{v.disponibles === 1 ? "Queda 1" : `Quedan ${v.disponibles}`}</small>
        </span>
      </td>
      <td className="der" data-n="Devuelves">
        {dinero(v.monto + v.cargo)}
      </td>
      <td className="der" data-n="Garantía">
        {v.garantia ? dinero(v.garantia) : "Ninguna"}
      </td>
      <td className="sin-corte" data-n="Plazo">{plazo(v.plazo)}</td>
      <td data-n="Demuestras">{NIVELES[v.nivel]}</td>
      <td className="der">
        {igual(v.presta, c.direccion) ? (
          <Estado>Es tuya</Estado>
        ) : identidad ? (
          <Accion className="chico" disabled={debe} title={debe ? "Primero paga el que tienes" : undefined} hacer={pedir}>
            Pedir
          </Accion>
        ) : (
          <a className="boton claro chico" href="#/app/reputacion">
            Qué te falta
          </a>
        )}
      </td>
    </tr>
  );
}

function Deuda({ id, v: p }: Con<Prestamo>) {
  const c = useCuenta()!;
  const falta = p.total - p.pagado;
  const [monto, setMonto] = useState("");
  const m = monto.trim() ? leerMonto(monto) : falta;
  const paga = m && m > falta ? falta : m;
  const vencido = p.estado === 2;
  const tarde = !vencido && ahora() > Number(p.vence);
  return (
    <Panel titulo="Lo que debes" lado={<Estado tono={vencido || tarde ? "mal" : "bajo"}>{vencido ? "Vencido" : `Vence ${cuando(p.vence)}`}</Estado>}>
      <div className="pares">
        <div className="formulario">
          <div>
            <p className="numero">{dinero(falta)}</p>
            <p className="nota">
              de {dinero(p.total)}, a <Persona d={p.presta} />
            </p>
          </div>
          <Riel grueso partes={[{ monto: p.pagado, estado: "pagado" }, { monto: falta, estado: "bajo" }]} />
          <p className="nota">
            {vencido
              ? "Quedó anotado como promesa rota. Al terminar de pagar podrás volver a pedir."
              : tarde
                ? "Se pasó la fecha. Todavía tienes un día de gracia antes de que cuente como promesa rota."
                : p.garantia
                  ? `Al pagar todo recuperas tu garantía de ${dinero(p.garantia)}.`
                  : "Al pagar a tiempo sumas una promesa cumplida."}
          </p>
        </div>
        <div className="formulario">
          <CampoMonto nombre="Cuánto pagas" valor={monto} poner={setMonto} ayuda={monto.trim() ? undefined : `Vacío paga todo: ${dinero(falta)}`} error={m ? null : "Escribe un monto"} />
          <Accion
            disabled={!paga}
            hacer={async () => {
              const todo = paga === falta;
              const bien = await operar(c, [permiso("credito", paga!), { contrato: "credito", funcion: "pagar", args: [id, paga!] }], {
                titulo: todo ? "Terminar de pagar" : "Abonar al préstamo",
                lineas: [
                  ["Pagas", dinero(paga!)],
                  todo ? ["Vuelve tu garantía", dinero(p.garantia)] : ["Te quedaría", dinero(falta - paga!)],
                ],
                boton: `Pagar ${dinero(paga!)}`,
                hecho: todo ? "Préstamo pagado" : "Abono recibido",
              });
              if (bien) setMonto("");
            }}
          >
            {paga ? `Pagar ${dinero(paga)}` : "Pagar"}
          </Accion>
        </div>
      </div>
    </Panel>
  );
}

function Prestado({ ofertas, prestamos }: { ofertas: Con<Oferta>[]; prestamos: Con<Prestamo>[] }) {
  const c = useCuenta()!;
  const recibido = prestamos.reduce((s, { v }) => s + v.pagado, 0n);
  const fuera = prestamos.reduce((s, { v }) => s + (v.estado === 0 || v.estado === 2 ? v.total - v.pagado : 0n), 0n);
  return (
    <Panel titulo="Lo que prestaste">
      <Lineas
        datos={[
          ["Por cobrar", dinero(fuera)],
          ["Ya te pagaron", dinero(recibido)],
        ]}
      />
      <ul className="simple">
        {prestamos.map(({ id, v }) => {
          const vencible = v.estado === 0 && ahora() > VENCE_CON_GRACIA(v.vence);
          return (
            <li key={`p${id}`}>
              <span>
                <Persona d={v.debe} /> <small>{v.estado === 0 || v.estado === 2 ? `debe ${dinero(v.total - v.pagado)}` : `devolvió ${dinero(v.pagado)}`}</small>
              </span>
              {vencible ? (
                <Accion
                  className="chico"
                  hacer={() =>
                    operar(c, [{ contrato: "credito", funcion: "vencer", args: [id] }], {
                      titulo: "Marcar que no pagó",
                      lineas: [
                        ["Debe", dinero(v.total - v.pagado)],
                        ["Recibes de la garantía", dinero(v.garantia < v.total - v.pagado ? v.garantia : v.total - v.pagado)],
                      ],
                      nota: "Queda como promesa rota en su historial y no podrá pedir otro préstamo hasta saldar. Lo que falte puede pagarlo después.",
                      boton: "Marcar y cobrar",
                      hecho: "Quedó anotado",
                    })
                  }
                >
                  No pagó
                </Accion>
              ) : (
                <Estado tono={v.estado === 1 ? "bien" : v.estado === 2 ? "mal" : v.estado === 3 ? "neutro" : "bajo"}>
                  {v.estado === 0 ? `Vence ${cuando(v.vence)}` : ["", "Pagado", "Vencido", "Saldado"][v.estado]}
                </Estado>
              )}
            </li>
          );
        })}
        {ofertas
          .filter(({ v }) => v.disponibles > 0)
          .map(({ id, v }) => (
            <li key={`o${id}`}>
              <span>
                {v.disponibles} de {dinero(v.monto)} <small>sin tomar</small>
              </span>
              <Accion
                className="claro chico"
                hacer={() =>
                  operar(c, [{ contrato: "credito", funcion: "retirar", args: [id] }], {
                    titulo: "Retirar tu oferta",
                    lineas: [["Vuelve a tu cuenta", dinero(v.monto * BigInt(v.disponibles))]],
                    nota: "Los préstamos que ya entregaste siguen igual.",
                    boton: "Retirar",
                    hecho: "Oferta retirada",
                  })
                }
              >
                Retirar
              </Accion>
            </li>
          ))}
      </ul>
    </Panel>
  );
}

/** Como leerMonto, pero aquí dejarlo vacío o en cero es una respuesta válida. */
const oCero = (t: string) => (/^\s*(0+([.,]0*)?)?\s*$/.test(t) ? 0n : leerMonto(t));

function Prestar() {
  const c = useCuenta()!;
  const [monto, setMonto] = useState("");
  const [cargo, setCargo] = useState("");
  const [garantia, setGarantia] = useState("");
  const [dias, setDias] = useState("30");
  const [cupos, setCupos] = useState("1");
  const [nivel, setNivel] = useState<"0" | "1">("0");
  const [nota, setNota] = useState("");
  const [m, k, g, d, n] = [leerMonto(monto), oCero(cargo), oCero(garantia), Number(dias), Number(cupos)];
  const total = (m ?? 0n) + (k ?? 0n);
  const errorCargo = k === null ? "Escribe un monto" : m && k * 5n > m ? `Como mucho el 20%: ${dinero(m / 5n)}` : null;
  const errorGarantia =
    g === null ? "Escribe un monto" : g > total && m ? `No puede pasar de lo que se debe: ${dinero(total)}` : m && total > g + TOPE ? `Para prestar eso, pide al menos ${dinero(total - TOPE)}` : null;
  const bien = m && !errorCargo && !errorGarantia && Number.isInteger(d) && d >= 1 && d <= 180 && Number.isInteger(n) && n >= 1 && n <= 100;
  const deposito = (m ?? 0n) * BigInt(bien ? n : 0);

  return (
    <div style={colorDe("--m-credito")}>
      <Cabecera titulo="Ofrecer un préstamo" volver={["credito", "Crédito"]}>
        Depositas el dinero ahora y pones las condiciones. Lo que nadie tome lo puedes retirar cuando quieras.
      </Cabecera>
      <div className="rejilla">
        <Panel>
          <div className="formulario">
            <div className="pareja">
              <CampoMonto nombre="Prestas a cada persona" valor={monto} poner={setMonto} />
              <CampoMonto nombre="Cargo que te pagan" valor={cargo} poner={setCargo} error={errorCargo} ayuda="Fijo. Puede ser cero." />
            </div>
            <div className="pareja">
              <CampoMonto nombre="Garantía que pides" valor={garantia} poner={setGarantia} error={errorGarantia} ayuda="Vuelve a quien pide cuando paga." />
              <CampoTexto nombre="Días para pagar" valor={dias} poner={setDias} inputMode="numeric" error={Number.isInteger(d) && d >= 1 && d <= 180 ? null : "Entre 1 y 180"} />
            </div>
            <div className="campo">
              <span className="rotulo">Quién puede pedirlo</span>
              <Opciones nombre="Quién puede pedirlo" valor={nivel} poner={setNivel} opciones={[["0", "Quien cumple a tiempo"], ["1", "Quien desarrolla"]]} />
            </div>
            <div className="pareja">
              <CampoTexto nombre="Cuántas personas" valor={cupos} poner={setCupos} inputMode="numeric" error={Number.isInteger(n) && n >= 1 && n <= 100 ? null : "Entre 1 y 100"} />
              <CampoTexto nombre="Para qué es (opcional)" valor={nota} poner={setNota} maxLength={100} placeholder="Para surtir un negocio" />
            </div>
            <Accion
              disabled={!bien}
              hacer={async () => {
                const listo = await operar(
                  c,
                  [permiso("credito", deposito), { contrato: "credito", funcion: "publicar", args: [m!, k!, g!, d * DIA, n, Number(nivel), nota.trim()] }],
                  {
                    titulo: "Publicar tu oferta",
                    lineas: [
                      ["Depositas ahora", dinero(deposito)],
                      ["Te devuelven por préstamo", dinero(total)],
                      ["Puedes perder por préstamo", dinero(m! > g! ? m! - g! : 0n)],
                    ],
                    nota: "La reputación baja el riesgo, no lo quita. Presta solo lo que puedas perder.",
                    boton: `Depositar ${dinero(deposito)}`,
                    hecho: "Oferta publicada",
                  },
                );
                if (listo) location.hash = "#/app/credito";
              }}
            >
              Depositar y publicar
            </Accion>
          </div>
        </Panel>
        <Panel titulo="Lo que arriesgas">
          <div className="formulario">
            <Lineas
              datos={[
                ["Depositas ahora", dinero(deposito)],
                ["Ganas si todos pagan", dinero(bien ? k! * BigInt(n) : 0n)],
                ["Pierdes si nadie paga", bien ? dinero((m > g! ? m - g! : 0n) * BigInt(n)) : dinero(0n)],
              ]}
            />
            <p className="nota">
              Una reputación se gana cumpliendo con dos personas distintas, y alguien con paciencia podría fabricarla con cuentas propias. La
              garantía es lo único que te protege del todo.
            </p>
          </div>
        </Panel>
      </div>
    </div>
  );
}
