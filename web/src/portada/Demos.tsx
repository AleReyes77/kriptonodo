import { Check, CircleX, FileLock2, GitMerge, GitPullRequest, Globe, LockKeyhole, LockKeyholeOpen, ShieldCheck, Wallet, Wifi, WifiOff } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Avatar, Estado, Interruptor, Qr, Riel, type Parte } from "../piezas/piezas.tsx";

const usd = (v: number) => BigInt(Math.round(v * 1e6));
const DE = ["0x2a9b61c07fd3e84a5b1c9d0e7f46a8b3c2d1e0f9", "0x7c41fe9a03b2d8c56e7f1a0b9c8d7e6f5a4b3c2d", "0xe15d3c8b7a6f90412c3d4e5f6a7b8c9d0e1f2a3b", "0x94b07ea2d1c3f5866a7b8c9d0e1f2a3b4c5d6e7f", "0x5f82c6d1e0a9b7345c6d7e8f9a0b1c2d3e4f5a6b"];
const GENTE = ["Marta", "Elías", "Rosa", "Tomás", "Ileana"];

/** Corre los pasos de una demostración uno tras otro, y los corta si la persona se va. */
function usePasos(total: number, cada: number) {
  const [paso, setPaso] = useState(0);
  const reloj = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(reloj.current), []);
  const correr = () => {
    clearTimeout(reloj.current);
    setPaso(1);
    let i = 1;
    const sigue = () => {
      if (i >= total) return;
      setPaso(++i);
      reloj.current = setTimeout(sigue, cada);
    };
    reloj.current = setTimeout(sigue, cada);
  };
  return { paso, correr, limpiar: () => (clearTimeout(reloj.current), setPaso(0)), andando: paso > 0 && paso < total };
}

export function DemoEscrow() {
  const { paso, correr, limpiar, andando } = usePasos(4, 750);
  const partes: Parte[] = [
    { monto: usd(320), estado: "pagado" },
    { monto: usd(280), estado: paso >= 4 ? "pagado" : "bajo" },
    { monto: usd(200), estado: "bajo" },
  ];
  const tramos: [ReactNode, string, string][] = [
    [<GitPullRequest key="a" />, "Primera versión del panel", "$320.00"],
    [<Globe key="b" />, "API en producción responde 200", "$280.00"],
    [<FileLock2 key="c" />, "Archivo cifrado con los diseños", "$200.00"],
  ];
  return (
    <div className="demo">
      <header>
        <strong>Panel de pedidos</strong>
        <span>${paso >= 4 ? "600.00" : "320.00"} de $800.00 liberado</span>
      </header>
      <Riel grueso partes={partes} />
      <ul>
        {tramos.map(([icono, texto, monto], i) => (
          <li key={i} className={partes[i].estado}>
            {partes[i].estado === "pagado" ? <Check /> : icono}
            <span>{texto}</span>
            <strong>{monto}</strong>
          </li>
        ))}
      </ul>
      <div className="testigos" role="status">
        {[1, 2, 3].map((i) => (
          <Estado key={i} tono={i < 3 && paso > i ? "bien" : paso >= 1 && paso < 4 && i === paso ? "marca" : "neutro"}>
            Verificador {i}
          </Estado>
        ))}
        <small>{paso === 0 ? "Hacen falta dos firmas" : paso < 3 ? "Consultando la API por separado" : paso === 3 ? "Dos firmas de tres: suficiente" : "Tramo liberado en el contrato"}</small>
      </div>
      <button className="boton chico" disabled={andando} onClick={paso === 4 ? limpiar : correr}>
        {paso === 4 ? "Repetir" : "Comprobar la API"}
      </button>
    </div>
  );
}

export function DemoVale() {
  const [red, setRed] = useState(false);
  return (
    <div className="demo">
      <div className="telefonos">
        <div>
          <span className="cabecita">
            {red ? <Wifi /> : <WifiOff />} {red ? "En línea" : "Sin internet"}
          </span>
          <strong>Vale de $18.50</strong>
          <Qr texto="KRIPTONODO1.ejemplo-de-vale-firmado-sin-internet.18500000.3-dias" nombre="Código de un vale de ejemplo" />
          <small>Rosa firma con su llave</small>
        </div>
        <div>
          <span className="cabecita">
            {red ? <Wifi /> : <WifiOff />} {red ? "En línea" : "Sin internet"}
          </span>
          <strong>Recibido por Marta</strong>
          <p>Dos libras de café</p>
          <Estado tono={red ? "bien" : "bajo"}>{red ? "Liquidado en la red" : "Por liquidar"}</Estado>
          <Riel grueso partes={[{ monto: 1n, estado: red ? "pagado" : "bajo" }]} />
          <small>{red ? "El dinero ya está en su cuenta" : "Se cobra al volver la conexión"}</small>
        </div>
      </div>
      <Interruptor nombre="Vuelve la conexión" valor={red} poner={setRed} />
    </div>
  );
}

