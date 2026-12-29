import { Fingerprint, KeyRound, Wallet } from "lucide-react";
import { useState } from "react";
import {
  agregarOtraLlave,
  conectarExterna,
  crearDeDispositivo,
  crearDeNavegador,
  hayLlaveDeDispositivo,
  pedirDolares,
  recuperar,
  usar,
  verBilleteras,
} from "../nucleo/cuenta.ts";
import { estado, useCuenta, useLectura } from "../nucleo/estado.ts";
import { dinero } from "../nucleo/formato.ts";
import { cumplir } from "../nucleo/operar.ts";
import { leer, publico } from "../nucleo/red.ts";
import { abis } from "../../../compartido/abis.ts";
import { Accion, Avatar, Cabecera, Dato, Lineas, Panel, Qr } from "../piezas/piezas.tsx";

export function Entrar({ otra = false }: { otra?: boolean }) {
  const grifo = estado.usar((e) => e.info?.grifo);
  const [billeteras, setBilleteras] = useState<ReturnType<typeof verBilleteras> | null>(null);
  const con = (f: () => Promise<{ direccion: string }>) => () =>
    cumplir(async () => {
      const c = await f();
      if (grifo) await pedirDolares(c as Parameters<typeof pedirDolares>[0]);
    }, grifo ? undefined : "Tu cuenta está lista");

  return (
    <section className="entrar">
      {otra ? <h2>Agregar otra cuenta</h2> : <h1>Crea tu cuenta para operar</h1>}
      <p className="nota">
        No hay correo, contraseña ni frase secreta. La llave vive en tu dispositivo y firma por ti: KriptoNodo no la ve y no puede mover tu dinero.
        {grifo && " En esta red de prueba recibes 1,000 dólares de mentira para empezar."}
      </p>
      <div className="vias">
        <article className="panel">
          <Fingerprint size={26} aria-hidden="true" />
          <h3>Con huella, rostro o PIN</h3>
          <p>La más segura. Se sincroniza con tu cuenta de Google, Apple o Windows, y no funciona en sitios falsos.</p>
          <Accion hacer={con(crearDeDispositivo)} disabled={!hayLlaveDeDispositivo()}>
            Crear con mi dispositivo
          </Accion>
          {hayLlaveDeDispositivo() && (
            <Accion className="claro" hacer={con(recuperar)}>
              Ya tengo una llave
            </Accion>
          )}
        </article>
        <article className="panel">
          <KeyRound size={26} aria-hidden="true" />
          <h3>Solo en este navegador</h3>
          <p>La más rápida para probar. Si borras los datos del navegador, pierdes la cuenta.</p>
          <Accion className="claro" hacer={con(crearDeNavegador)}>
            Crear en este navegador
          </Accion>
        </article>
        <article className="panel">
          <Wallet size={26} aria-hidden="true" />
          <h3>Con mi billetera</h3>
          <p>MetaMask, Rabby y otras. Tú pagas la red y confirmas cada paso en tu billetera.</p>
          {billeteras === null ? (
            <button className="boton claro" onClick={() => setBilleteras(verBilleteras())}>
              Buscar mi billetera
            </button>
          ) : billeteras.length === 0 ? (
            <p role="status">No encontramos ninguna instalada en este navegador.</p>
          ) : (
            billeteras.map((b) => (
              <Accion key={b.id} className="claro" hacer={con(() => conectarExterna(b))}>
                {b.nombre}
              </Accion>
            ))
          )}
        </article>
      </div>
    </section>
  );
}

const TIPOS = { dispositivo: "Llave del dispositivo", navegador: "Llave de este navegador", externa: "Billetera de afuera" };

export function MiCuenta() {
  const c = useCuenta()!;
  const cuentas = estado.usar((e) => e.cuentas);
  const grifo = estado.usar((e) => e.info?.grifo);
  const [nueva, setNueva] = useState(false);
  const { datos } = useLectura(`cuenta-${c.id}`, async () => ({
    saldo: await leer<bigint>("dolar", "balanceOf", [c.direccion]),
    bolsa: await leer<bigint>("vales", "bolsa", [c.direccion]),
    pendiente: await leer<bigint>("tandas", "porRetirar", [c.direccion]),
    llaves:
      c.tipo === "externa"
        ? 1n
        : await publico().readContract({ address: c.direccion, abi: abis.cuenta, functionName: "llavesActivas" }),
  }));

  return (
    <>
      <Cabecera
        titulo={
          <span className="pila">
            <Avatar d={c.direccion} tam={44} />
            {c.nombre}
          </span>
        }
      />
      <div className="columna">
      <div className="pares">
        <Panel titulo="Recibir dinero">
          <div className="formulario">
            <Qr texto={c.direccion} nombre="Código con tu dirección" />
            <Dato valor={c.direccion} largo={12} />
          </div>
        </Panel>
        <Panel titulo="Saldos y llaves">
          <div className="formulario">
          <Lineas
            datos={[
              ["Disponible", datos ? dinero(datos.saldo) : "…"],
              ["Bolsa para vales", datos ? dinero(datos.bolsa) : "…"],
              ["Tipo de llave", TIPOS[c.tipo]],
              ["Llaves que la abren", datos ? String(datos.llaves) : "…"],
            ]}
          />
          <div className="acciones">
            {grifo && (
              <Accion hacer={() => cumplir(() => pedirDolares(c))}>
                Pedir dólares de prueba
              </Accion>
            )}
            {c.tipo !== "externa" && hayLlaveDeDispositivo() && (
              <Accion className="claro" hacer={() => cumplir(() => agregarOtraLlave(c), "Tu cuenta tiene una llave más")}>
                Agregar llave de respaldo
              </Accion>
            )}
          </div>
          {/* Casi siempre hay una sola: se muestra desde el inicio para que nada se mueva al cargar. */}
          {c.tipo === "navegador" && (datos?.llaves ?? 1n) === 1n && (
            <p className="nota">Esta cuenta tiene una sola llave y vive en este navegador. Agrega una de respaldo para no perderla.</p>
          )}
          </div>
        </Panel>
      </div>

      <Panel titulo="Cuentas en este dispositivo">
        <ul className="simple">
          {cuentas.map((x) => (
            <li key={x.id}>
              <span>
                <strong>{x.nombre}</strong> <small>{TIPOS[x.tipo]}</small>
              </span>
              {x.id === c.id ? <span>En uso</span> : <button className="boton claro chico" onClick={() => usar(x.id)}>Usar</button>}
            </li>
          ))}
        </ul>
        {nueva ? <Entrar otra /> : <button className="boton claro chico separado" onClick={() => setNueva(true)}>Agregar otra cuenta</button>}
      </Panel>
      </div>
    </>
  );
}
