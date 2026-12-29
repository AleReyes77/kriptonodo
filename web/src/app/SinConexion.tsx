import { ArrowDownLeft, ArrowUpRight, ScanLine } from "lucide-react";
import { useEffect, useState } from "react";
import { avisar, estado, useCuenta, useEnLinea, useLectura } from "../nucleo/estado.ts";
import { explicar } from "../nucleo/errores.ts";
import { buscarPersona, cuando, dinero, igual, leerMonto, nombreDe } from "../nucleo/formato.ts";
import { confirmar, cumplir, operar, permiso } from "../nucleo/operar.ts";
import { leer } from "../nucleo/red.ts";
import { desempacar, empacar, firmarVale, recibir, sincronizar, vales, type Guardado } from "../nucleo/vales.ts";
import { Accion, Cabecera, CampoMonto, CampoPersona, CampoTexto, copiar, Escaner, Estado, Interruptor, Lineas, Opciones, Panel, Persona, Qr, type Tono } from "../piezas/piezas.tsx";
import { colorDe } from "./modulos.ts";

const ESTADOS: Record<Guardado["estado"], string> = {
  pendiente: "Por liquidar",
  cobrado: "Cobrado",
  vencido: "Vencido",
  "sin-fondos": "Sin fondos suficientes",
  rechazado: "Rechazado",
};

const TONO: Record<Guardado["estado"], Tono> = { pendiente: "bajo", cobrado: "bien", vencido: "neutro", "sin-fondos": "mal", rechazado: "mal" };

