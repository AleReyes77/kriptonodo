import { keccak256, toBytes, type Address, type Hex } from "viem";
import { API, ARCHIVO, leerApi, leerPR, PULL_REQUEST, REPO } from "../compartido/condiciones.ts";
import { dominio, NOMBRES, TIPO_CONSTANCIA } from "../compartido/firmas.ts";
import type { Archivos } from "./archivos.ts";
import { config, local } from "./config.ts";
import { practica } from "./practica.ts";
import type { Red } from "./red.ts";
import { traer } from "./salida.ts";

/** Resultado de mirar una condición: cumplida con su evidencia, o el motivo de que todavía no. */
export type Vistazo =
  | { cumplida: true; evidencia: string; beneficiario: Address; asunto: Hex }
  | { cumplida: false; motivo: string };

type PR = {
  autor: string;
  cuerpo: string;
  aprobado: boolean;
  fusionado: boolean;
  enPrincipal: boolean;
  sha: string;
};

export type Tramo = { monto: bigint; condicion: number; estado: number; detalle: string; archivo: Hex; candado: Hex };
export type Trato = { cliente: Address; trabajador: Address; plazo: bigint; estado: number; titulo: string };
export type Recompensa = {
  creador: Address;
  numero: bigint;
  vence: bigint;
  ganador: Address;
  fondo: bigint;
  repositorio: string;
  titulo: string;
};

const NADIE = "0x0000000000000000000000000000000000000000";
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function github<T>(ruta: string): Promise<T> {
  const r = await traer(`https://api.github.com${ruta}`, 3_000_000, {
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
    ...(config.github ? { authorization: `Bearer ${config.github}` } : {}),
  });
  if (r.codigo === 404) throw new Error("GitHub no encuentra ese repositorio o Pull Request");
  if (r.codigo === 403 || r.codigo === 429) throw new Error("GitHub pide esperar antes de consultar otra vez");
  if (r.codigo !== 200) throw new Error(`GitHub respondió ${r.codigo}`);
  return JSON.parse(r.cuerpo.toString("utf8")) as T;
}

/** En un repositorio público cualquiera puede escribir una revisión. Solo cuentan las de quien manda ahí. */
const CON_VOZ = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

export async function mirarPR(repo: string, numero: number): Promise<PR> {
  if (local && repo.startsWith("practica/")) {
    const p = practica.verPR(repo, numero);
    if (!p) throw new Error("Ese Pull Request de práctica no existe");
    return { ...p, enPrincipal: true };
  }
  type Pull = {
    user: { login: string };
    body: string | null;
    merged: boolean;
    merge_commit_sha: string | null;
    head: { sha: string };
    base: { ref: string; repo: { full_name: string; default_branch: string } };
  };
  type Revision = { user: { login: string } | null; state: string; author_association: string };
  const p = await github<Pull>(`/repos/${repo}/pulls/${numero}`);
  if (p.base.repo.full_name.toLowerCase() !== repo.toLowerCase()) throw new Error("Ese repositorio cambió de nombre");
  const ultimas = new Map<string, string>();
  for (const r of await github<Revision[]>(`/repos/${repo}/pulls/${numero}/reviews?per_page=100`)) {
    if (!r.user || r.user.login === p.user.login || !CON_VOZ.has(r.author_association)) continue;
    if (r.state === "APPROVED" || r.state === "CHANGES_REQUESTED" || r.state === "DISMISSED") {
      ultimas.set(r.user.login, r.state);
    }
  }
  const estados = [...ultimas.values()];
  return {
    autor: p.user.login,
    cuerpo: p.body ?? "",
    aprobado: estados.includes("APPROVED") && !estados.includes("CHANGES_REQUESTED"),
    fusionado: p.merged,
    enPrincipal: p.base.ref === p.base.repo.default_branch,
    sha: (p.merged ? p.merge_commit_sha : null) ?? p.head.sha,
  };
}

