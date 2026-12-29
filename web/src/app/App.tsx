import {
  Activity,
  Bell,
  ChevronsUpDown,
  CircleAlert,
  CircleCheck,
  FileCode2,
  FlaskConical,
  House,
  Menu,
  Moon,
  PanelLeft,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cargarCuentas, revivirCuentas } from "../nucleo/cuenta.ts";
import { estado, useCuenta, useEnLinea, useLectura } from "../nucleo/estado.ts";
import { corta, dinero } from "../nucleo/formato.ts";
import { esClonDePractica, vigilar } from "../nucleo/guardia.ts";
import { usePendientes } from "../nucleo/pendientes.ts";
import { buscarRed, leer } from "../nucleo/red.ts";
import { cambiarTema, tema } from "../nucleo/tema.ts";
import { cargarVales, sincronizar } from "../nucleo/vales.ts";
import { Marca } from "../piezas/Marca.tsx";
import { Accion, Avatar, Cargando, Lineas, Panel } from "../piezas/piezas.tsx";
import { Accesos } from "./Accesos.tsx";
import { Actividad } from "./Actividad.tsx";
import { Banco } from "./Banco.tsx";
import { Contratos } from "./Contratos.tsx";
import { Credito } from "./Credito.tsx";
import { Entrar, MiCuenta } from "./Cuenta.tsx";
import { Escrow } from "./Escrow.tsx";
import { Integridad } from "./Integridad.tsx";
import { colorDe, MODULOS } from "./modulos.ts";
import { PorSegundo } from "./PorSegundo.tsx";
import { Recompensas } from "./Recompensas.tsx";
import { Reputacion } from "./Reputacion.tsx";
import { Resumen } from "./Resumen.tsx";
import { SinConexion } from "./SinConexion.tsx";
import { Tandas } from "./Tandas.tsx";
import "./app.css";

type Pantalla = (p: { resto: string }) => ReactNode;
/** Lo que cualquiera puede mirar sin cuenta, y lo que necesita una para tener sentido. */
const PUBLICAS: Record<string, Pantalla> = { "": Resumen, integridad: Integridad, actividad: Actividad, contratos: Contratos };
const PRIVADAS: Record<string, Pantalla> = {
  escrow: Escrow,
  "sin-conexion": SinConexion,
  "por-segundo": PorSegundo,
  reputacion: Reputacion,
  credito: Credito,
  accesos: Accesos,
  tandas: Tandas,
  recompensas: Recompensas,
  cuenta: MiCuenta,
};
const NOMBRES: Record<string, string> = {
  "": "Resumen",
  actividad: "Actividad",
  contratos: "Contratos",
  cuenta: "Cuenta",
  ...Object.fromEntries(MODULOS.map((m) => [m.ruta, m.nombre])),
};

let encendido = false;

/** Se enciende una sola vez, la primera vez que alguien abre la consola. */
export async function encender() {
  if (encendido) return;
  encendido = true;
  await cargarCuentas();
  await buscarRed();
  void vigilar();
  setInterval(() => void buscarRed(), 6000);
  setInterval(() => void sincronizar(), 5000);
  addEventListener("online", () => void buscarRed());
  addEventListener("offline", () => estado.poner({ conexion: "no" }));
}

