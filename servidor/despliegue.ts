import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Abi, Address, Hex, PublicClient, WalletClient, Account, Chain, Transport } from "viem";

export type Direcciones = {
  dolar: Address;
  sello: Address;
  fabrica: Address;
  semaforo: Address;
  reputacion: Address;
  verificadores: Address;
  tratos: Address;
  vales: Address;
  segundos: Address;
  recompensas: Address;
  tandas: Address;
  credito: Address;
  accesos: Address;
};

export type Billetera = WalletClient<Transport, Chain, Account>;

type Artefacto = {
  abi: Abi;
  bytecode: Hex;
  linkReferences: Record<string, Record<string, { start: number; length: number }[]>>;
};

const requerir = createRequire(import.meta.url);
const { PoseidonT3, proxy } = requerir("poseidon-solidity") as {
  PoseidonT3: { address: Address; data: Hex; proxyAddress: Address };
  proxy: { from: Address; gas: string; tx: Hex; address: Address };
};

const artefacto = (ruta: string) => JSON.parse(readFileSync(`artefactos/${ruta}.json`, "utf8")) as Artefacto;

/** Publica todos los contratos en orden y deja la reputación conectada y cerrada a nuevos módulos. */
export async function desplegar(
  billetera: Billetera,
  publico: PublicClient,
  opciones: { verificadores: Address[]; minimo: number; dolar?: Address; avisar?: (texto: string) => void },
): Promise<Direcciones> {
  const avisar = opciones.avisar ?? (() => {});

  const publicar = async (ruta: string, args: unknown[] = [], librerias: Record<string, Address> = {}) => {
    const a = artefacto(ruta);
    let codigo = a.bytecode.slice(2);
    for (const porArchivo of Object.values(a.linkReferences)) {
      for (const [nombre, lugares] of Object.entries(porArchivo)) {
        for (const { start, length } of lugares) {
          codigo = codigo.slice(0, start * 2) + librerias[nombre].slice(2) + codigo.slice((start + length) * 2);
        }
      }
    }
    const hash = await billetera.deployContract({ abi: a.abi, bytecode: `0x${codigo}`, args });
    const recibo = await publico.waitForTransactionReceipt({ hash });
    if (recibo.status !== "success" || !recibo.contractAddress) throw new Error(`No se pudo publicar ${ruta}`);
    avisar(`${ruta.split("/").at(-1)} en ${recibo.contractAddress}`);
    return recibo.contractAddress;
  };

  const esperar = async (hash: Hex) => {
    const r = await publico.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error("Falló un paso del despliegue");
  };

  // PoseidonT3 vive en la misma dirección en todas las redes. Solo se publica si aquí todavía no está.
  if (!(await publico.getCode({ address: PoseidonT3.address }))) {
    if (!(await publico.getCode({ address: PoseidonT3.proxyAddress }))) {
      await esperar(await billetera.sendTransaction({ to: proxy.from, value: BigInt(proxy.gas) * 2n }));
      await esperar(await publico.sendRawTransaction({ serializedTransaction: proxy.tx }));
    }
    await esperar(await billetera.sendTransaction({ to: PoseidonT3.proxyAddress, data: PoseidonT3.data }));
  }

  const dolar = opciones.dolar ?? (await publicar("contratos/DolarDePrueba.sol/DolarDePrueba"));
  const sello = await publicar("contratos/SelloDeSitios.sol/SelloDeSitios");
  const fabrica = await publicar("contratos/CuentaKriptoNodo.sol/FabricaDeCuentas", [sello]);
  const verificador = await publicar("@semaphore-protocol/contracts/base/SemaphoreVerifier.sol/SemaphoreVerifier");
  const semaforo = await publicar("@semaphore-protocol/contracts/Semaphore.sol/Semaphore", [verificador], {
    PoseidonT3: PoseidonT3.address,
  });
  const reputacion = await publicar("contratos/Reputacion.sol/Reputacion", [semaforo]);
  const verificadores = await publicar("contratos/Verificadores.sol/Verificadores", [
    opciones.verificadores,
    BigInt(opciones.minimo),
  ]);
  const tratos = await publicar("contratos/Tratos.sol/Tratos", [dolar, reputacion, verificadores]);
  const vales = await publicar("contratos/ValesSinSenal.sol/ValesSinSenal", [dolar, reputacion]);
  const segundos = await publicar("contratos/PagoPorSegundo.sol/PagoPorSegundo", [dolar, reputacion]);
  const recompensas = await publicar("contratos/Recompensas.sol/Recompensas", [dolar, reputacion, verificadores]);
  const tandas = await publicar("contratos/Tandas.sol/Tandas", [dolar, reputacion]);
  const credito = await publicar("contratos/Credito.sol/Credito", [dolar, reputacion]);
  const accesos = await publicar("contratos/Accesos.sol/Accesos", [reputacion]);

  await esperar(
    await billetera.writeContract({
      address: reputacion,
      abi: artefacto("contratos/Reputacion.sol/Reputacion").abi,
      functionName: "conectar",
      args: [[tratos, vales, segundos, recompensas, tandas, credito, accesos]],
    }),
  );

  return {
    dolar, sello, fabrica, semaforo, reputacion, verificadores,
    tratos, vales, segundos, recompensas, tandas, credito, accesos,
  };
}