export function SinConexion(_: { resto: string }) {
  const c = useCuenta()!;
  const enLinea = useEnLinea();
  const corte = estado.usar((e) => e.corte);
  const lista = vales.usar((v) => v.lista);
  const [lado, setLado] = useState<"pagar" | "cobrar">("pagar");
  const [abierto, setAbierto] = useState<Guardado | null>(null);

  const { datos } = useLectura(`bolsa-${c.id}`, async () => {
    const r = {
      bolsa: await leer<bigint>("vales", "bolsa", [c.direccion]),
      retiro: await leer<[bigint, bigint]>("vales", "retiro", [c.direccion]),
      deuda: await leer<bigint>("vales", "deudaTotal", [c.direccion]),
    };
    localStorage.setItem(`bolsa-${c.id}`, String(r.bolsa));
    return r;
  });
  // Sin señal se muestra lo último que se supo, menos lo que ya se firmó desde entonces.
  const conocida = datos?.bolsa ?? BigInt(localStorage.getItem(`bolsa-${c.id}`) ?? 0);
  const prometido = lista.filter((g) => g.lado === "firmado" && g.estado === "pendiente" && igual(g.vale.de, c.direccion)).reduce((s, g) => s + g.vale.monto, 0n);
  const libre = conocida > prometido ? conocida - prometido : 0n;

  const mios = lista.filter((g) => igual(g.lado === "firmado" ? g.vale.de : g.vale.para, c.direccion));

  return (
    <div style={colorDe("--m-vales")}>
      <Cabecera titulo="Pagos sin conexión">
        Firma un vale sin internet y pásalo de un dispositivo a otro. Se liquida en la red cuando cualquiera de los dos recupera la conexión.
      </Cabecera>
      <div className="rejilla">
        <div className="columna">
          {abierto && <ValeAbierto g={lista.find((x) => x.id === abierto.id && x.lado === abierto.lado) ?? abierto} cerrar={() => setAbierto(null)} />}
          <Panel titulo={<Opciones nombre="Qué quieres hacer" valor={lado} poner={setLado} opciones={[["pagar", "Pagar"], ["cobrar", "Cobrar"]]} />}>
            {lado === "pagar" ? <Pagar libre={libre} alFirmar={setAbierto} /> : <Cobrar />}
          </Panel>
          {mios.length > 0 && (
            <Panel titulo="Tus vales">
              <div className="tabla">
                <table className="plegable">
                  <thead>
                    <tr>
                      <th>Vale</th>
                      <th>Con</th>
                      <th className="der">Monto</th>
                      <th>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mios.map((g) => (
                      <tr key={g.id + g.lado} data-ir onClick={() => setAbierto(g)}>
                        <td>
                          <span className="pila">
                            <span className="marcado">{g.lado === "firmado" ? <ArrowUpRight aria-hidden="true" /> : <ArrowDownLeft aria-hidden="true" />}</span>
                            <span>
                              <button className="fila" onClick={(e) => (e.stopPropagation(), setAbierto(g))}>
                                {g.vale.nota || "Sin concepto"}
                              </button>
                              <small>{g.lado === "firmado" ? "Firmado por ti" : "Recibido"}</small>
                            </span>
                          </span>
                        </td>
                        <td data-n="Con">
                          <Persona d={g.lado === "firmado" ? g.vale.para : g.vale.de} />
                        </td>
                        <td className="der" data-n="Monto">
                          {dinero(g.vale.monto)}
                        </td>
                        <td data-n="Estado">
                          <Estado tono={TONO[g.estado]}>{ESTADOS[g.estado]}</Estado>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}
        </div>
        <div className="columna">
          <Panel titulo="Tu bolsa">
            <div className="formulario">
              <div>
                <p className="numero">{dinero(libre)}</p>
                <p className="nota">disponible para firmar vales</p>
              </div>
              <Lineas
                datos={[
                  ["En el contrato", dinero(conocida)],
                  ["Firmado sin liquidar", dinero(prometido)],
                ]}
              />
              {datos && datos.deuda > 0n && (
                <p className="fallo">Firmaste de más y debes {dinero(datos.deuda)}. Cuenta como promesa rota en tu reputación.</p>
              )}
              <Bolsa bolsa={conocida} retiro={datos?.retiro} enLinea={enLinea} />
            </div>
          </Panel>
          <Panel titulo="Conexión">
            <div className="formulario">
              <Estado tono={enLinea ? "bien" : "mal"}>{enLinea ? "En línea: los vales se liquidan solos" : "Sin conexión: los vales esperan aquí"}</Estado>
              <Interruptor
                nombre="Simular un corte de red"
                ayuda="Desconecta solo la consola, para probar el pago sin internet."
                valor={corte}
                poner={(v) => {
                  estado.poner({ corte: v });
                  if (!v) void sincronizar();
                }}
              />
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Pagar({ libre, alFirmar }: { libre: bigint; alFirmar: (g: Guardado) => void }) {
  const c = useCuenta()!;
  const [quien, setQuien] = useState("");
  const [monto, setMonto] = useState("");
  const [nota, setNota] = useState("");
  const [camara, setCamara] = useState(false);
  const [revisado, setRevisado] = useState(false);
  const persona = buscarPersona(quien);
  const m = leerMonto(monto);
  const errores = {
    quien: !persona ? "Elige a alguien, o lee su código" : igual(persona, c.direccion) ? "Ese eres tú" : null,
    monto: !m ? "Escribe un monto" : m > libre ? `Tu bolsa tiene ${dinero(libre)}. Cárgala antes de quedarte sin conexión.` : null,
  };

  const firmar = async () => {
    setRevisado(true);
    if (errores.quien || errores.monto || !persona || !m) return;
    const si = await confirmar({
      titulo: "Firmar un vale",
      lineas: [["Para", nombreDe(persona)], ["Monto", dinero(m)], ...(nota.trim() ? [["Por", nota.trim()] as [string, string]] : []), ["Vale por", "3 días"]],
      nota: "Un vale firmado no se puede cancelar. Solo lo puede romper quien lo recibe.",
      boton: `Firmar por ${dinero(m)}`,
    });
    if (!si) return;
    try {
      const g = await firmarVale(c, persona, m, nota.trim());
      setMonto("");
      setNota("");
      setRevisado(false);
      alFirmar(g);
    } catch (e) {
      avisar(explicar(e), true);
    }
  };

  return (
    <div className="formulario">
      {camara ? (
        <Escaner
          cerrar={() => setCamara(false)}
          alLeer={(t) => {
            setCamara(false);
            if (buscarPersona(t)) setQuien(t);
            else avisar("Ese código no es una dirección", true);
          }}
        />
      ) : (
        <>
          <CampoPersona nombre="A quién le pagas" valor={quien} poner={setQuien} error={revisado ? errores.quien : null} ayuda={<button type="button" className="enlace" onClick={() => setCamara(true)}>Leer su código con la cámara</button>} />
          <CampoMonto nombre="Cuánto" valor={monto} poner={setMonto} error={revisado || (m && errores.monto) ? errores.monto : null} />
          <CampoTexto nombre="Por qué (opcional)" valor={nota} poner={setNota} maxLength={40} placeholder="Dos quintales de café" />
          <Accion hacer={firmar}>Firmar vale</Accion>
        </>
      )}
    </div>
  );
}

function Cobrar() {
  const c = useCuenta()!;
  const [texto, setTexto] = useState("");
  const [camara, setCamara] = useState(false);
  const guardar = async (t: string) => {
    try {
      const { vale } = await desempacar(t);
      await recibir(c, t);
      setTexto("");
      setCamara(false);
      avisar(`Vale guardado: ${dinero(vale.monto)} de ${nombreDe(vale.de)}`);
    } catch (e) {
      setCamara(false);
      avisar(explicar(e), true);
    }
  };
  return (
    <div className="formulario">
      <p>Primero enseña tu código para que sepan a quién pagarle:</p>
      <Qr texto={c.direccion} nombre="Código con tu dirección" />
      {camara ? (
        <Escaner cerrar={() => setCamara(false)} alLeer={guardar} />
      ) : (
        <>
          <button className="boton" onClick={() => setCamara(true)}>
            <ScanLine size={18} aria-hidden="true" />
            Leer el vale con la cámara
          </button>
          <CampoTexto nombre="O pega el texto del vale" valor={texto} poner={setTexto} placeholder="KRIPTONODO1.…" spellCheck={false} />
          <Accion className="claro" disabled={!texto.trim()} hacer={() => guardar(texto)}>
            Guardar vale
          </Accion>
        </>
      )}
    </div>
  );
}

function Bolsa({ bolsa, retiro, enLinea }: { bolsa: bigint; retiro?: [bigint, bigint]; enLinea: boolean }) {
  const c = useCuenta()!;
  const [monto, setMonto] = useState("");
  const m = leerMonto(monto);
  if (!enLinea) return <p className="nota">Para cargarla o retirar necesitas conexión.</p>;
  const pedido = retiro && retiro[1] > 0n;
  const listo = pedido && Number(retiro[1]) <= Date.now() / 1000 + (estado.ver().info?.desfase ?? 0);
  return (
    <div className="formulario">
      <CampoMonto nombre="Monto" valor={monto} poner={setMonto} />
      <div className="acciones">
        <Accion
          disabled={!m}
          hacer={async () => {
            const bien = await operar(c, [permiso("vales", m!), { contrato: "vales", funcion: "cargar", args: [m!] }], { titulo: "Cargar tu bolsa", lineas: [["Apartas", dinero(m!)]], nota: "Queda en el contrato, a tu nombre. Retirarlo tarda 3 días, lo mismo que vive un vale.", boton: "Cargar", hecho: "Bolsa cargada" });
            if (bien) setMonto("");
          }}
        >
          Cargar
        </Accion>
        {bolsa > 0n && !pedido && (
          <Accion className="claro" disabled={!m || m > bolsa} hacer={() => operar(c, [{ contrato: "vales", funcion: "pedirRetiro", args: [m!] }], { titulo: "Pedir un retiro", lineas: [["Sacas", dinero(m!)], ["Disponible", "en 3 días"]], nota: "La espera protege a quien tenga un vale tuyo sin cobrar.", boton: "Pedir retiro", hecho: "Retiro pedido" })}>
            Retirar
          </Accion>
        )}
      </div>
      {pedido &&
        (listo ? (
          <Accion className="claro" hacer={() => operar(c, [{ contrato: "vales", funcion: "retirar", args: [] }], { titulo: "Terminar el retiro", lineas: [["Vuelve a tu cuenta", `hasta ${dinero(retiro[0])}`]], boton: "Retirar", hecho: "El dinero volvió a tu cuenta" })}>
            Terminar el retiro
          </Accion>
        ) : (
          <p className="nota">
            Tu retiro de {dinero(retiro[0])} estará listo {cuando(retiro[1])}.
          </p>
        ))}
    </div>
  );
}

function ValeAbierto({ g, cerrar }: { g: Guardado; cerrar: () => void }) {
  const c = useCuenta()!;
  const enLinea = useEnLinea();
  const [texto, setTexto] = useState("");
  useEffect(() => void empacar(g).then(setTexto), [g.id]);
  return (
    <section className="panel vale" aria-label="Vale">
      <div className="formulario">
        <Estado tono={TONO[g.estado]}>
          {ESTADOS[g.estado]}
          {g.estado === "pendiente" && `, vence ${cuando(g.vale.vence)}`}
        </Estado>
        <p className="numero">{dinero(g.vale.monto)}</p>
        <Lineas
          datos={[
            ["De", <Persona key="d" d={g.vale.de} />],
            ["Para", <Persona key="p" d={g.vale.para} />],
            ["Concepto", g.vale.nota || "Sin concepto"],
          ]}
        />
        {g.motivo && <p className="fallo">{g.motivo}</p>}
        <div className="acciones">
          {g.lado === "firmado" && (
            <button className="boton" onClick={async () => avisar((await copiar(texto)) ? "Vale copiado: pásalo por mensaje" : "No se pudo copiar", false)}>
              Copiar vale
            </button>
          )}
          {g.lado === "firmado" && typeof navigator.share === "function" && (
            <button className="boton claro" onClick={() => void navigator.share({ text: texto }).catch(() => {})}>
              Compartir
            </button>
          )}
          {g.estado === "pendiente" && enLinea && (
            <Accion className="claro" hacer={() => cumplir(sincronizar)}>
              Cobrar ahora
            </Accion>
          )}
          {g.lado === "recibido" && g.estado === "sin-fondos" && enLinea && (
            <Accion
              hacer={async () => {
                if (await operar(c, [{ contrato: "vales", funcion: "cobrarLoQueHaya", args: [g.vale, g.firma] }], { titulo: "Cobrar lo que haya", lineas: [["El vale es por", dinero(g.vale.monto)]], nota: "Recibes lo que quede en la bolsa. El resto queda como deuda pública y promesa rota de quien firmó.", boton: "Cobrar lo que haya", hecho: "Cobraste lo que había" })) await sincronizar();
              }}
            >
              Cobrar lo que haya
            </Accion>
          )}
          <button className="boton claro" onClick={cerrar}>
            Cerrar
          </button>
        </div>
        {g.lado === "firmado" && g.estado === "pendiente" && <p className="nota">Quien cobra debe leer este código o recibir el texto. Funciona aunque ninguno tenga internet.</p>}
      </div>
      {texto && g.lado === "firmado" && g.estado === "pendiente" && <Qr texto={texto} nombre="Código del vale" denso />}
    </section>
  );
}
