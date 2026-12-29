import { Group } from "@semaphore-protocol/group";
import { Identity } from "@semaphore-protocol/identity";
import { generateProof } from "@semaphore-protocol/proof";
import type { Address } from "viem";

export { Group, Identity };

export const PROFUNDIDAD = 12;

export type Prueba = {
  merkleTreeDepth: bigint;
  merkleTreeRoot: bigint;
  nullifier: bigint;
  message: bigint;
  scope: bigint;
  points: readonly [bigint, bigint, bigint, bigint, bigint, bigint, bigint, bigint];
};

/**
 * Demuestra que `identidad` está en el grupo sin decir cuál de sus miembros es. La prueba queda atada a
 * `portador`: si otra persona la copia, el contrato no se la acepta.
 */
export async function demostrar(
  identidad: Identity,
  miembros: bigint[],
  alcance: bigint,
  portador: Address,
  circuito: { wasm: string; zkey: string },
): Promise<Prueba> {
  const p = await generateProof(identidad, new Group(miembros), BigInt(portador), alcance, PROFUNDIDAD, circuito);
  return {
    merkleTreeDepth: BigInt(p.merkleTreeDepth),
    merkleTreeRoot: BigInt(p.merkleTreeRoot),
    nullifier: BigInt(p.nullifier),
    message: BigInt(p.message),
    scope: BigInt(p.scope),
    points: p.points.map(BigInt) as unknown as Prueba["points"],
  };
}

/** Rehace la lista de miembros a partir de los eventos. Quien salió queda como un hueco (0). */
export function reconstruir(eventos: { eventName: string; args: { compromiso?: bigint } }[]): bigint[] {
  const lista: bigint[] = [];
  for (const e of eventos) {
    const c = e.args.compromiso!;
    if (e.eventName === "EntroAlGrupo") lista.push(c);
    else lista[lista.indexOf(c)] = 0n;
  }
  return lista;
}

/** Hermanos del árbol que pide el contrato para sacar a alguien. */
export function hermanosDe(miembros: bigint[], compromiso: bigint): bigint[] {
  return new Group(miembros).generateMerkleProof(miembros.indexOf(compromiso)).siblings;
}