export default function App({ ruta, salir }: { ruta: string; salir: () => void }) {
  const [, seccion = "", resto = ""] = ruta.split("/");
  const { info, conexion, guardia, cargadas } = estado.usar((e) => e);
  const cuenta = useCuenta();
  const enLinea = useEnLinea();
  const principal = useRef<HTMLElement>(null);
  const [angosta, setAngosta] = useState(() => localStorage.getItem("kriptonodo-lateral") === "si");
  const [menu, setMenu] = useState(false);
  const [banco, setBanco] = useState(false);

  useEffect(() => void encender(), []);

  // La red simulada empieza de cero en cada arranque: se rehacen las cuentas y se cambia de libreta de vales.
  useEffect(() => {
    if (!info) return;
    void cargarVales();
    if (conexion === "si") void revivirCuentas().catch(() => {});
  }, [info?.genesis, conexion === "si"]);

  // Al recuperar la conexión se vuelve a revisar el sitio y se liquida lo pendiente.
  useEffect(() => {
    if (!enLinea) return;
    void vigilar();
    void sincronizar();
  }, [enLinea, info?.genesis]);

  useLayoutEffect(() => {
    scrollTo({ top: 0, behavior: "instant" });
    setMenu(false);
    document.title = `${NOMBRES[seccion] ?? "Consola"} en KriptoNodo`;
  }, [ruta]);

  const alternar = () => {
    if (matchMedia("(max-width: 860px)").matches) return setMenu(!menu);
    localStorage.setItem("kriptonodo-lateral", angosta ? "no" : "si");
    setAngosta(!angosta);
  };

  const Publica = PUBLICAS[seccion];
  const Privada = PRIVADAS[seccion];
  const intruso = guardia.tipo === "copia" || guardia.tipo === "codigo" || guardia.tipo === "detenido";

  return (
    <div className={`app ${angosta ? "angosta" : ""} ${menu ? "menu" : ""}`}>
      <a className="saltar" href="#contenido" onClick={(e) => (e.preventDefault(), principal.current?.focus())}>
        Ir al contenido
      </a>
      <Lateral seccion={seccion} salir={salir} abrirBanco={info?.local && !esClonDePractica ? () => (setMenu(false), setBanco(true)) : undefined} />
      {menu && <button className="velo" aria-label="Cerrar el menú" onClick={() => setMenu(false)} />}

      <div className="cuerpo">
        <header className="barra">
          <button className="icono" aria-label="Mostrar u ocultar el menú" onClick={alternar}>
            <PanelLeft size={20} />
          </button>
          <p>{NOMBRES[seccion] ?? "Consola"}</p>
          <Guardian />
          <BotonDeTema />
          {cuenta && info && <Campana />}
        </header>

        {esClonDePractica && (
          <div className="franja mala" role="alert">
            <p>
              <strong>Estás en la copia falsa.</strong> Se ve igual, pero vive en otra dirección. Crea una cuenta e intenta mover dinero: el
              contrato lo va a rechazar.
            </p>
          </div>
        )}
        {intruso && (
          <div className="franja mala" role="alert">
            <p>
              <strong>
                {guardia.tipo === "copia"
                  ? "Esta dirección no está registrada como KriptoNodo."
                  : guardia.tipo === "codigo"
                    ? "El código de esta página no es el publicado."
                    : "El sitio está detenido por seguridad."}
              </strong>{" "}
              Puedes consultar, pero aquí no se firma nada.
            </p>
          </div>
        )}

        <main id="contenido" ref={principal} tabIndex={-1} key={seccion + (resto ? "/x" : "")}>
          {!info ? (
            conexion === "buscando" ? <Cargando filas={6} /> : <SinServidor />
          ) : Publica ? (
            <Publica resto={resto} />
          ) : !cargadas ? null : !Privada ? (
            <Resumen />
          ) : cuenta ? (
            <Privada resto={resto} />
          ) : (
            <Entrar />
          )}
        </main>
      </div>

      <Muelle seccion={seccion} abrir={() => setMenu(true)} />
      {info?.local && !esClonDePractica && <Banco abierto={banco} cerrar={() => setBanco(false)} />}
      <HojaDeFirma />
      <Avisos />
    </div>
  );
}

