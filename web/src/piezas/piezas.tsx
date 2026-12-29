import { Check, ChevronLeft, Copy } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { encode } from "uqr";
import { estado } from "../nucleo/estado.ts";
import { buscarPersona, corta, dinero, nombreDe } from "../nucleo/formato.ts";

// ——— Dinero bajo contrato ———

export type Parte = { monto: bigint; estado: "bajo" | "pagado" | "devuelto" };
const DICE = { bajo: "bajo contrato", pagado: "liberado", devuelto: "devuelto" };

/** El riel muestra cuánto sigue bajo contrato y cuánto ya se entregó. Es igual en todos los módulos. */
export function Riel({ partes, grueso = false }: { partes: Parte[]; grueso?: boolean }) {
  const total = partes.reduce((s, p) => s + p.monto, 0n);
  const suma = (e: Parte["estado"]) => partes.reduce((s, p) => s + (p.estado === e ? p.monto : 0n), 0n);
  const texto = (["bajo", "pagado", "devuelto"] as const).filter((e) => suma(e) > 0n).map((e) => `${dinero(suma(e))} ${DICE[e]}`).join(", ");
  return (
    <span className={`riel ${grueso ? "grueso" : ""}`} role="img" aria-label={texto || "Sin fondos"} title={texto}>
      {partes.map((p, i) => (
        <i key={i} className={p.estado} style={{ flexGrow: total ? Math.max(0.04, Number(p.monto) / Number(total)) : 1 }} />
      ))}
    </span>
  );
}

export type Tono = "neutro" | "bajo" | "bien" | "mal" | "marca";
export const Estado = ({ tono = "neutro", children }: { tono?: Tono; children: ReactNode }) => <span className={`estado ${tono}`}>{children}</span>;

// ——— Direcciones y huellas ———

/** Dibujo de 5×5 que sale de la dirección: dos parecidas se distinguen de un vistazo. */
export function Avatar({ d, tam = 24 }: { d: string; tam?: number }) {
  const h = d.toLowerCase().replace(/^0x/, "").padEnd(40, "0");
  const tono = parseInt(h.slice(0, 4), 16) % 360;
  let p = "";
  for (let y = 0; y < 5; y++)
    for (let x = 0; x < 3; x++) {
      if (parseInt(h[4 + y * 3 + x], 16) < 7) continue;
      p += `M${x} ${y}h1v1h-1z`;
      if (x < 2) p += `M${4 - x} ${y}h1v1h-1z`;
    }
  return (
    <svg className="avatar" width={tam} height={tam} viewBox="-1 -1 7 7" shapeRendering="crispEdges" aria-hidden="true">
      <rect x="-1" y="-1" width="7" height="7" fill={`oklch(0.42 0.07 ${tono})`} />
      <path d={p} fill={`oklch(0.84 0.09 ${tono})`} />
    </svg>
  );
}

export function Persona({ d, solo = false }: { d: string; solo?: boolean }) {
  estado.usar((e) => e.cuentas);
  const nombre = nombreDe(d);
  return (
    <span className="persona" title={d}>
      {!solo && <Avatar d={d} tam={20} />}
      <span className={nombre.startsWith("0x") ? "mono" : ""}>{nombre}</span>
    </span>
  );
}

export async function copiar(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    return false;
  }
}

/** Dato largo en su forma corta, con su botón para copiarlo entero. */
export function Dato({ valor, largo = 6, enlace }: { valor: string; largo?: number; enlace?: string }) {
  const [listo, setListo] = useState(false);
  const texto = valor.length > largo * 2 + 5 ? `${valor.slice(0, largo + 2)}…${valor.slice(-largo)}` : valor;
  return (
    <span className="dato">
      {enlace ? (
        <a className="mono" href={enlace} title={valor}>
          {texto}
        </a>
      ) : (
        <span className="mono" title={valor}>
          {texto}
        </span>
      )}
      <button
        type="button"
        aria-label={listo ? "Copiado" : `Copiar ${texto}`}
        onClick={async () => {
          if (!(await copiar(valor))) return;
          setListo(true);
          setTimeout(() => setListo(false), 1400);
        }}
      >
        {listo ? <Check size={14} /> : <Copy size={14} />}
      </button>
    </span>
  );
}

// ——— Estructura de página ———

