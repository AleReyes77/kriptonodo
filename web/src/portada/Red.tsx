import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { colorDe, MODULOS } from "../app/modulos.ts";
import { Marca } from "../piezas/Marca.tsx";

type Paso = { ruta: string; senal: string; de: string; sale: string; a: string; llama: string; no?: boolean };

/** Lo que entra y lo que sale de cada módulo. Montos de ejemplo. */
const PASOS: Paso[] = [
  { ruta: "escrow", senal: "Pull Request aprobado", de: "GitHub", sale: "$320.00", a: "a quien programó", llama: "Tratos.soltar" },
  { ruta: "sin-conexion", senal: "Vale firmado sin internet", de: "Dos teléfonos", sale: "$18.50", a: "a quien vendió", llama: "ValesSinSenal.cobrar" },
  { ruta: "por-segundo", senal: "Pestaña cerrada en 04:12", de: "Navegador", sale: "$0.08", a: "por 252 segundos", llama: "PagoPorSegundo.cerrar" },
  { ruta: "integridad", senal: "Firma desde un sitio clonado", de: "Dominio falso", sale: "Rechazada", a: "no se mueve nada", llama: "SelloDeSitios.revisar", no: true },
  { ruta: "reputacion", senal: "Prueba: cumple a tiempo", de: "Anónimo", sale: "25% menos", a: "sin revelar quién es", llama: "Reputacion.aceptar" },
  { ruta: "credito", senal: "Prueba: siempre paga", de: "Cuenta nueva", sale: "$120.00", a: "prestados al instante", llama: "Credito.pedir" },
  { ruta: "accesos", senal: "Prueba: programa seguido", de: "Anónimo", sale: "Pase de 30 días", a: "a una guía reservada", llama: "Accesos.entrar" },
  { ruta: "tandas", senal: "Último aporte de la ronda", de: "Cinco personas", sale: "$300.00", a: "a quien le toca", llama: "Tandas.aportar" },
  { ruta: "recompensas", senal: "Solución fusionada", de: "Repositorio", sale: "$75.00", a: "a quien la escribió", llama: "Recompensas.pagar" },
];
const modulo = (r: string) => MODULOS.find((m) => m.ruta === r)!;
const IDA = 900;
const VUELTA = 900;

