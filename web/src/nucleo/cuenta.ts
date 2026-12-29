import { p256 } from "@noble/curves/p256.js";
import {
  createWalletClient,
  custom,
  encodeFunctionData,
  getAddress,
  hashTypedData,
  toHex,
  type Abi,
  type Address,
  type EIP1193Provider,
  type Hex,
} from "viem";
import { abis } from "../../../compartido/abis.ts";
import {
  base64url,
  deBase64url,
  derACruda,
  firmarHuella,
  huellaMensaje,
  huellaOrden,
  llaveDeNavegador,
  nuevoPar,
  separarFirma,
  type Llamada,
  type Llave,
} from "../../../compartido/firmas.ts";
import { meter, sacar } from "./baul.ts";
import { avisar, estado, latir } from "./estado.ts";
import { raizParaFirmar } from "./guardia.ts";
import { api, cadena, dirDe, horaDeLaRed, leer, publico, type Contrato } from "./red.ts";

export type Cuenta = {
  id: string;
  tipo: "dispositivo" | "navegador" | "externa";
  nombre: string;
  direccion: Address;
  qx?: Hex;
  qy?: Hex;
  /** Clave privada que el navegador guarda sin dejar que nadie la lea, ni esta página. */
  par?: CryptoKeyPair;
  credencial?: string;
};

type Tipos = Record<string, readonly { name: string; type: string }[]>;

const guardar = () => {
  const { cuentas, activa } = estado.ver();
  return Promise.all([meter("cuentas", cuentas.filter((c) => c.tipo !== "externa")), meter("activa", activa)]);
};

export async function cargarCuentas() {
  const cuentas = (await sacar<Cuenta[]>("cuentas").catch(() => undefined)) ?? [];
  const activa = (await sacar<string>("activa").catch(() => undefined)) ?? null;
  estado.poner({ cuentas, activa: cuentas.some((c) => c.id === activa) ? activa : (cuentas[0]?.id ?? null), cargadas: true });
}

function agregar(c: Cuenta) {
  const otras = estado.ver().cuentas.filter((x) => x.id !== c.id);
  estado.poner({ cuentas: [...otras, c], activa: c.id });
  void guardar();
  // Pide al navegador que no borre las llaves para liberar espacio.
  void navigator.storage?.persist?.();
}

export function usar(id: string) {
  estado.poner({ activa: id });
  void guardar();
  latir();
}

const siguienteNombre = (base: string) => {
  const usados = new Set(estado.ver().cuentas.map((c) => c.nombre));
  if (!usados.has(base)) return base;
  let n = 2;
  while (usados.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
};

const crearEnRed = async (qx: Hex, qy: Hex) => (await api<{ cuenta: Address }>("/cuenta", { qx, qy })).cuenta;

// ——— Llave de este navegador ———

export async function crearDeNavegador(): Promise<Cuenta> {
  const par = await nuevoPar();
  const { qx, qy } = await llaveDeNavegador(par, location.origin);
  const direccion = await crearEnRed(qx, qy);
  const c: Cuenta = { id: direccion, tipo: "navegador", nombre: siguienteNombre("Mi cuenta"), direccion, qx, qy, par };
  agregar(c);
  return c;
}

// ——— Llave del dispositivo: huella, rostro o PIN ———

export const hayLlaveDeDispositivo = () => typeof PublicKeyCredential === "function" && Boolean(navigator.credentials);

const reto32 = () => crypto.getRandomValues(new Uint8Array(32));

async function nuevaCredencial(nombre: string) {
  const c = (await navigator.credentials.create({
    publicKey: {
      challenge: reto32(),
      rp: { name: "KriptoNodo", id: location.hostname },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: nombre, displayName: nombre },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
      attestation: "none",
    },
  })) as PublicKeyCredential | null;
  const publica = (c?.response as AuthenticatorAttestationResponse | undefined)?.getPublicKey();
  if (!c || !publica) throw new Error("El dispositivo no entregó la llave");
  const punto = new Uint8Array(publica).slice(-64);
  return { qx: toHex(punto.slice(0, 32)), qy: toHex(punto.slice(32)), credencial: base64url(new Uint8Array(c.rawId)) };
}