function Lateral({ seccion, salir, abrirBanco }: { seccion: string; salir: () => void; abrirBanco?: () => void }) {
  const { info, conexion, corte } = estado.usar((e) => e);
  const cuenta = useCuenta();
  const sinRed = corte || conexion !== "si";
  const Enlace = ({ ruta, nombre, Icono }: { ruta: string; nombre: string; Icono: LucideIcon }) => (
    <li>
      <a href={`#/app${ruta && `/${ruta}`}`} aria-current={seccion === ruta ? "page" : undefined} title={nombre}>
        <Icono aria-hidden="true" />
        <span>{nombre}</span>
      </a>
    </li>
  );
  return (
    <aside className="lateral">
      <a
        className="casa"
        href="#/"
        title="Ir a la portada"
        onClick={(e) => {
          e.preventDefault();
          salir();
        }}
      >
        <Marca tam={34} />
        <span>
          <strong>KriptoNodo</strong>
          <small role="status">
            <i className={`luz ${sinRed ? "no" : ""}`} aria-hidden="true" />
            {corte ? "Corte de prueba" : conexion === "si" ? (info?.local ? "Red local" : info?.cadena.nombre) : conexion === "no" ? "Sin conexión" : "Conectando"}
          </small>
        </span>
      </a>
      <nav aria-label="Secciones">
        <ul>
          <Enlace ruta="" nombre="Resumen" Icono={House} />
          <Enlace ruta="actividad" nombre="Actividad" Icono={Activity} />
          <Enlace ruta="contratos" nombre="Contratos" Icono={FileCode2} />
        </ul>
        {(["Pagos", "Reputación", "Comunidad", "Seguridad"] as const).map((g) => (
          <div key={g}>
            <h2>{g}</h2>
            <ul>
              {MODULOS.filter((m) => m.grupo === g).map((m) => (
                <Enlace key={m.ruta} {...m} />
              ))}
            </ul>
          </div>
        ))}
        {abrirBanco && (
          <>
            <h2>Desarrollo</h2>
            <ul>
              <li>
                <button onClick={abrirBanco} title="Banco de pruebas">
                  <FlaskConical aria-hidden="true" />
                  <span>Banco de pruebas</span>
                </button>
              </li>
            </ul>
          </>
        )}
      </nav>
      <a className="yo" href="#/app/cuenta" title={cuenta ? cuenta.nombre : "Crear cuenta"}>
        {cuenta ? (
          <>
            <Avatar d={cuenta.direccion} tam={36} />
            <span>
              <strong>{cuenta.nombre}</strong>
              {info ? <Saldo direccion={cuenta.direccion} /> : <small className="mono">{corta(cuenta.direccion)}</small>}
            </span>
            <ChevronsUpDown size={16} className="flechas" aria-hidden="true" />
          </>
        ) : (
          <>
            <Plus size={20} aria-hidden="true" />
            <span>
              <strong>Crear cuenta</strong>
              <small>Con huella, PIN o billetera</small>
            </span>
          </>
        )}
      </a>
    </aside>
  );
}

function Saldo({ direccion }: { direccion: string }) {
  const { datos } = useLectura(`saldo-${direccion}`, () => leer<bigint>("dolar", "balanceOf", [direccion]));
  return <small>{datos === undefined ? corta(direccion) : `${dinero(datos)} disponible`}</small>;
}

function Muelle({ seccion, abrir }: { seccion: string; abrir: () => void }) {
  const de = (r: string) => MODULOS.find((m) => m.ruta === r)!.Icono;
  const cuatro: [string, string, LucideIcon][] = [
    ["", "Resumen", House],
    ["escrow", "Escrow", de("escrow")],
    ["sin-conexion", "Pagar", de("sin-conexion")],
    ["tandas", "Tandas", de("tandas")],
  ];
  return (
    <nav className="muelle" aria-label="Accesos rápidos">
      {cuatro.map(([r, n, Icono]) => (
        <a key={r} href={`#/app${r && `/${r}`}`} aria-current={seccion === r ? "page" : undefined}>
          <Icono size={21} aria-hidden="true" />
          {n}
        </a>
      ))}
      <button onClick={abrir}>
        <Menu size={21} aria-hidden="true" />
        Más
      </button>
    </nav>
  );
}

const SITIO: Record<string, string> = {
  original: "Sitio verificado",
  "sin-red": "Verificado antes",
  revisando: "Verificando",
  "sin-huella": "Sin verificar",
  clon: "Copia falsa",
  copia: "Dirección desconocida",
  codigo: "Código alterado",
  detenido: "Sitio detenido",
};

function Guardian() {
  const tipo = estado.usar((e) => e.guardia.tipo);
  const malo = tipo === "clon" || tipo === "copia" || tipo === "codigo" || tipo === "detenido";
  const Icono = malo ? ShieldAlert : ShieldCheck;
  return (
    <a className={`pastilla ${malo ? "mal" : tipo === "original" ? "bien" : ""}`} href="#/app/integridad" title={SITIO[tipo]}>
      <Icono size={16} aria-hidden="true" />
      <span>{SITIO[tipo]}</span>
    </a>
  );
}

