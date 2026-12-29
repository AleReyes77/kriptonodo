// Lee los eventos de los contratos a medida que ocurren y los deja listos para consultar.
import { decodeEventLog, type Abi, type Address, type Hex, type Log } from "viem";
import { abis } from "../compartido/abis.ts";
import { reconstruir } from "../compartido/reputacion.ts";
import type { Contrato, Red } from "./red.ts";

export type Suceso = {
  n: number;
  modulo: Contrato;
  evento: string;
  datos: Record<string, unknown>;
  quienes: string[];
  bloque: bigint;
  hash: Hex;
  t: number;
};

const MODULOS = ["tratos", "vales", "segundos", "recompensas", "tandas", "credito"] as const;
type Modulo = (typeof MODULOS)[number];
/** Cuánto había en cada módulo en un momento dado. */
type Punto = Record<Modulo, bigint> & { t: number };
/** Una promesa anotada en el historial público de alguien. */
export type Promesa = { conQuien: Address; clase: number; cumplida: boolean };
type Movimiento = Parameters<typeof reconstruir>[0][number] & { args: { nivel: number } };
const MAXIMO = 5000;
const TROZO = 2000n;

export class Indice {
  private readonly red: Red;
  private readonly contratos: Map<string, Contrato>;
  private readonly tiempos = new Map<bigint, number>();
  private readonly fondos = Object.fromEntries(MODULOS.map((m) => [m, 0n])) as Record<Modulo, bigint>;
  private sucesos: Suceso[] = [];
  private serie: Punto[] = [];
  private movimientos: Movimiento[] = [];
  private readonly promesas = new Map<string, Promesa[]>();
  private siguiente: bigint;
  private contador = 0;
  private enCurso?: Promise<void>;

  constructor(red: Red) {
    this.red = red;
    this.siguiente = red.desdeBloque;
    this.contratos = new Map(
      (["dolar", "sello", "fabrica", "reputacion", "accesos", ...MODULOS] as Contrato[]).map((c) => [red.dir[c].toLowerCase(), c]),
    );
  }

  empezar(cada: number) {
    void this.repasar();
    setInterval(() => void this.repasar(), cada).unref();
  }

  /** Si ya hay un repaso andando, espera ese mismo en vez de empezar otro. */
  repasar(): Promise<void> {
    this.enCurso ??= this.leer().finally(() => (this.enCurso = undefined));
    return this.enCurso;
  }

  private async leer(): Promise<void> {
    try {
      const ultimo = await this.red.publico.getBlockNumber({ cacheTime: 0 });
      while (this.siguiente <= ultimo) {
        const hasta = this.siguiente + TROZO - 1n < ultimo ? this.siguiente + TROZO - 1n : ultimo;
        const logs = await this.red.publico.getLogs({
          address: [...this.contratos.keys()] as Address[],
          fromBlock: this.siguiente,
          toBlock: hasta,
        });
        for (const l of logs) await this.anotar(l);
        this.siguiente = hasta + 1n;
      }
    } catch {
      // La red no respondió: se retoma desde el mismo bloque en la próxima vuelta.
    }
  }

  private async hora(bloque: bigint): Promise<number> {
    let t = this.tiempos.get(bloque);
    if (t === undefined) {
      t = Number((await this.red.publico.getBlock({ blockNumber: bloque })).timestamp);
      this.tiempos.set(bloque, t);
      if (this.tiempos.size > 4000) this.tiempos.delete(this.tiempos.keys().next().value!);
    }
    return t;
  }

  private async anotar(l: Log<bigint, number, false>) {
    const modulo = this.contratos.get(l.address.toLowerCase());
    if (!modulo) return;
    let e: { eventName?: string; args?: unknown };
    try {
      e = decodeEventLog({ abi: abis[modulo] as unknown as Abi, data: l.data, topics: l.topics });
    } catch {
      return;
    }
    const datos = (e.args ?? {}) as Record<string, unknown>;
    const t = await this.hora(l.blockNumber);

    if (modulo === "dolar") {
      if (e.eventName !== "Transfer") return;
      const { from, to, value } = datos as { from: string; to: string; value: bigint };
      let cambio = false;
      for (const m of MODULOS) {
        const d = this.red.dir[m].toLowerCase();
        if (from.toLowerCase() === d) (this.fondos[m] -= value), (cambio = true);
        if (to.toLowerCase() === d) (this.fondos[m] += value), (cambio = true);
      }
      if (cambio) this.serie.push({ t, ...this.fondos });
      return;
    }
    if (e.eventName === "EntroAlGrupo" || e.eventName === "SalioDelGrupo") {
      this.movimientos.push({ eventName: e.eventName, args: datos as { nivel: number; compromiso: bigint } });
    }
    if (e.eventName === "PromesaAnotada") {
      const { quien, conQuien, clase, cumplida } = datos as Promesa & { quien: string };
      const suyas = this.promesas.get(quien.toLowerCase()) ?? [];
      suyas.push({ conQuien, clase, cumplida });
      this.promesas.set(quien.toLowerCase(), suyas);
      return; // repite lo que ya cuenta otro evento de la misma operación
    }
    if (e.eventName === "EIP712DomainChanged" || !e.eventName) return;
    this.sucesos.push({
      n: ++this.contador,
      modulo,
      evento: e.eventName,
      datos,
      quienes: Object.values(datos).filter((v): v is string => typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v)),
      bloque: l.blockNumber,
      hash: l.transactionHash,
      t,
    });
    if (this.sucesos.length > MAXIMO) this.sucesos = this.sucesos.slice(-MAXIMO);
  }

  /** Miembros de un grupo de reputación, en el orden del árbol. Quien los use lo comprueba contra el contrato. */
  miembros(nivel: number): bigint[] {
    return reconstruir(this.movimientos.filter((m) => m.args.nivel === nivel));
  }

  promesasDe(quien: string): Promesa[] {
    return this.promesas.get(quien.toLowerCase()) ?? [];
  }

  conHistorial(): Address[] {
    return [...this.promesas.keys()] as Address[];
  }

  /** Hasta `puntos` valores repartidos en el tiempo: el último de cada tramo. */
  private resumir(puntos = 180) {
    const s = this.serie;
    if (s.length < 2) return s;
    const [a, b] = [s[0].t, s.at(-1)!.t];
    const ancho = Math.max(1, (b - a) / puntos);
    const r = new Map<number, Punto>();
    for (const p of s) r.set(Math.floor((p.t - a) / ancho), p);
    return [...r.values()];
  }

  ver({ quien, modulo, id, limite = 200 }: { quien?: string; modulo?: string; id?: string; limite?: number }) {
    const q = quien?.toLowerCase();
    const lista = this.sucesos.filter(
      (s) =>
        (!q || s.quienes.some((x) => x.toLowerCase() === q)) &&
        (!modulo || s.modulo === modulo) &&
        (!id || String(s.datos.id) === id),
    );
    return {
      bloque: this.siguiente - 1n,
      total: this.contador,
      sucesos: lista.slice(-limite).reverse(),
      fondos: this.fondos,
      serie: this.resumir(),
    };
  }
}
