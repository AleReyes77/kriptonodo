import { useEffect, useMemo, useRef, useState } from "react";
import type { Fondos, ModuloConFondos, Punto } from "../nucleo/actividad.ts";
import { dinero } from "../nucleo/formato.ts";
import { ahora } from "../nucleo/red.ts";

/** Orden fijo de las capas. Quitar una no cambia el color de las demás. */
export const CAPAS: { m: ModuloConFondos; nombre: string }[] = [
  { m: "tratos", nombre: "Escrow" },
  { m: "tandas", nombre: "Tandas" },
  { m: "vales", nombre: "Sin conexión" },
  { m: "recompensas", nombre: "Recompensas" },
  { m: "segundos", nombre: "Por segundo" },
  { m: "credito", nombre: "Crédito" },
];
const DIAS = 30;
const DIA = 86_400;
type Cierre = { t: number; v: number[]; total: number };

/** Saldo al cierre de cada uno de los últimos 30 días. */
function cierres(serie: Punto[], fondos: Fondos): Cierre[] {
  const hoy = ahora();
  const r: Cierre[] = [];
  let i = -1;
  for (let d = DIAS; d >= 0; d--) {
    const t = hoy - d * DIA;
    while (i + 1 < serie.length && serie[i + 1].t <= t) i++;
    const p = d === 0 ? fondos : serie[i];
    const v = CAPAS.map(({ m }) => (p ? Number(p[m]) / 1e6 : 0));
    r.push({ t, v, total: v.reduce((a, b) => a + b, 0) });
  }
  return r;
}

/** Curva que pasa por todos los puntos y nunca inventa un pico entre dos de ellos. */
function curva(p: [number, number][]): string {
  const n = p.length;
  const s = p.slice(1).map(([x, y], i) => (y - p[i][1]) / (x - p[i][0]));
  const m = p.map((_, i) => {
    if (i === 0) return s[0];
    if (i === n - 1) return s[n - 2];
    return s[i - 1] * s[i] <= 0 ? 0 : (2 * s[i - 1] * s[i]) / (s[i - 1] + s[i]);
  });
  let d = `${p[0][0]},${p[0][1]}`;
  for (let i = 1; i < n; i++) {
    const h = (p[i][0] - p[i - 1][0]) / 3;
    d += `C${p[i - 1][0] + h},${p[i - 1][1] + m[i - 1] * h} ${p[i][0] - h},${p[i][1] - m[i] * h} ${p[i][0]},${p[i][1]}`;
  }
  return d;
}

const redondo = (v: number) => {
  const e = 10 ** Math.floor(Math.log10(v));
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].find((x) => x * e >= v)! * e;
};
const fecha = new Intl.DateTimeFormat("es", { day: "numeric", month: "short" });
const usd = (v: number) => dinero(BigInt(Math.round(v * 1e6)));