export async function crearDeDispositivo(): Promise<Cuenta> {
  const nombre = siguienteNombre("Mi cuenta");
  const { qx, qy, credencial } = await nuevaCredencial(nombre);
  const direccion = await crearEnRed(qx, qy);
  const c: Cuenta = { id: direccion, tipo: "dispositivo", nombre, direccion, qx, qy, credencial };
  agregar(c);
  return c;
}

/**
 * Entra con una llave que ya existe (por ejemplo, sincronizada desde otro teléfono). La llave no dice cuál
 * es su parte pública, pero se puede calcular a partir de una firma: salen dos candidatas y solo una
 * tiene cuenta en la red.
 */
export async function recuperar(): Promise<Cuenta> {
  const c = (await navigator.credentials.get({
    publicKey: { challenge: reto32(), rpId: location.hostname, userVerification: "preferred" },
  })) as PublicKeyCredential | null;
  if (!c) throw new Error("No se eligió ninguna llave");
  const r = c.response as AuthenticatorAssertionResponse;
  const sha = async (b: BufferSource) => new Uint8Array(await crypto.subtle.digest("SHA-256", b));
  const datos = new Uint8Array([...new Uint8Array(r.authenticatorData), ...(await sha(r.clientDataJSON))]);
  const h = await sha(datos);
  const cruda = derACruda(new Uint8Array(r.signature));
  const sitio = BigInt(estado.ver().info!.sitio);
  for (const bit of [0, 1]) {
    let punto: Uint8Array;
    try {
      punto = p256.Signature.fromCompact(cruda).addRecoveryBit(bit).recoverPublicKey(h).toRawBytes(false);
    } catch {
      continue;
    }
    const [qx, qy] = [toHex(punto.slice(1, 33)), toHex(punto.slice(33))];
    const direccion = await leer<Address>("fabrica", "direccion", [qx, qy, sitio]);
    if (!(await publico().getCode({ address: direccion }))) continue;
    const cuenta: Cuenta = {
      id: direccion,
      tipo: "dispositivo",
      nombre: siguienteNombre("Mi cuenta"),
      direccion,
      qx,
      qy,
      credencial: base64url(new Uint8Array(c.rawId)),
    };
    agregar(cuenta);
    return cuenta;
  }
  throw new Error("Esa llave todavía no tiene una cuenta en esta red. Crea una nueva.");
}

function llaveDeDispositivo(c: Cuenta): Llave {
  return {
    qx: c.qx!,
    qy: c.qy!,
    async firmar(reto) {
      const a = (await navigator.credentials.get({
        publicKey: {
          challenge: reto as BufferSource,
          rpId: location.hostname,
          allowCredentials: [{ type: "public-key", id: deBase64url(c.credencial!) as BufferSource }],
          userVerification: "preferred",
        },
      })) as PublicKeyCredential | null;
      if (!a) throw new Error("No se firmó nada");
      const r = a.response as AuthenticatorAssertionResponse;
      return {
        ...separarFirma(derACruda(new Uint8Array(r.signature))),
        authenticatorData: new Uint8Array(r.authenticatorData),
        clientDataJSON: new TextDecoder().decode(r.clientDataJSON),
      };
    },
  };
}

// ——— Billeteras de afuera (MetaMask y parecidas) ———

export type Billetera = { nombre: string; icono?: string; id: string; proveedor: EIP1193Provider };
const billeteras = new Map<string, Billetera>();

addEventListener("eip6963:announceProvider", ((e: CustomEvent) => {
  const { info, provider } = e.detail as { info: { rdns: string; name: string; icon: string }; provider: EIP1193Provider };
  billeteras.set(info.rdns, { id: info.rdns, nombre: info.name, icono: info.icon, proveedor: provider });
}) as EventListener);

export function verBilleteras(): Billetera[] {
  dispatchEvent(new Event("eip6963:requestProvider"));
  return [...billeteras.values()];
}

const proveedores = new Map<string, EIP1193Provider>();

export async function conectarExterna(b: Billetera): Promise<Cuenta> {
  const [d] = await b.proveedor.request({ method: "eth_requestAccounts" });
  if (!d) throw new Error("La billetera no compartió ninguna cuenta");
  const direccion = getAddress(d);
  proveedores.set(direccion, b.proveedor);
  const c: Cuenta = { id: direccion, tipo: "externa", nombre: b.nombre, direccion };
  agregar(c);
  return c;
}

