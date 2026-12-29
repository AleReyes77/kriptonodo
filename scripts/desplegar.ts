// Publica los contratos en una red de pruebas y registra el sitio ya construido.
// Uso: npm run build && npm run desplegar   (con las variables de .env.example)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createPublicClient, createWalletClient, formatEther, http, isAddress, type Address, type PublicClient } from "viem";
import { nonceManager, privateKeyToAccount } from "viem/accounts";
import { baseSepolia, polygonAmoy } from "viem/chains";
import { FICHA_DEL_LECTOR } from "../compartido/accesos.ts";
import { abis } from "../compartido/abis.ts";
import { raizDe, type Manifiesto } from "../compartido/condiciones.ts";
import { config } from "../servidor/config.ts";
import { desplegar, type Billetera } from "../servidor/despliegue.ts";

const salir = (motivo: string): never => {
  console.error(motivo);
  process.exit(1);
};

// Solo redes de pruebas: con dinero real hace falta antes una auditoría externa.
const cadena =
  [baseSepolia, polygonAmoy].find((c) => c.id === config.cadena) ??
  salir(`La red ${config.cadena} no es de pruebas. Estos contratos no han pasado una auditoría externa.`);
if (!config.rpc) salir("Falta KRIPTONODO_RPC");
if (!config.llaveRelevo) salir("Falta KRIPTONODO_LLAVE_RELEVO");
if (config.origenes.length === 0) salir("Falta KRIPTONODO_ORIGENES: las direcciones web donde vivirá el sitio");
if (!existsSync("dist/manifiesto.json")) salir("Primero construye la web: npm run build");
if (existsSync(config.direcciones)) salir(`Ya hay un despliegue en ${config.direcciones}. Muévelo si quieres publicar otro.`);

const verificadores = [
  ...config.llavesTestigo.map((k) => privateKeyToAccount(k).address),
  ...(process.env.KRIPTONODO_VERIFICADORES ?? "").split(",").map((x) => x.trim()).filter(Boolean),
] as Address[];
const minimo = Number(process.env.KRIPTONODO_MINIMO || 2);
if (verificadores.length < minimo || !verificadores.every((v) => isAddress(v))) {
  salir(`Hacen falta al menos ${minimo} verificadores: KRIPTONODO_LLAVES_TESTIGO o KRIPTONODO_VERIFICADORES`);
}
const dolar = (process.env.KRIPTONODO_DOLAR || undefined) as Address | undefined;
if (dolar && !isAddress(dolar)) salir("KRIPTONODO_DOLAR no es una dirección");

const transporte = http(config.rpc);
const cuenta = privateKeyToAccount(config.llaveRelevo!, { nonceManager });
const publico = createPublicClient({ chain: cadena, transport: transporte }) as PublicClient;
const billetera = createWalletClient({ chain: cadena, transport: transporte, account: cuenta }) as Billetera;
if ((await publico.getChainId()) !== cadena.id) salir(`Ese RPC no es de ${cadena.name}`);

const saldo = await publico.getBalance({ address: cuenta.address });
console.log(`Publicando en ${cadena.name} desde ${cuenta.address}, con ${formatEther(saldo)} ETH`);
if (saldo === 0n) salir("Esa cuenta no tiene con qué pagar la red. Pide fondos de prueba en un grifo.");

const bloque = await publico.getBlockNumber();
const direcciones = await desplegar(billetera, publico, { verificadores, minimo, dolar, avisar: (t) => console.log(`  ${t}`) });

const raiz = await raizDe(JSON.parse(readFileSync("dist/manifiesto.json", "utf8")) as Manifiesto);
const cid = existsSync("salida/cid.txt") ? readFileSync("salida/cid.txt", "utf8").trim() : "";
const { request } = await publico.simulateContract({
  address: direcciones.sello,
  abi: abis.sello,
  functionName: "registrar",
  args: ["KriptoNodo", raiz, cid, config.origenes],
  account: cuenta,
});
await publico.waitForTransactionReceipt({ hash: await billetera.writeContract(request as never) });

// La herramienta que se abre con la prueba de desarrollo activo. Solo vale si la publica esta misma cuenta.
const lector = await publico.simulateContract({
  address: direcciones.accesos,
  abi: abis.accesos,
  functionName: "publicar",
  args: [...FICHA_DEL_LECTOR],
  account: cuenta,
});
await publico.waitForTransactionReceipt({ hash: await billetera.writeContract(lector.request as never) });

mkdirSync(dirname(config.direcciones), { recursive: true });
writeFileSync(config.direcciones, JSON.stringify({ bloque: String(bloque), direcciones }, null, 2) + "\n");
console.log(`Listo. Las direcciones quedaron en ${config.direcciones} y el sitio registrado con la huella ${raiz}.`);