/** El contador se detiene de verdad al esconder la pestaña o al dejar de ver esta parte de la página. */
export function DemoSegundo() {
  const [s, setS] = useState(0);
  const [corre, setCorre] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let visible = false;
    let antes = 0;
    const revisar = () => {
      setCorre(visible && !document.hidden);
      antes = performance.now();
    };
    const o = new IntersectionObserver(([e]) => ((visible = e.isIntersecting), revisar()), { threshold: 0.6 });
    o.observe(caja.current!);
    document.addEventListener("visibilitychange", revisar);
    const r = setInterval(() => {
      const ahora = performance.now();
      if (visible && !document.hidden) setS((x) => x + (ahora - antes) / 1000);
      antes = ahora;
    }, 100);
    return () => (o.disconnect(), clearInterval(r), document.removeEventListener("visibilitychange", revisar));
  }, []);
  const costo = (s * 1.2) / 3600;
  return (
    <div className="demo" ref={caja}>
      <header>
        <strong>Curso de Solidity</strong>
        <span>$1.20 por hora</span>
      </header>
      <p className="contador" aria-hidden="true">
        ${costo.toFixed(6)}
      </p>
      <Riel grueso partes={[{ monto: BigInt(Math.max(1, Math.round(s * 10))), estado: "pagado" }, { monto: BigInt(Math.max(1, 1200 - Math.round(s * 10))), estado: "bajo" }]} />
      <Estado tono={corre ? "bien" : "bajo"}>{corre ? `Corriendo: ${Math.floor(s)} segundos firmados` : "Detenido: no estás mirando"}</Estado>
      <small>Cambia de pestaña o baja la página y vuelve: el contador no habrá avanzado.</small>
    </div>
  );
}

export function DemoSitio() {
  const [firma, setFirma] = useState<"" | "bien" | "mal">("");
  const ventana = (url: string, buena: boolean) => (
    <div className={`ventana ${firma === (buena ? "bien" : "mal") ? "elegida" : ""}`}>
      <span>
        <Globe /> {url}
      </span>
      <div>
        <small>Huella del código</small>
        <code>{buena ? "0x9f41c2…e07b" : "0x3bd806…51aa"}</code>
        <button className="boton chico" onClick={() => setFirma(buena ? "bien" : "mal")}>
          Firmar pago
        </button>
      </div>
    </div>
  );
  return (
    <div className="demo">
      <div className="ventanas">
        {ventana("kriptonodo.app", true)}
        {ventana("kript0nodo.app", false)}
      </div>
      <div className={`fallo-o-bien ${firma}`} role="status">
        {firma === "" && (
          <>
            <Wallet /> Las dos páginas se ven iguales. Firma en una para ver qué responde el contrato.
          </>
        )}
        {firma === "bien" && (
          <>
            <ShieldCheck /> Aceptada: dominio y huella coinciden con el registro.
          </>
        )}
        {firma === "mal" && (
          <>
            <CircleX /> Rechazada: ese dominio no está registrado. Tu dinero no se movió.
          </>
        )}
      </div>
    </div>
  );
}

export function DemoReputacion() {
  const [n, setN] = useState(0);
  return (
    <div className="demo">
      <div className="anonimos" aria-hidden="true">
        {Array.from({ length: 40 }, (_, i) => (
          <i key={i} className={n ? "duda" : ""} style={{ "--i": i } as React.CSSProperties} />
        ))}
      </div>
      <dl className="ve" role="status">
        <div>
          <dt>Cumple a tiempo</dt>
          <dd>{n ? <Estado tono="bien">Demostrado</Estado> : <Estado>Sin demostrar</Estado>}</dd>
        </div>
        <div>
          <dt>Nombre y documento</dt>
          <dd>No se piden</dd>
        </div>
        <div>
          <dt>Saldo e historial</dt>
          <dd>No se revelan</dd>
        </div>
        <div>
          <dt>Quién de los 40 fue</dt>
          <dd>{n ? "Imposible saberlo" : "Sin prueba todavía"}</dd>
        </div>
      </dl>
      <button className="boton chico" onClick={() => setN(n ? 0 : 1)}>
        {n ? "Repetir" : "Presentar la prueba"}
      </button>
    </div>
  );
}