async function clienteExterno(c: Cuenta) {
  const proveedor = proveedores.get(c.direccion);
  if (!proveedor) throw new Error("Vuelve a conectar tu billetera");
  const w = createWalletClient({ account: c.direccion, chain: cadena, transport: custom(proveedor) });
  if ((await w.getChainId()) !== cadena.id) {
    await w.switchChain({ id: cadena.id }).catch(async () => {
      await w.addChain({ chain: cadena });
      await w.switchChain({ id: cadena.id });
    });
  }
  return w;
}

// ——— Firmar ———

const llaveDe = (c: Cuenta): Promise<Llave> =>
  c.tipo === "navegador" ? llaveDeNavegador(c.par!, location.origin) : Promise.resolve(llaveDeDispositivo(c));

/** Firma un mensaje con tipo. Funciona sin conexión, menos con billeteras de afuera que la pidan. */
export async function firmarTipado(
  c: Cuenta,
  domain: { name: string; version: string; chainId: number; verifyingContract: Address },
  types: Tipos,
  primaryType: string,
  message: Record<string, unknown>,
): Promise<Hex> {
  const datos = { domain, types, primaryType, message } as Parameters<typeof hashTypedData>[0];
  if (c.tipo === "externa") {
    const w = await clienteExterno(c);
    return w.signTypedData(datos as never);
  }
  const raiz = raizParaFirmar();
  return firmarHuella(await llaveDe(c), raiz, huellaMensaje(c.direccion, domain.chainId, hashTypedData(datos)));
}

export type Paso = { contrato: Contrato; funcion: string; args: unknown[] } | { propia: string; args: unknown[] };

/** Envía una lista de pasos: en una cuenta KriptoNodo va todo en una sola firma, y la red la paga el relevo. */
export async function enviar(c: Cuenta, pasos: Paso[]): Promise<void> {
  const llamadas: Llamada[] = pasos.map((p) =>
    "propia" in p
      ? {
          destino: c.direccion,
          valor: 0n,
          datos: encodeFunctionData({ abi: abis.cuenta as unknown as Abi, functionName: p.propia, args: p.args }),
        }
      : {
          destino: dirDe(p.contrato),
          valor: 0n,
          datos: encodeFunctionData({ abi: abis[p.contrato] as unknown as Abi, functionName: p.funcion, args: p.args }),
        },
  );

  if (c.tipo === "externa") {
    const w = await clienteExterno(c);
    for (const l of llamadas) {
      // Se prueba antes de pedir la firma, para que nadie pague por algo que va a fallar.
      await publico().call({ account: c.direccion, to: l.destino, data: l.datos });
      const hash = await w.sendTransaction({ to: l.destino, data: l.datos });
      const r = await publico().waitForTransactionReceipt({ hash });
      if (r.status !== "success") throw new Error("La red rechazó la operación");
    }
    return;
  }

  const raiz = raizParaFirmar();
  const [nonce, hora] = await Promise.all([
    publico().readContract({ address: c.direccion, abi: abis.cuenta, functionName: "nonce" }),
    horaDeLaRed(),
  ]);
  const plazo = BigInt(hora + 600);
  const firma = await firmarHuella(await llaveDe(c), raiz, huellaOrden(c.direccion, cadena.id, llamadas, nonce, plazo));
  await api("/relevo", { cuenta: c.direccion, llamadas, plazo, firma });
}

export async function agregarOtraLlave(c: Cuenta) {
  const { qx, qy } = await nuevaCredencial(`${c.nombre} (respaldo)`);
  await enviar(c, [{ propia: "agregarLlave", args: [qx, qy] }]);
  latir();
}

export async function pedirDolares(c: Cuenta) {
  await api("/grifo", { quien: c.direccion });
  avisar("Llegaron 1,000 dólares de prueba");
  latir();
}

/** Si la red simulada empezó de cero, vuelve a crear en ella las cuentas que ya tenías. */
export async function revivirCuentas() {
  for (const c of estado.ver().cuentas) {
    if (c.tipo === "externa" || (await publico().getCode({ address: c.direccion }))) continue;
    await crearEnRed(c.qx!, c.qy!);
  }
}