export function BotonDeTema() {
  const claro = tema.usar((t) => t.es === "claro");
  return (
    <button className="icono" onClick={cambiarTema} aria-label={claro ? "Usar tema oscuro" : "Usar tema claro"}>
      {claro ? <Sun size={20} /> : <Moon size={20} />}
    </button>
  );
}

function Campana() {
  const lista = usePendientes();
  const [abierta, setAbierta] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!abierta) return;
    const fuera = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !caja.current?.contains(e.target as Node)) setAbierta(false);
    };
    addEventListener("pointerdown", fuera);
    addEventListener("keydown", fuera);
    return () => (removeEventListener("pointerdown", fuera), removeEventListener("keydown", fuera));
  }, [abierta]);
  return (
    <div ref={caja} className="campana">
      <button className="icono" aria-expanded={abierta} aria-label={lista.length ? `${lista.length} pendientes` : "Sin pendientes"} onClick={() => setAbierta(!abierta)}>
        <Bell size={20} />
        {lista.length > 0 && <b>{lista.length}</b>}
      </button>
      {abierta && (
        <div className="desplegado">
          <h2>Te toca a ti</h2>
          {lista.length === 0 ? (
            <p className="nota">Nada pendiente por ahora.</p>
          ) : (
            <ul>
              {lista.map((p) => (
                <li key={p.clave} style={colorDe(p.color)}>
                  <a href={`#/app/${p.ruta}`} onClick={() => setAbierta(false)}>
                    <i aria-hidden="true" />
                    <span>
                      <strong>{p.que}</strong>
                      <small>{p.de}</small>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function SinServidor() {
  return (
    <Panel titulo="Falta encender el servidor">
      <div className="formulario">
        <p>
          La consola necesita el servidor de KriptoNodo para hablar con la red. Desde la carpeta del proyecto pulsa F5 en VS Code o corre{" "}
          <code>npm start</code>, y abre <strong>http://localhost:5610</strong>.
        </p>
        <Accion hacer={buscarRed}>Buscar otra vez</Accion>
      </div>
    </Panel>
  );
}

function HojaDeFirma() {
  const hoja = estado.usar((e) => e.hoja);
  const guardia = estado.usar((e) => e.guardia);
  const cuenta = useCuenta();
  const dialogo = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialogo.current;
    if (hoja && d && !d.open) d.showModal();
    if (!hoja && d?.open) d.close();
  }, [hoja]);
  const bien = guardia.tipo === "original";
  return (
    <dialog ref={dialogo} className="hoja" aria-labelledby="hoja-titulo" onCancel={(e) => (e.preventDefault(), hoja?.no())}>
      {hoja && (
        <>
          <h2 id="hoja-titulo">{hoja.titulo}</h2>
          <Lineas datos={hoja.lineas} />
          {hoja.nota && <p className="nota">{hoja.nota}</p>}
          <p className={`donde ${bien ? "" : "ojo"}`}>
            {bien ? <ShieldCheck size={18} aria-hidden="true" /> : <ShieldAlert size={18} aria-hidden="true" />}
            <span>
              Firmas en <strong>{location.host}</strong>
              {bien && ", sitio verificado"}
              {guardia.tipo === "sin-red" && ", sin conexión"}
              {guardia.tipo === "clon" && ", que no es la dirección de KriptoNodo"}.
            </span>
          </p>
          <div className="acciones">
            <button className="boton" onClick={hoja.si} autoFocus>
              {hoja.boton}
            </button>
            <button className="boton claro" onClick={hoja.no}>
              Cancelar
            </button>
          </div>
          {cuenta?.tipo === "dispositivo" && <p className="nota">Tu dispositivo te pedirá la huella, el rostro o el PIN.</p>}
        </>
      )}
    </dialog>
  );
}

function Avisos() {
  const avisos = estado.usar((e) => e.avisos);
  return (
    <div className="avisos" role="status" aria-live="polite">
      {avisos.map((a) => (
        <p key={a.id} className={a.malo ? "malo" : ""}>
          {a.malo ? <CircleAlert size={18} aria-hidden="true" /> : <CircleCheck size={18} aria-hidden="true" />}
          {a.texto}
        </p>
      ))}
    </div>
  );
}