/** Las señales del mundo real llegan a un solo nodo, y el contrato decide qué se mueve. */
export function Red() {
  const caja = useRef<HTMLDivElement>(null);
  const trazos = useRef<SVGSVGElement>(null);
  const [lineas, setLineas] = useState<{ ida: string; vuelta: string }[]>([]);
  const [n, setN] = useState(0);
  const [fase, setFase] = useState<"ida" | "vuelta">("ida");
  const [manual, setManual] = useState(0);
  const quieto = useRef(matchMedia("(prefers-reduced-motion: reduce)").matches);

  useLayoutEffect(() => {
    const c = caja.current!;
    const medir = () => {
      const o = c.getBoundingClientRect();
      const centro = c.querySelector(".centro")!.getBoundingClientRect();
      const y0 = centro.top - o.top + centro.height / 2;
      const sale = (y: number) => y0 + (y - y0) * Math.min(1, (centro.height * 0.36) / (o.height / 2));
      setLineas(
        [...c.querySelectorAll<HTMLElement>(".senal")].map((s, i) => {
          const r = c.querySelectorAll<HTMLElement>(".salida")[i].getBoundingClientRect();
          const a = s.getBoundingClientRect();
          const [x1, y1] = [a.right - o.left, a.top - o.top + a.height / 2];
          const [x2, x3] = [centro.left - o.left, centro.right - o.left];
          const [x4, y4] = [r.left - o.left, r.top - o.top + r.height / 2];
          const m1 = (x2 - x1) * 0.5;
          const m2 = (x4 - x3) * 0.5;
          return {
            ida: `M${x1} ${y1}C${x1 + m1} ${y1} ${x2 - m1} ${sale(y1)} ${x2} ${sale(y1)}`,
            vuelta: `M${x3} ${sale(y4)}C${x3 + m2} ${sale(y4)} ${x4 - m2} ${y4} ${x4} ${y4}`,
          };
        }),
      );
    };
    medir();
    const o = new ResizeObserver(medir);
    o.observe(c);
    void document.fonts.ready.then(medir);
    return () => o.disconnect();
  }, []);

  // Un solo reloj para todo: mueve el paquete por la línea y cambia de fase al llegar.
  useEffect(() => {
    if (quieto.current || !lineas.length) return;
    const svg = trazos.current!;
    const punto = svg.querySelector<SVGGElement>(".paquete")!;
    const [ida, vuelta] = ["ida", "vuelta"].map((k) => svg.querySelector<SVGPathElement>(`[data-l="${k}${n}"]`)!);
    let cuadro = 0;
    let visible = true;
    let t = 0;
    let antes = performance.now();
    let en: "ida" | "vuelta" = "ida";
    setFase("ida");
    const suave = (k: number) => k * k * (3 - 2 * k);
    const correr = (ahora: number) => {
      if (visible) t += Math.min(50, ahora - antes);
      antes = ahora;
      if (t > IDA + 350 && en === "ida") setFase((en = "vuelta"));
      const linea = en === "ida" ? ida : vuelta;
      const k = en === "ida" ? Math.min(1, t / IDA) : Math.min(1, (t - IDA - 350) / VUELTA);
      const p = linea.getPointAtLength(linea.getTotalLength() * suave(k));
      punto.setAttribute("transform", `translate(${p.x} ${p.y})`);
      punto.style.opacity = k >= 1 ? "0" : "1";
      if (t > IDA + VUELTA + 1250) return setN((n + 1) % PASOS.length);
      cuadro = requestAnimationFrame(correr);
    };
    const o = new IntersectionObserver(([e]) => (visible = e.isIntersecting && !document.hidden));
    o.observe(svg);
    cuadro = requestAnimationFrame(correr);
    return () => (cancelAnimationFrame(cuadro), o.disconnect());
  }, [n, lineas, manual]);

  const p = PASOS[n];
  return (
    <div className="red" ref={caja} style={colorDe(modulo(p.ruta).color)}>
      <svg ref={trazos} className="trazos" aria-hidden="true">
        {lineas.map((l, i) => (
          <g key={i} className={i === n ? "viva" : ""} style={colorDe(modulo(PASOS[i].ruta).color)}>
            <path d={l.ida} data-l={`ida${i}`} />
            <path d={l.vuelta} data-l={`vuelta${i}`} className={fase === "vuelta" ? "ya" : "aun"} />
          </g>
        ))}
        <g className="paquete">
          <circle r="11" opacity="0.25" />
          <circle r="5" />
        </g>
      </svg>
      <ol className="senales">
        {PASOS.map((x, i) => {
          const m = modulo(x.ruta);
          return (
            <li key={x.ruta}>
              <button className={`senal ${i === n ? "viva" : ""}`} style={colorDe(m.color)} aria-pressed={i === n} onClick={() => (setN(i), setManual(manual + 1))}>
                <m.Icono aria-hidden="true" />
                <span>
                  {x.senal}
                  <small>{x.de}</small>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className={`centro ${fase}`}>
        <Marca tam={64} />
        <strong>{modulo(p.ruta).nombre}</strong>
        <code>{p.llama}()</code>
        <p>{fase === "ida" ? "Comprobando la condición" : p.no ? "El contrato rechaza la firma" : "Condición cumplida"}</p>
      </div>
      <ol className="salidas" aria-hidden="true">
        {PASOS.map((x, i) => (
          <li key={x.ruta}>
            <span className={`salida ${x.no ? "no" : ""} ${i === n && fase === "vuelta" ? "viva" : ""}`} style={colorDe(modulo(x.ruta).color)}>
              <strong>{x.sale}</strong>
              <small>{x.a}</small>
            </span>
          </li>
        ))}
      </ol>
      <p className="pie">Montos de ejemplo. Toca una señal para verla recorrer el sistema.</p>
    </div>
  );
}
