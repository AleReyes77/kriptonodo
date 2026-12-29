import { Check, X } from "lucide-react";
import { useState } from "react";
import type { Address } from "viem";
import { abis } from "../../../compartido/abis.ts";
import { avisar, estado, useCuenta, useLectura } from "../nucleo/estado.ts";
import { compromisoDe, probar, restaurar, SALIO, secretoDe, useIdentidad } from "../nucleo/identidad.ts";
import { cumplir, operar } from "../nucleo/operar.ts";
import { dirDe, leer, publico } from "../nucleo/red.ts";
import { Accion, Cabecera, CampoTexto, Cargando, copiar, Dato, Estado, Lineas, Panel, Persona } from "../piezas/piezas.tsx";
import { colorDe } from "./modulos.ts";

type Historial = { cumplidas: number; rotas: number; personas: number; codigo: number };
const CLASES = ["Pago", "Entrega", "Código"];
const NIVELES = [
  { nombre: "Cumple a tiempo" },
  { nombre: "Desarrollo activo" },
];

export function Reputacion(_: { resto: string }) {
  const c = useCuenta()!;
  const { datos } = useLectura(`historial-${c.id}`, async () => {
    const [h, eventos] = await Promise.all([
      leer<Historial>("reputacion", "historial", [c.direccion]),
      publico().getContractEvents({
        address: dirDe("reputacion"),
        abi: abis.reputacion,
        eventName: "PromesaAnotada",
        args: { quien: c.direccion },
        fromBlock: BigInt(estado.ver().info!.desdeBloque),
      }),
    ]);
    return { h, promesas: eventos.map((e) => e.args as { conQuien: Address; clase: number; cumplida: boolean }).reverse() };
  });
  const h = datos?.h;

  return (
    <div style={colorDe("--m-reputacion")}>
      <Cabecera titulo="Reputación">
        Se construye sola cuando cumples. Después puedes demostrarla con una prueba de conocimiento cero: sin mostrar tu nombre, tu saldo, tu
        cuenta ni un documento.
      </Cabecera>
      {!h ? (
        <Cargando filas={5} />
      ) : (
        <div className="rejilla">
          <div className="columna">
            <div className="pares">
              {NIVELES.map((_, n) => (
                <Grupo key={n} nivel={n} h={h} />
              ))}
            </div>
            <Demostrar />
          </div>
          <div className="columna">
            <Panel titulo="Tu historial">
              <div className="formulario">
                <div>
                  <p className="numero">{h.cumplidas}</p>
                  <p className="nota">{h.cumplidas === 1 ? "promesa cumplida" : "promesas cumplidas"}</p>
                </div>
                <Lineas
                  datos={[
                    ["Personas distintas", String(h.personas)],
                    ["Entregas de código", String(h.codigo)],
                    ["Sin cumplir", h.rotas ? <Estado key="r" tono="mal">{h.rotas}</Estado> : "0"],
                  ]}
                />
              </div>
            </Panel>
            {datos.promesas.length > 0 && (
              <Panel titulo="Promesas anotadas">
                <ul className="simple">
                  {datos.promesas.slice(0, 12).map((p, i) => (
                    <li key={i}>
                      <span>
                        <Persona d={p.conQuien} /> <small>{CLASES[p.clase]}</small>
                      </span>
                      <Estado tono={p.cumplida ? "bien" : "mal"}>{p.cumplida ? "Cumplida" : "Sin cumplir"}</Estado>
                    </li>
                  ))}
                </ul>
                <p className="nota separado">Esta lista es pública. Lo que nadie puede saber es que una prueba salió de ti.</p>
              </Panel>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Grupo({ nivel, h }: { nivel: number; h: Historial }) {
  const c = useCuenta()!;
  const { datos } = useLectura(`grupo-${nivel}-${c.id}`, async () => ({
    tamano: Number(await leer<bigint>("reputacion", "tamano", [nivel])),
    mio: await leer<bigint>("reputacion", "compromisoDe", [nivel, c.direccion]),
    alcanza: await leer<boolean>("reputacion", "alcanza", [nivel, c.direccion]),
  }));
  const dentro = datos && datos.mio !== 0n && datos.mio !== SALIO;
  const pide: [string, boolean][] =
    nivel === 0
      ? [
          [`3 promesas cumplidas (llevas ${h.cumplidas})`, h.cumplidas >= 3],
          [`2 personas distintas (llevas ${h.personas})`, h.personas >= 2],
          ["Ninguna sin cumplir", h.rotas === 0],
        ]
      : [["1 entrega por Pull Request o recompensa resuelta", h.codigo > 0]];

  return (
    <Panel titulo={NIVELES[nivel].nombre} lado={dentro ? <Estado tono="bien">Estás dentro</Estado> : undefined}>
      <div className="formulario">
      <ul className="requisitos">
        {pide.map(([texto, si]) => (
          <li key={texto} className={si ? "si" : ""}>
            {si ? <Check size={17} aria-label="Cumplido" /> : <X size={17} aria-label="Falta" />}
            {texto}
          </li>
        ))}
      </ul>
      <p className="nota">
        {datos ? datos.tamano : "…"} {datos?.tamano === 1 ? "persona" : "personas"} en el grupo.{" "}
        {dentro && (datos.tamano > 1 ? `Al demostrarlo podrías ser cualquiera de las ${datos.tamano}.` : "Espera a que entre más gente antes de usarlo si te importa el anonimato.")}
      </p>
      {dentro ? null : datos?.mio === SALIO ? (
        <p className="fallo">Saliste del grupo por no cumplir. No se puede volver a entrar con esta cuenta.</p>
      ) : datos?.alcanza ? (
        <Accion
          hacer={() =>
            operar(c, async () => [{ contrato: "reputacion", funcion: "entrar", args: [nivel, await compromisoDe(c.direccion)] }], {
              titulo: `Entrar a «${NIVELES[nivel].nombre}»`,
              lineas: [["Se publica", "Que esta cuenta entró al grupo"], ["No se publica", "El secreto con el que lo demuestras"]],
              nota: "El secreto se crea en este dispositivo y no sale de aquí. Guarda un respaldo después de entrar.",
              boton: "Entrar al grupo",
              hecho: "Ya estás en el grupo",
            })
          }
        >
          Entrar al grupo
        </Accion>
      ) : null}
      </div>
    </Panel>
  );
}

const VER_PRUEBA = [
  {
    type: "function",
    name: "verifyProof",
    stateMutability: "view",
    inputs: [
      { name: "groupId", type: "uint256" },
      {
        name: "proof",
        type: "tuple",
        components: [
          { name: "merkleTreeDepth", type: "uint256" },
          { name: "merkleTreeRoot", type: "uint256" },
          { name: "nullifier", type: "uint256" },
          { name: "message", type: "uint256" },
          { name: "scope", type: "uint256" },
          { name: "points", type: "uint256[8]" },
        ],
      },
    ],
    outputs: [{ type: "bool" }],
  },
] as const;

function Demostrar() {
  const c = useCuenta()!;
  const { mia } = useIdentidad(0);
  const [r, setR] = useState<{ vale: boolean; ms: number; anulador: string } | null>(null);
  const [respaldo, setRespaldo] = useState("");

  const hacer = () =>
    cumplir(async () => {
      setR(null);
      const t = performance.now();
      const alcance = BigInt(crypto.getRandomValues(new Uint32Array(1))[0]);
      const p = await probar(0, alcance, c.direccion);
      const ms = performance.now() - t;
      const [semaforo, grupo] = await Promise.all([leer<Address>("reputacion", "SEMAFORO"), leer<bigint>("reputacion", "grupos", [0n])]);
      const vale = await publico().readContract({ address: semaforo, abi: VER_PRUEBA, functionName: "verifyProof", args: [grupo, p] });
      setR({ vale, ms, anulador: p.nullifier.toString() });
    });

  return (
    <Panel titulo="Prueba de conocimiento cero">
      {mia ? (
        <div className="formulario">
          <p>
            Se genera en este dispositivo y afirma una sola cosa: «alguien de este grupo está aquí». Sirve desde cualquier cuenta tuya, también
            desde una nueva que nadie pueda relacionar contigo.
          </p>
          <div className="acciones">
            <Accion hacer={hacer}>Generar una prueba</Accion>
            <a className="boton claro" href="#/app/por-segundo">
              Usarla para pagar menos
            </a>
            <a className="boton claro" href="#/app/tandas/nueva">
              Pedirla en una tanda
            </a>
          </div>
          {r && (
            <div role="status">
              <Lineas
                datos={[
                  ["Resultado del contrato", <Estado key="v" tono={r.vale ? "bien" : "mal"}>{r.vale ? "Válida" : "No válida"}</Estado>],
                  ["Tardó", `${(r.ms / 1000).toFixed(1)} segundos`],
                  ["Identidad, saldo y cuenta", "No se revelan"],
                  ["Lo único que se publica", <Dato key="a" valor={r.anulador} largo={8} />],
                ]}
              />
              <p className="nota">Ese número evita que uses la misma prueba dos veces para lo mismo. No lleva a tu cuenta.</p>
            </div>
          )}
          <details>
            <summary>Guardar un respaldo del secreto</summary>
            <p>Si pierdes este dispositivo sin respaldo, no podrás volver a demostrar tu reputación con esta cuenta. Guárdalo como una contraseña.</p>
            <button className="boton claro chico" onClick={async () => avisar((await copiar(await secretoDe(mia))) ? "Respaldo copiado" : "No se pudo copiar", false)}>
              Copiar respaldo
            </button>
          </details>
        </div>
      ) : (
        <div className="formulario">
          <p>Cuando entres a un grupo podrás demostrarlo aquí, y usarlo para pagar menos o entrar a tandas de gente que cumple.</p>
          <details>
            <summary>Ya entré desde otro dispositivo</summary>
            <div className="formulario enfila">
              <CampoTexto nombre="Pega tu respaldo" valor={respaldo} poner={setRespaldo} autoComplete="off" type="password" />
              <Accion className="claro" disabled={!respaldo.trim()} hacer={() => cumplir(() => restaurar(c.direccion, respaldo), "Reputación recuperada")}>
                Restaurar
              </Accion>
            </div>
          </details>
        </div>
      )}
    </Panel>
  );
}
