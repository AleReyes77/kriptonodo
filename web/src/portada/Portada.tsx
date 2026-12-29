import { useEffect, useRef, useState, type ReactNode } from "react";
import { BotonDeTema, encender } from "../app/App.tsx";
import { colorDe, MODULOS } from "../app/modulos.ts";
import { useActividad } from "../nucleo/actividad.ts";
import { estado } from "../nucleo/estado.ts";
import { dinero } from "../nucleo/formato.ts";
import { Balance, CAPAS, Leyenda } from "../piezas/Grafica.tsx";
import { Marca } from "../piezas/Marca.tsx";
import { Estado } from "../piezas/piezas.tsx";
import { DemoAcceso, DemoCredito, DemoEscrow, DemoRecompensa, DemoReputacion, DemoSegundo, DemoSitio, DemoTanda, DemoVale } from "./Demos.tsx";
import { Red } from "./Red.tsx";
import "./portada.css";

const DETALLE: Record<string, { titulo: string; texto: string; Demo: () => ReactNode }> = {
  escrow: {
    titulo: "Escrow que comprueba la entrega",
    texto: "El cliente deposita al inicio. Cada tramo se libera cuando se aprueba un Pull Request, cuando una API responde bien en producción o cuando se entrega un archivo cifrado.",
    Demo: DemoEscrow,
  },
  "sin-conexion": {
    titulo: "Pagos aunque no haya internet",
    texto: "Dos dispositivos se pasan una promesa de pago firmada, de pantalla a cámara o por texto. En cuanto uno recupera la conexión, se liquida en una red de bajo costo como Base o Polygon.",
    Demo: DemoVale,
  },
  "por-segundo": {
    titulo: "Pago por segundo real de uso",
    texto: "En lugar de una mensualidad, pones un tope y el dinero corre mientras usas el servicio. Al cerrar la pestaña el flujo se corta y el resto vuelve.",
    Demo: DemoSegundo,
  },
  integridad: {
    titulo: "Sitios que no se pueden suplantar",
    texto: "Cada firma lleva el dominio y la huella del código publicado en IPFS. Si alguien clona la página para robar, el contrato rechaza la firma antes de mover un centavo.",
    Demo: DemoSitio,
  },
  reputacion: {
    titulo: "Reputación sin entregar documentos",
    texto: "Demuestra que siempre pagas a tiempo o que eres desarrollador activo con una prueba de conocimiento cero. Con ella consigues crédito, contenido, descuentos y grupos sin revelar tu saldo ni tu identidad.",
    Demo: DemoReputacion,
  },
  credito: {
    titulo: "Crédito para quien cumple",
    texto: "Alguien deposita un préstamo y pone el cargo, el plazo y la garantía. Quien demuestra que cumple lo recibe al instante, sin documentos ni entrevista. Si no paga, pierde la garantía y queda anotado.",
    Demo: DemoCredito,
  },
  accesos: {
    titulo: "Contenido que se abre con hechos",
    texto: "Una guía, una plantilla o una herramienta reservada para quien cumple o para quien programa. El pase dura unos días y nadie sabe cuál miembro del grupo entró.",
    Demo: DemoAcceso,
  },
  tandas: {
    titulo: "Tandas y cuchubales auditables",
    texto: "El ahorro rotativo de siempre, con las reglas bloqueadas en código. Todos ven quién aportó, y nadie se puede ir con el dinero acumulado.",
    Demo: DemoTanda,
  },
  recompensas: {
    titulo: "Recompensas por código abierto",
    texto: "Cualquiera pone un premio sobre un error. La primera solución verificada cobra al instante, sin facturas ni trámites internacionales.",
    Demo: DemoRecompensa,
  },
};

/** Marca lo que entra en pantalla, una sola vez, para que aparezca. */
function useAparecer() {
  const raiz = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const o = new IntersectionObserver(
      (es) => {
        for (const e of es) {
          if (!e.isIntersecting) continue;
          e.target.classList.add("visto");
          o.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -12% 0px", threshold: 0.12 },
    );
    raiz.current!.querySelectorAll("[data-ver]").forEach((x) => o.observe(x));
    return () => o.disconnect();
  }, []);
  return raiz;
}