export function Cabecera({ titulo, children, acciones, volver }: { titulo: ReactNode; children?: ReactNode; acciones?: ReactNode; volver?: [string, string] }) {
  return (
    <header className="cabeza">
      {volver && (
        <a className="volver" href={`#/app/${volver[0]}`}>
          <ChevronLeft size={16} aria-hidden="true" />
          {volver[1]}
        </a>
      )}
      <div>
        <div>
          <h1>{titulo}</h1>
          {children && <p>{children}</p>}
        </div>
        {acciones && <div className="acciones">{acciones}</div>}
      </div>
    </header>
  );
}

export function Panel({ titulo, lado, children, className = "" }: { titulo?: ReactNode; lado?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`panel ${className}`}>
      {titulo && (
        <header>
          <h2>{titulo}</h2>
          {lado}
        </header>
      )}
      {children}
    </section>
  );
}

export function Vacio({ titulo, children }: { titulo: string; children?: ReactNode }) {
  return (
    <div className="vacio">
      <h3>{titulo}</h3>
      {children}
    </div>
  );
}

/** Mientras llega el primer dato, el hueco ya tiene la forma de lo que viene. */
export function Cargando({ filas = 4 }: { filas?: number }) {
  const [tarda, setTarda] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setTarda(true), 8000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="cargando" role="status" aria-label="Leyendo la red">
      {tarda && <p className="nota">La red no ha respondido. Se vuelve a intentar cada pocos segundos.</p>}
      {Array.from({ length: filas }, (_, i) => (
        <i key={i} />
      ))}
    </div>
  );
}

