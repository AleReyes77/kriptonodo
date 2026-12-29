import {
  createPublicClient,
  createWalletClient,
  custom,
  defineChain,
  http,
  nonceManager,
  type Abi,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
  type Transport,
} from "viem";
import { base, baseSepolia, polygon, polygonAmoy } from "viem/chains";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { readFileSync } from "node:fs";
import { abis } from "../compartido/abis.ts";
import { config, local } from "./config.ts";
import { desplegar, type Billetera, type Direcciones } from "./despliegue.ts";

type Proveedor = { request(p: { method: string; params?: unknown[] }): Promise<unknown> };
export type Contrato = Exclude<keyof typeof abis, "errores" | "cuenta">;

export type Red = {
  cadena: Chain;
  publico: PublicClient;
  dir: Direcciones;
  relevo: Billetera;
  testigos: PrivateKeyAccount[];
  /** Cuentas con saldo de la red simulada. Vacío en una red real. */
  cuentas: Address[];
  /** Cambia cada vez que la red simulada empieza de cero, para que la web descarte lo viejo. */
  genesis: Hex;
  desdeBloque: bigint;
  desfase: number;
  /** Solo el dólar de prueba se reparte. Los fondos de cualquier otra moneda se piden a su emisor. */
  grifo: boolean;
  pedir(p: { method: string; params?: unknown[] }): Promise<unknown>;
  enviar(contrato: Contrato, funcion: string, args: unknown[], como?: Address): Promise<Hex>;
  enviarA(destino: { address: Address; abi: Abi }, funcion: string, args: unknown[], como?: Address): Promise<Hex>;
  leer<T = any>(contrato: Contrato, funcion: string, args?: unknown[]): Promise<T>;
  ahora(): Promise<bigint>;
  avanzar(segundos: number): Promise<void>;
};

const ATRAS = 30 * 86_400;
const CONOCIDAS: Chain[] = [baseSepolia, polygonAmoy, base, polygon];

export async function conectar(avisar: (t: string) => void): Promise<Red> {
  let cadena: Chain;
  let transporte: Transport;
  let proveedor: Proveedor;
  let cuentas: Address[] = [];

  if (local) {
    const { network } = await import("hardhat");
    // La red nace con fecha de hace un mes: así el historial de ejemplo ocupa días de verdad.
    proveedor = (await network.create({ network: "local", override: { initialDate: new Date(Date.now() - ATRAS * 1000) } }))
      .provider as Proveedor;
    cadena = defineChain({
      id: 31337,
      name: "KriptoNodo local",
      nativeCurrency: { name: "Ether de prueba", symbol: "ETH", decimals: 18 },
      rpcUrls: { default: { http: [`http://localhost:${config.puerto}/rpc`] } },
    });
    transporte = custom(proveedor, { retryCount: 0 });
    cuentas = (await proveedor.request({ method: "eth_accounts" })) as Address[];
  } else {
    const conocida = CONOCIDAS.find((c) => c.id === config.cadena);
    if (!conocida) throw new Error(`No conozco la red ${config.cadena}`);
    if (!config.llaveRelevo) throw new Error("Falta KRIPTONODO_LLAVE_RELEVO: la cuenta que paga la red");
    cadena = conocida;
    transporte = http(config.rpc);
    const c = createPublicClient({ chain: cadena, transport: transporte });
    proveedor = { request: (p) => c.request(p as never) };
  }

  const publico = createPublicClient({ chain: cadena, transport: transporte, pollingInterval: local ? 20 : 2000 }) as PublicClient;
  const real = await publico.getChainId();
  if (real !== cadena.id) throw new Error(`La red responde ${real} y se esperaba ${cadena.id}`);

  const relevo = createWalletClient({
    chain: cadena,
    transport: transporte,
    account: config.llaveRelevo ? privateKeyToAccount(config.llaveRelevo, { nonceManager }) : cuentas[0],
  }) as Billetera;

  const testigos = (local && config.llavesTestigo.length === 0
    ? [generatePrivateKey(), generatePrivateKey(), generatePrivateKey()]
    : config.llavesTestigo
  )
    .map((k) => privateKeyToAccount(k))
    .sort((a, b) => (BigInt(a.address) < BigInt(b.address) ? -1 : 1));

  let dir: Direcciones;
  let desdeBloque = 0n;
  if (local) {
    dir = await desplegar(relevo, publico, { verificadores: testigos.map((t) => t.address), minimo: 2, avisar });
  } else {
    const guardado = JSON.parse(readFileSync(config.direcciones, "utf8")) as { bloque: string; direcciones: Direcciones };
    dir = guardado.direcciones;
    desdeBloque = BigInt(guardado.bloque);
  }

  const mandar = async (address: Address, abi: Abi, functionName: string, args: unknown[], como?: Address) => {
    const account = como ?? relevo.account;
    // Con la hora del bloque que viene: el último pudo cerrarse hace rato y hay reglas que dependen del tiempo.
    const { request } = await publico.simulateContract({ address, abi, functionName, args, account, blockTag: "pending" });
    const hash = await relevo.writeContract(request as never);
    const recibo = await publico.waitForTransactionReceipt({ hash });
    if (recibo.status !== "success") throw new Error(`La red rechazó ${functionName}`);
    return hash;
  };

  const red: Red = {
    cadena,
    publico,
    dir,
    relevo,
    testigos,
    cuentas,
    genesis: ((await publico.getBlock({ blockNumber: local ? 1n : desdeBloque })).hash ?? "0x") as Hex,
    desdeBloque,
    desfase: local ? -ATRAS : 0,
    grifo: await publico.readContract({ address: dir.dolar, abi: abis.dolar, functionName: "RACION" }).then(() => true, () => false),
    pedir: (p) => proveedor.request(p),
    enviar: (contrato, funcion, args, como) => mandar(dir[contrato], abis[contrato] as unknown as Abi, funcion, args, como),
    enviarA: (d, funcion, args, como) => mandar(d.address, d.abi, funcion, args, como),
    leer: (contrato, funcion, args = []) =>
      publico.readContract({ address: dir[contrato], abi: abis[contrato] as unknown as Abi, functionName: funcion, args }) as Promise<any>,
    ahora: async () =>
      local ? BigInt(Math.floor(Date.now() / 1000) + red.desfase) : (await publico.getBlock()).timestamp,
    async avanzar(segundos) {
      if (!local) throw new Error("El tiempo solo se adelanta en la red simulada");
      await proveedor.request({ method: "evm_increaseTime", params: [segundos] });
      await proveedor.request({ method: "evm_mine", params: [] });
      red.desfase += segundos;
    },
  };
  return red;
}