async function mirarApi(detalle: string): Promise<string> {
  const d = leerApi(detalle);
  const una = async () => {
    if (d.url.startsWith("practica:")) {
      if (!local) throw new Error("Las direcciones de práctica solo existen en la red simulada");
      const nombre = d.url.replace(/^practica:\/*/, "").replace(/\/$/, "");
      return practica.viva(nombre) ? { codigo: 200, cuerpo: Buffer.from('{"estado":"bien"}') } : { codigo: 503, cuerpo: Buffer.alloc(0) };
    }
    return traer(d.url);
  };
  // Dos respuestas buenas seguidas: un acierto suelto durante un despliegue no cuenta.
  for (let i = 0; i < 2; i++) {
    if (i) await espera(local ? 150 : 1500);
    const r = await una();
    if (r.codigo !== d.codigo) throw new Error(`Respondió ${r.codigo} y se espera ${d.codigo}`);
    if (d.contiene && !r.cuerpo.toString("utf8").includes(d.contiene)) {
      throw new Error(`Respondió ${r.codigo}, pero falta el texto «${d.contiene}»`);
    }
  }
  return JSON.stringify({ url: d.url, codigo: d.codigo });
}

const CIERRA = (numero: bigint) => new RegExp(`\\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\\s+#${numero}\\b`, "i");
const DIRECCION = /\bkriptonodo:\s*(0x[0-9a-fA-F]{40})\b/;

export class Verificador {
  readonly red: Red;
  readonly archivos: Archivos;

  constructor(red: Red, archivos: Archivos) {
    this.red = red;
    this.archivos = archivos;
  }

  async trato(id: bigint, tramo: number): Promise<Vistazo> {
    const [t, tramos] = await this.red.leer<[Trato, Tramo[]]>("tratos", "ver", [id]);
    const p = tramos[tramo];
    if (!p) return { cumplida: false, motivo: "Ese tramo no existe" };
    if (t.estado !== 1) return { cumplida: false, motivo: "El trato no está activo" };
    if (p.estado !== 0) return { cumplida: false, motivo: "Ese tramo ya se resolvió" };
    try {
      let evidencia: string;
      if (p.condicion === PULL_REQUEST) {
        const d = leerPR(p.detalle);
        const pr = await mirarPR(d.repo, d.pr);
        if (d.exige === "fusionado" ? !pr.fusionado : !pr.aprobado && !pr.fusionado) {
          return { cumplida: false, motivo: `El Pull Request ${d.pr} todavía no está ${d.exige}` };
        }
        evidencia = JSON.stringify({ repo: d.repo, pr: d.pr, estado: d.exige, commit: pr.sha });
      } else if (p.condicion === API) {
        evidencia = await mirarApi(p.detalle);
      } else if (p.condicion === ARCHIVO) {
        const bytes = await this.archivos.comprobar(p.archivo);
        if (bytes === null) return { cumplida: false, motivo: "El archivo cifrado todavía no está subido" };
        evidencia = JSON.stringify({ archivo: p.archivo, bytes });
      } else {
        return { cumplida: false, motivo: "Ese tramo espera el visto bueno del cliente" };
      }
      const asunto = await this.red.leer<Hex>("tratos", "asuntoDe", [id, BigInt(tramo)]);
      return { cumplida: true, evidencia, beneficiario: t.trabajador, asunto };
    } catch (e) {
      return { cumplida: false, motivo: (e as Error).message };
    }
  }

  async recompensa(id: bigint, pr: number): Promise<Vistazo> {
    const r = await this.red.leer<Recompensa>("recompensas", "ver", [id]);
    if (r.creador === NADIE) return { cumplida: false, motivo: "Esa recompensa no existe" };
    if (r.ganador !== NADIE) return { cumplida: false, motivo: "Esa recompensa ya se pagó" };
    if (!REPO.test(r.repositorio)) return { cumplida: false, motivo: "El repositorio de esta recompensa no es válido" };
    try {
      const p = await mirarPR(r.repositorio, pr);
      if (!p.fusionado) return { cumplida: false, motivo: `El Pull Request ${pr} todavía no está fusionado` };
      if (!p.enPrincipal) return { cumplida: false, motivo: "Se fusionó en una rama que no es la principal" };
      if (!CIERRA(r.numero).test(p.cuerpo)) {
        return { cumplida: false, motivo: `La descripción del Pull Request debe decir «Fixes #${r.numero}»` };
      }
      const direccion = DIRECCION.exec(p.cuerpo)?.[1] as Address | undefined;
      if (!direccion) return { cumplida: false, motivo: "Falta la línea «kriptonodo:0x…» con la cuenta que cobra" };
      const evidencia = JSON.stringify({ repo: r.repositorio, error: Number(r.numero), pr, commit: p.sha });
      const asunto = await this.red.leer<Hex>("recompensas", "asuntoDe", [id]);
      return { cumplida: true, evidencia, beneficiario: direccion, asunto };
    } catch (e) {
      return { cumplida: false, motivo: (e as Error).message };
    }
  }

  async firmar(v: Extract<Vistazo, { cumplida: true }>, vence: bigint): Promise<{ quien: Address; firma: Hex }[]> {
    return Promise.all(
      this.red.testigos.map(async (t) => ({
        quien: t.address,
        firma: await t.signTypedData({
          domain: dominio(NOMBRES.verificadores, this.red.cadena.id, this.red.dir.verificadores),
          types: TIPO_CONSTANCIA,
          primaryType: "Constancia",
          message: { asunto: v.asunto, evidencia: keccak256(toBytes(v.evidencia)), beneficiario: v.beneficiario, vence },
        }),
      })),
    );
  }

  /** Junta las firmas propias y las de otros servidores, que miran la condición por su cuenta. */
  async constancia(
    v: Extract<Vistazo, { cumplida: true }>,
    que: { clase: "trato"; id: bigint; tramo: number } | { clase: "recompensa"; id: bigint; pr: number },
  ): Promise<readonly [string, bigint, Hex[]]> {
    const minimo = Number(await this.red.leer<bigint>("verificadores", "MINIMO"));
    const vence = (await this.red.ahora()) + 900n;
    const firmas = await this.firmar(v, vence);
    if (firmas.length < minimo) {
      const pedido = JSON.stringify({ ...que, id: String(que.id), evidencia: v.evidencia, vence: String(vence) });
      const ajenas = await Promise.allSettled(
        config.testigos.map(async (url) => {
          const r = await fetch(`${url}/api/testigo`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: pedido,
            signal: AbortSignal.timeout(20_000),
          });
          if (!r.ok) throw new Error(`${url} no firmó`);
          return ((await r.json()) as { firmas: { quien: Address; firma: Hex }[] }).firmas;
        }),
      );
      for (const a of ajenas) if (a.status === "fulfilled") firmas.push(...a.value);
    }
    const unicas = [...new Map(firmas.map((f) => [f.quien.toLowerCase(), f])).values()]
      .sort((a, b) => (BigInt(a.quien) < BigInt(b.quien) ? -1 : 1))
      .slice(0, minimo);
    if (unicas.length < minimo) throw new Error(`Hacen falta ${minimo} verificadores y respondieron ${unicas.length}`);
    return [v.evidencia, vence, unicas.map((f) => f.firma)];
  }

  /** Mira un tramo y, si ya se cumplió, lo paga. */
  async soltar(id: bigint, tramo: number): Promise<{ pagado: boolean; motivo?: string }> {
    const v = await this.trato(id, tramo);
    if (!v.cumplida) return { pagado: false, motivo: v.motivo };
    const c = await this.constancia(v, { clase: "trato", id, tramo });
    try {
      await this.red.enviar("tratos", "soltar", [id, BigInt(tramo), ...c]);
    } catch (e) {
      // Puede que el repaso automático lo haya pagado un instante antes.
      const [, tramos] = await this.red.leer<[Trato, Tramo[]]>("tratos", "ver", [id]);
      if (tramos[tramo]?.estado !== 1) throw e;
    }
    return { pagado: true };
  }

  async pagarRecompensa(id: bigint, pr: number): Promise<{ pagado: boolean; motivo?: string; ganador?: Address }> {
    const v = await this.recompensa(id, pr);
    if (!v.cumplida) return { pagado: false, motivo: v.motivo };
    const c = await this.constancia(v, { clase: "recompensa", id, pr });
    await this.red.enviar("recompensas", "pagar", [id, v.beneficiario, ...c]);
    return { pagado: true, ganador: v.beneficiario };
  }

  /** Repasa todo lo que sigue amarrado para que nadie tenga que venir a pedir su pago. */
  async repasar(): Promise<void> {
    const total = await this.red.leer<bigint>("tratos", "total");
    for (let id = total; id > 0n && id > total - 200n; id--) {
      const [t, tramos] = await this.red.leer<[Trato, Tramo[]]>("tratos", "ver", [id]);
      if (t.estado !== 1) continue;
      for (let i = 0; i < tramos.length; i++) {
        const p = tramos[i];
        if (p.estado !== 0 || (p.condicion !== PULL_REQUEST && p.condicion !== API)) continue;
        await this.soltar(id, i).catch(() => {});
      }
    }
  }
}