export function Portada({ abrir }: { abrir: (ruta: string) => void }) {
  const raiz = useAparecer();
  const ir = (ruta: string) => (e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    e.preventDefault();
    abrir(ruta);
  };
  const a = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  };
  useEffect(() => {
    document.title = "KriptoNodo: el dinero se mueve cuando el acuerdo se cumple";
    void encender();
  }, []);

  return (
    <div className="portada" ref={raiz}>
      <header className="cabezal">
        <a className="logo" href="#/" onClick={(e) => (e.preventDefault(), scrollTo({ top: 0, behavior: "smooth" }))}>
          <Marca tam={30} />
          KriptoNodo
        </a>
        <nav aria-label="Página">
          <a href="#modulos" onClick={a("modulos")}>
            Módulos
          </a>
          <a href="#red" onClick={a("red")}>
            Red en vivo
          </a>
          <a href="#seguridad" onClick={a("seguridad")}>
            Seguridad
          </a>
          <a href="#ruta" onClick={a("ruta")}>
            Hoja de ruta
          </a>
        </nav>
        <BotonDeTema />
        <a className="boton" href="#/app" onClick={ir("/app")}>
          Abrir consola
        </a>
      </header>

      <main>
        <section className="inicio">
          <h1>
            <span>El dinero se mueve</span> <span>cuando el acuerdo</span> <span>se cumple.</span>
          </h1>
          <div>
            <p>
              KriptoNodo reúne en un solo sistema los pagos, la seguridad y el ahorro entre personas que no necesitan conocerse. Las reglas viven
              en contratos inteligentes, sin nadie en medio que guarde los fondos.
            </p>
            <div className="acciones">
              <a className="boton" href="#/app" onClick={ir("/app")}>
                Abrir la consola
              </a>
              <a className="boton claro" href="#/app/contratos" onClick={ir("/app/contratos")}>
                Ver los contratos
              </a>
            </div>
          </div>
        </section>
        <Red />
        <Modulos ir={ir} />
        <EnVivo ir={ir} />

        <section className="seguridad" id="seguridad">
          <header>
            <h2>Quién puede tocar tu dinero</h2>
            <p>Todo sistema tiene partes en las que hay que confiar. Estas son las de KriptoNodo, sin adornos.</p>
          </header>
          <div className="tabla" tabIndex={0} role="region" aria-label="Permisos de cada parte">
            <table>
              <thead>
                <tr>
                  <th>Parte</th>
                  <th>Mover tus fondos</th>
                  <th>Cambiar las reglas</th>
                  <th>Lo que sí puede hacer</th>
                </tr>
              </thead>
              <tbody>
                {PARTES.map(([quien, mueve, cambia, puede]) => (
                  <tr key={quien}>
                    <th scope="row">{quien}</th>
                    <td data-n="Mover tus fondos">
                      <Estado tono={mueve === "No" ? "bien" : "bajo"}>{mueve}</Estado>
                    </td>
                    <td data-n="Cambiar las reglas">
                      <Estado tono={cambia === "No" ? "bien" : "bajo"}>{cambia}</Estado>
                    </td>
                    <td>{puede}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="ruta" id="ruta">
          <h2>De la web al teléfono</h2>
          <ol>
            {RUTA.map(([cuando, titulo, texto], i) => (
              <li key={titulo} data-ver="nodo" className={i === 0 ? "hoy" : ""}>
                <span>{cuando}</span>
                <h3>{titulo}</h3>
                <p>{texto}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="cierre-final">
          <Marca tam={72} />
          <h2>Pruébalo con dinero de prueba.</h2>
          <p>Crea una cuenta con tu huella o en este navegador. Recibes mil dólares de práctica y recorres los nueve módulos.</p>
          <a className="boton" href="#/app" onClick={ir("/app")}>
            Abrir la consola
          </a>
        </section>
      </main>
      <footer>
        <span className="logo">
          <Marca tam={24} />
          KriptoNodo
        </span>
        <p>Proyecto de demostración con moneda de prueba. Los contratos no han pasado una auditoría externa.</p>
      </footer>
    </div>
  );
}

function Modulos({ ir }: { ir: (r: string) => (e: React.MouseEvent) => void }) {
  const [viva, setViva] = useState(MODULOS[0].ruta);
  useEffect(() => {
    const o = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setViva((e.target as HTMLElement).dataset.modulo!)), { rootMargin: "-45% 0px -50% 0px" });
    document.querySelectorAll("[data-modulo]").forEach((x) => o.observe(x));
    return () => o.disconnect();
  }, []);
  return (
    <section className="modulos" id="modulos">
      <nav aria-label="Módulos">
        <h2>Nueve módulos, un solo sistema</h2>
        <ul>
          {MODULOS.map((m) => (
            <li key={m.ruta} style={colorDe(m.color)}>
              <a
                href={`#${m.ruta}`}
                aria-current={viva === m.ruta ? "true" : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  document.querySelector(`[data-modulo="${m.ruta}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
                }}
              >
                <m.Icono size={18} aria-hidden="true" />
                {m.nombre}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div>
        {MODULOS.map((m) => {
          const { titulo, texto, Demo } = DETALLE[m.ruta];
          return (
            <article key={m.ruta} data-modulo={m.ruta} style={colorDe(m.color)}>
              <div>
                <span className="marcado">
                  <m.Icono aria-hidden="true" />
                </span>
                <h3>{titulo}</h3>
                <p>{texto}</p>
                <a className="enlace" href={`#/app/${m.ruta}`} onClick={ir(`/app/${m.ruta}`)}>
                  Abrir {m.nombre.toLowerCase()}
                </a>
              </div>
              <div data-ver="corte">
                <Demo />
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function EnVivo({ ir }: { ir: (r: string) => (e: React.MouseEvent) => void }) {
  const info = estado.usar((e) => e.info);
  const { datos } = useActividad();
  if (!info || !datos) return null;
  const total = CAPAS.reduce((s, c) => s + BigInt(datos.fondos[c.m]), 0n);
  return (
    <section className="envivo" id="red">
      <div>
        <h2>Todo se puede comprobar</h2>
        <p>
          Estas cifras no salen de una base de datos nuestra. Se leen de los contratos en este momento
          {info.local ? ", en la red local de esta demostración" : ""}.
        </p>
        <dl>
          <div>
            <dt>Bajo contrato</dt>
            <dd>{dinero(total)}</dd>
          </div>
          <div>
            <dt>Operaciones</dt>
            <dd>{datos.total}</dd>
          </div>
          <div>
            <dt>Bloque</dt>
            <dd>{datos.bloque}</dd>
          </div>
        </dl>
        <a className="boton claro" href="#/app/actividad" onClick={ir("/app/actividad")}>
          Ver la actividad
        </a>
      </div>
      <div className="lamina">
        <Balance serie={datos.serie} fondos={datos.fondos} />
        <Leyenda />
      </div>
    </section>
  );
}

const PARTES: [string, string, string, string][] = [
  ["Tú", "Sí", "No", "Firmar con tu llave, y agregar o quitar llaves de tu cuenta."],
  ["Equipo de KriptoNodo", "No", "No", "Publicar versiones del sitio y detenerlo en una emergencia. Mientras esté detenido, las cuentas con llave no firman."],
  ["Servidor que paga el gas", "No", "No", "Enviar a la red lo que ya firmaste. Si se apaga, cualquiera puede enviarlo en su lugar."],
  ["Verificadores, dos de tres", "En parte", "No", "Dar por buena una entrega. En un escrow solo pueden pagar a la persona acordada; en una recompensa, señalan a quien la ganó."],
  ["La otra persona", "No", "No", "Cumplir y cobrar. Si no cumple a tiempo, recuperas lo que quedó. En un préstamo sin garantía completa, lo que falte se puede perder."],
];

const RUTA: [string, string, string][] = [
  ["Hoy", "Consola web instalable", "Funciona en la computadora y en el teléfono, se instala como aplicación y firma vales sin conexión."],
  ["Siguiente", "Red de pruebas pública", "Contratos en Base Sepolia con USDC de prueba, y el sitio servido desde IPFS."],
  ["Después", "Aplicación nativa", "Pagos sin conexión por Bluetooth entre teléfonos cercanos. El navegador todavía no permite eso, por eso hoy se usa el código en pantalla."],
  ["Antes de usar dinero real", "Auditoría externa", "Revisión independiente de los contratos y verificadores operados por organizaciones distintas."],
];