export function DemoCredito() {
  const [fin, setFin] = useState<"" | "paga" | "falla">("");
  const filas: [string, string, string, string][] = [
    ["Recibe quien prestó", "Todavía nada", "$124.00", "$30.00 de la garantía"],
    ["Garantía de $30.00", "Guardada en el contrato", "Vuelve a quien pidió", "Pasa a quien prestó"],
    ["Historial de la cuenta", "Un préstamo abierto", "Una promesa cumplida", "Una promesa rota"],
    ["Pedir otro préstamo", "Al terminar este", "Cuando quiera", "Solo si salda la deuda"],
  ];
  return (
    <div className="demo">
      <header>
        <strong>Préstamo de $120.00</strong>
        <span>30 días, $4.00 de cargo</span>
      </header>
      <Riel grueso partes={fin === "falla" ? [{ monto: usd(30), estado: "pagado" }, { monto: usd(94), estado: "bajo" }] : [{ monto: usd(124), estado: fin ? "pagado" : "bajo" }]} />
      <dl className="ve" role="status">
        {filas.map(([que, antes, paga, falla]) => (
          <div key={que}>
            <dt>{que}</dt>
            <dd>{fin === "paga" ? paga : fin === "falla" ? falla : antes}</dd>
          </div>
        ))}
      </dl>
      <div className="acciones">
        <button className="boton chico" onClick={() => setFin("paga")}>
          Pagar a tiempo
        </button>
        <button className="boton claro chico" onClick={() => setFin("falla")}>
          Dejar que venza
        </button>
      </div>
    </div>
  );
}

export function DemoAcceso() {
  const [abierto, setAbierto] = useState(false);
  return (
    <div className="demo">
      <header>
        <strong>Pruebas para contratos de pago</strong>
        <span>Para desarrollo activo</span>
      </header>
      <div className={`reservado ${abierto ? "abierto" : ""}`}>
        <ul aria-hidden={!abierto}>
          {["Cobrar dos veces con la misma firma", "Reintentar cuando quien cobra rechaza el dinero", "Cerrar justo en el segundo del plazo"].map((t) => (
            <li key={t}>
              <Check />
              <span>{t}</span>
            </li>
          ))}
        </ul>
        <p role="status">
          {abierto ? <LockKeyholeOpen /> : <LockKeyhole />}
          {abierto ? "Abierto durante 30 días. Quien publicó ve una cuenta, no a la persona." : "Se abre con una prueba, sin correo ni tarjeta."}
        </p>
      </div>
      <button className="boton chico" onClick={() => setAbierto(!abierto)}>
        {abierto ? "Repetir" : "Demostrar que programo"}
      </button>
    </div>
  );
}

export function DemoTanda() {
  const [ronda, setRonda] = useState(1);
  return (
    <div className="demo">
      <header>
        <strong>Cuchubal del mercado</strong>
        <span>{ronda < 5 ? `Ronda ${ronda + 1} de 5` : "Terminada"}</span>
      </header>
      <table className="matriz">
        <thead>
          <tr>
            <th>Persona</th>
            {[1, 2, 3, 4, 5].map((r) => (
              <th key={r}>{r}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {GENTE.map((g, k) => (
            <tr key={g}>
              <td>
                <span className="persona">
                  <Avatar d={DE[k]} tam={20} /> {g}
                </span>
              </td>
              {[0, 1, 2, 3, 4].map((r) => (
                <td key={r}>
                  <span className={`celda ${r < ronda ? "si" : ""} ${k === r ? "recibe" : ""}`}>{r < ronda && <Check aria-hidden="true" />}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <small role="status">{ronda < 5 ? `Cada quien pone $60.00. En la ronda ${ronda + 1} recibe ${GENTE[ronda]}: $300.00.` : "Todos pusieron y todos recibieron. Las garantías vuelven."}</small>
      <button className="boton chico" onClick={() => setRonda(ronda < 5 ? ronda + 1 : 1)}>
        {ronda < 5 ? "Cerrar esta ronda" : "Repetir"}
      </button>
    </div>
  );
}

export function DemoRecompensa() {
  const { paso, correr, limpiar, andando } = usePasos(3, 800);
  const pasos: [ReactNode, string][] = [
    [<GitPullRequest key="a" />, "Pull Request con «Fixes #3» y la dirección de cobro"],
    [<GitMerge key="b" />, "El mantenedor lo fusiona en la rama principal"],
    [<Wallet key="c" />, "El contrato paga $75.00 a quien lo escribió"],
  ];
  return (
    <div className="demo">
      <header>
        <strong>El carrito se vacía al recargar</strong>
        <span>$75.00</span>
      </header>
      <Riel grueso partes={[{ monto: 1n, estado: paso >= 3 ? "pagado" : "bajo" }]} />
      <ul role="status">
        {pasos.map(([icono, texto], i) => (
          <li key={i} className={paso > i ? "pagado" : "bajo"}>
            {paso > i ? <Check /> : icono}
            <span>{texto}</span>
          </li>
        ))}
      </ul>
      <button className="boton chico" disabled={andando} onClick={paso === 3 ? limpiar : correr}>
        {paso === 3 ? "Repetir" : "Enviar la solución"}
      </button>
    </div>
  );
}