export function Balance({ serie, fondos, tabla = false }: { serie: Punto[]; fondos: Fondos; tabla?: boolean }) {
  const caja = useRef<HTMLDivElement>(null);
  const [[w, h], medir] = useState([0, 0]);
  const [sobre, setSobre] = useState<number | null>(null);
  useEffect(() => {
    if (!caja.current) return;
    const o = new ResizeObserver(([e]) => medir([e.contentRect.width, e.contentRect.height]));
    o.observe(caja.current);
    return () => o.disconnect();
  }, [tabla]);
  const d = useMemo(() => cierres(serie, fondos), [serie, fondos]);

  if (tabla)
    return (
      <div className="tabla" style={{ maxHeight: "19rem" }} tabIndex={0} role="region" aria-label="Balance por día">
        <table>
          <thead>
            <tr>
              <th>Día</th>
              {CAPAS.map((c) => (
                <th key={c.m} className="der">
                  {c.nombre}
                </th>
              ))}
              <th className="der">Total</th>
            </tr>
          </thead>
          <tbody>
            {[...d].reverse().map((x) => (
              <tr key={x.t}>
                <td>{fecha.format(x.t * 1000)}</td>
                {x.v.map((v, i) => (
                  <td key={i} className="der">
                    {usd(v)}
                  </td>
                ))}
                <td className="der">{usd(x.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );

  const [izq, aba, arr] = [46, 24, 8];
  const tope = redondo(Math.max(1, ...d.map((x) => x.total)) * 1.04);
  const x = (i: number) => izq + (i / DIAS) * (w - izq - 2);
  const y = (v: number) => arr + (1 - v / tope) * (h - arr - aba);
  const lineas = CAPAS.map((_, k) => d.map((p, i): [number, number] => [x(i), y(p.v.slice(0, k + 1).reduce((a, b) => a + b, 0))]));
  const piso = d.map((_, i): [number, number] => [x(i), y(0)]);
  const mover = (px: number) => setSobre(Math.max(0, Math.min(DIAS, Math.round(((px - izq) / (w - izq)) * DIAS))));
  const marcas = w < 420 ? [3, 12, 21, 30] : [2, 9, 16, 23, 30];

  return (
    <div
      ref={caja}
      className="grafica"
      tabIndex={0}
      role="group"
      aria-label={`Balance bajo contrato en 30 días. Hoy: ${usd(d.at(-1)!.total)}. Usa las flechas para recorrer los días.`}
      onPointerMove={(e) => mover(e.clientX - e.currentTarget.getBoundingClientRect().left)}
      onPointerLeave={() => setSobre(null)}
      onBlur={() => setSobre(null)}
      onKeyDown={(e) => {
        const p = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (!p) return;
        e.preventDefault();
        setSobre(Math.max(0, Math.min(DIAS, (sobre ?? DIAS + 1) + p)));
      }}
    >
      {w > 0 && (
        <svg aria-hidden="true">
          <defs>
            {CAPAS.map((c) => (
              <linearGradient key={c.m} id={`capa-${c.m}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor={`var(--m-${c.m})`} stopOpacity="0.62" />
                <stop offset="1" stopColor={`var(--m-${c.m})`} stopOpacity="0.14" />
              </linearGradient>
            ))}
          </defs>
          {[0, 0.25, 0.5, 0.75, 1].map((k) => (
            <g key={k}>
              <line className="guia" x1={izq} x2={w} y1={y(tope * k)} y2={y(tope * k)} />
              <text x={izq - 10} y={y(tope * k)} dy="0.34em" textAnchor="end">
                {(tope * k).toLocaleString("es-NI", { maximumFractionDigits: 0 })}
              </text>
            </g>
          ))}
          {CAPAS.map((c, k) => {
            const arriba = lineas[k];
            const abajo = k ? lineas[k - 1] : piso;
            if (d.every((p) => p.v[k] === 0)) return null;
            return (
              <g key={c.m}>
                <path d={`M${curva(arriba)}L${curva([...abajo].reverse())}Z`} fill={`url(#capa-${c.m})`} />
                <path d={`M${curva(arriba)}`} fill="none" stroke={`var(--m-${c.m})`} strokeWidth="2" strokeLinejoin="round" />
              </g>
            );
          })}
          {marcas.map((i) => (
            <text key={i} x={x(i)} y={h - 4} textAnchor={i === DIAS ? "end" : "middle"}>
              {i === DIAS ? "hoy" : fecha.format(d[i].t * 1000)}
            </text>
          ))}
          {sobre !== null && (
            <g>
              <line className="cruz" x1={x(sobre)} x2={x(sobre)} y1={arr} y2={y(0)} />
              {CAPAS.map((c, k) => d[sobre].v[k] > 0 && <circle key={c.m} cx={x(sobre)} cy={lineas[k][sobre][1]} r="4.500" fill={`var(--m-${c.m})`} stroke="var(--panel)" strokeWidth="2" />)}
            </g>
          )}
        </svg>
      )}
      {sobre !== null && (
        <div className="globo" role="status" style={x(sobre) > w / 2 ? { right: w - x(sobre) + 14 } : { left: x(sobre) + 14 }}>
          <p>
            <span>{sobre === DIAS ? "Hoy" : fecha.format(d[sobre].t * 1000)}</span>
            {usd(d[sobre].total)}
          </p>
          {CAPAS.map((c, k) => d[sobre].v[k] > 0 && (
            <p key={c.m} style={{ "--m": `var(--m-${c.m})` } as React.CSSProperties}>
              <span>
                <i />
                {c.nombre}
              </span>
              {usd(d[sobre].v[k])}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

export const Leyenda = () => (
  <ul className="leyenda">
    {CAPAS.map((c) => (
      <li key={c.m} style={{ "--m": `var(--m-${c.m})` } as React.CSSProperties}>
        <i aria-hidden="true" />
        {c.nombre}
      </li>
    ))}
  </ul>
);