export function Lineas({ datos }: { datos: [string, ReactNode][] }) {
  return (
    <dl className="lineas">
      {datos.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

// ——— Formularios ———

type PropsCampo = {
  nombre: string;
  ayuda?: ReactNode;
  error?: string | null;
  children: (id: string, describe: string | undefined) => ReactNode;
};

export function Campo({ nombre, ayuda, error, children }: PropsCampo) {
  const id = useId();
  const nota = error || ayuda;
  return (
    <div className={`campo ${error ? "mal" : ""}`}>
      <label htmlFor={id}>{nombre}</label>
      {children(id, nota ? `${id}-n` : undefined)}
      {nota && (
        <small id={`${id}-n`} role={error ? "alert" : undefined}>
          {nota}
        </small>
      )}
    </div>
  );
}

export function CampoTexto({
  nombre,
  valor,
  poner,
  ayuda,
  error,
  ...resto
}: { nombre: string; valor: string; poner: (v: string) => void; ayuda?: ReactNode; error?: string | null } & Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange"
>) {
  return (
    <Campo nombre={nombre} ayuda={ayuda} error={error}>
      {(id, d) => (
        <input id={id} aria-describedby={d} aria-invalid={Boolean(error)} value={valor} onChange={(e) => poner(e.target.value)} {...resto} />
      )}
    </Campo>
  );
}

export function CampoMonto(p: { nombre: string; valor: string; poner: (v: string) => void; ayuda?: ReactNode; error?: string | null }) {
  return (
    <Campo nombre={p.nombre} ayuda={p.ayuda} error={p.error}>
      {(id, d) => (
        <span className="con-signo">
          <input id={id} aria-describedby={d} aria-invalid={Boolean(p.error)} inputMode="decimal" autoComplete="off" value={p.valor} onChange={(e) => p.poner(e.target.value)} placeholder="0.00" />
          <span aria-hidden="true">USD</span>
        </span>
      )}
    </Campo>
  );
}

/** Acepta un nombre conocido o una dirección 0x… */
export function CampoPersona(p: { nombre: string; valor: string; poner: (v: string) => void; ayuda?: ReactNode; error?: string | null }) {
  const personas = estado.usar((e) => e.info?.personas) ?? [];
  const lista = useId();
  const quien = buscarPersona(p.valor);
  return (
    <Campo nombre={p.nombre} error={p.error} ayuda={quien && p.valor.length < 30 ? <span className="mono">{corta(quien)}</span> : p.ayuda}>
      {(id, d) => (
        <>
          <input id={id} aria-describedby={d} aria-invalid={Boolean(p.error)} list={lista} autoComplete="off" spellCheck={false} value={p.valor} onChange={(e) => p.poner(e.target.value)} placeholder="Nombre o dirección 0x…" />
          <datalist id={lista}>
            {personas.map((x) => (
              <option key={x.direccion} value={x.nombre} />
            ))}
          </datalist>
        </>
      )}
    </Campo>
  );
}

export function Interruptor({ nombre, ayuda, valor, poner }: { nombre: string; ayuda?: string; valor: boolean; poner: (v: boolean) => void }) {
  const id = useId();
  return (
    <div className="interruptor">
      <input type="checkbox" role="switch" id={id} checked={valor} aria-describedby={ayuda ? `${id}-n` : undefined} onChange={(e) => poner(e.target.checked)} />
      <label htmlFor={id}>{nombre}</label>
      {ayuda && <small id={`${id}-n`}>{ayuda}</small>}
    </div>
  );
}

/** Grupo de opciones excluyentes. */
export function Opciones<T extends string>({ nombre, valor, poner, opciones }: { nombre: string; valor: T; poner: (v: T) => void; opciones: [T, ReactNode][] }) {
  return (
    <div className="opciones" role="group" aria-label={nombre}>
      {opciones.map(([v, t]) => (
        <button key={v} type="button" aria-pressed={v === valor} onClick={() => poner(v)}>
          {t}
        </button>
      ))}
    </div>
  );
}

/** Botón que espera a que termine lo que empezó. */
export function Accion({ hacer, children, className = "", ...resto }: { hacer: () => Promise<unknown> } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const [ocupado, setOcupado] = useState(false);
  const vivo = useRef(true);
  useEffect(() => {
    vivo.current = true;
    return () => void (vivo.current = false);
  }, []);
  return (
    <button
      type="button"
      className={`boton ${className}`}
      {...resto}
      disabled={resto.disabled || ocupado}
      aria-busy={ocupado}
      onClick={async () => {
        setOcupado(true);
        try {
          await hacer();
        } finally {
          if (vivo.current) setOcupado(false);
        }
      }}
    >
      {ocupado && <span className="girando" aria-hidden="true" />}
      {children}
    </button>
  );
}

// ——— Códigos ———

export function Qr({ texto, nombre, denso }: { texto: string; nombre: string; denso?: boolean }) {
  const q = encode(texto, { ecc: denso ? "L" : "M", border: 2 });
  let d = "";
  q.data.forEach((fila, y) => fila.forEach((v, x) => v && (d += `M${x} ${y}h1v1h-1z`)));
  return (
    <svg className="qr" viewBox={`0 0 ${q.size} ${q.size}`} role="img" aria-label={nombre} shapeRendering="crispEdges">
      <rect width={q.size} height={q.size} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}

/** Lee códigos con la cámara, sin mandar la imagen a ningún lado. */
export function Escaner({ alLeer, cerrar }: { alLeer: (texto: string) => void; cerrar: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  const listo = useRef(alLeer);
  listo.current = alLeer;

  useEffect(() => {
    let vivo = true;
    let flujo: MediaStream | undefined;
    (async () => {
      try {
        flujo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      } catch {
        return setError("No se pudo usar la cámara. Dale permiso o pega el texto del vale.");
      }
      if (!vivo) return flujo.getTracks().forEach((t) => t.stop());
      const v = video.current!;
      v.srcObject = flujo;
      await v.play();
      const { default: jsQR } = await import("jsqr");
      const lienzo = document.createElement("canvas");
      const c = lienzo.getContext("2d", { willReadFrequently: true })!;
      const mirar = () => {
        if (!vivo) return;
        const escala = Math.min(1, 720 / v.videoWidth);
        lienzo.width = v.videoWidth * escala;
        lienzo.height = v.videoHeight * escala;
        if (lienzo.width) {
          c.drawImage(v, 0, 0, lienzo.width, lienzo.height);
          const r = jsQR(c.getImageData(0, 0, lienzo.width, lienzo.height).data, lienzo.width, lienzo.height);
          if (r?.data) return listo.current(r.data);
        }
        setTimeout(mirar, 160);
      };
      mirar();
    })();
    return () => {
      vivo = false;
      flujo?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="escaner">
      {error ? <p role="alert">{error}</p> : <video ref={video} playsInline muted aria-label="Cámara leyendo el código" />}
      <button className="boton claro" onClick={cerrar}>
        Cerrar cámara
      </button>
    </div>
  );
}
