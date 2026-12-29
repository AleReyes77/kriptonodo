import { network } from "hardhat";
import {
  createPublicClient,
  createWalletClient,
  custom,
  defineChain,
  decodeErrorResult,
  BaseError,
  type Address,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { abis } from "../compartido/abis.ts";
import { dominio, NOMBRES, TIPO_CONSTANCIA } from "../compartido/firmas.ts";
import { desplegar } from "../servidor/despliegue.ts";
import { keccak256, toBytes } from "viem";

export const cadena = defineChain({
  id: 31337,
  name: "KriptoNodo local",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: ["http://localhost"] } },
});

export const USD = (n: number) => BigInt(Math.round(n * 1e6));

export async function montar(verificadores = 1, minimo = 1) {
  const { provider } = await network.create("local");
  const transporte = custom(provider, { retryCount: 0 });
  const publico = createPublicClient({ chain: cadena, transport: transporte, pollingInterval: 5 });
  const cuentas = (await provider.request({ method: "eth_accounts" })) as Address[];
  const de = (i: number) => createWalletClient({ chain: cadena, transport: transporte, account: cuentas[i] });

  const testigos = Array.from({ length: verificadores }, () => privateKeyToAccount(generatePrivateKey())).sort((a, b) =>
    BigInt(a.address) < BigInt(b.address) ? -1 : 1,
  );
  const dir = await desplegar(de(0) as never, publico as never, {
    verificadores: testigos.map((t) => t.address),
    minimo,
  });

  type Nombre = Exclude<keyof typeof abis, "errores" | "cuenta">;

  /** Envía una operación y falla si la red la rechaza. */
  const hacer = async (i: number, contrato: Nombre, funcion: string, args: unknown[] = []) => {
    const pedido = {
      address: dir[contrato],
      abi: abis[contrato],
      functionName: funcion,
      args,
      account: cuentas[i],
    } as never;
    await publico.simulateContract(pedido);
    const hash = await de(i).writeContract(pedido);
    return publico.waitForTransactionReceipt({ hash });
  };

  const leer = <T = any>(contrato: Nombre, funcion: string, args: unknown[] = []) =>
    publico.readContract({ address: dir[contrato], abi: abis[contrato], functionName: funcion, args } as never) as Promise<T>;

  const saldo = (quien: Address) => leer<bigint>("dolar", "balanceOf", [quien]);

  /** Da dólares de prueba y permiso a todos los contratos que mueven dinero. */
  const fondear = async (...quienes: number[]) => {
    for (const i of quienes) {
      await hacer(i, "dolar", "pedir", [cuentas[i]]);
      for (const c of ["tratos", "vales", "segundos", "recompensas", "tandas", "credito"] as const) {
        await hacer(i, "dolar", "approve", [dir[c], 2n ** 255n]);
      }
    }
  };

  const ahora = async () => (await publico.getBlock()).timestamp;
  const avanzar = async (segundos: number) => {
    await provider.request({ method: "evm_increaseTime", params: [segundos] });
    await provider.request({ method: "evm_mine", params: [] });
  };

  const constancia = async (
    asunto: Hex,
    evidencia: string,
    beneficiario: Address,
    quienes: PrivateKeyAccount[] = testigos,
  ) => {
    const vence = (await ahora()) + 600n;
    const firmas = await Promise.all(
      quienes.map((t) =>
        t.signTypedData({
          domain: dominio(NOMBRES.verificadores, cadena.id, dir.verificadores),
          types: TIPO_CONSTANCIA,
          primaryType: "Constancia",
          message: { asunto, evidencia: keccak256(toBytes(evidencia)), beneficiario, vence },
        }),
      ),
    );
    return [evidencia, vence, firmas] as const;
  };

  return { provider, publico, cuentas, de, dir, testigos, hacer, leer, saldo, fondear, ahora, avanzar, constancia };
}

/** Nombre del error con el que un contrato rechazó la operación. */
export async function rechazo(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa;
  } catch (e) {
    let datos: Hex | undefined;
    if (e instanceof BaseError) {
      e.walk((x) => {
        const d = (x as { data?: unknown; raw?: unknown }).raw ?? (x as { data?: unknown }).data;
        if (typeof d === "string" && d.startsWith("0x") && d.length >= 10) datos = d as Hex;
        else if (d && typeof d === "object" && typeof (d as { data?: unknown }).data === "string") {
          datos = (d as { data: Hex }).data;
        }
        return false;
      });
    }
    if (datos) {
      const r = decodeErrorResult({ abi: abis.errores, data: datos });
      return r.args?.length ? `${r.errorName}(${r.args.join(",")})` : r.errorName;
    }
    return `otro: ${(e as Error).message.slice(0, 200)}`;
  }
  return "no hubo rechazo";
}
