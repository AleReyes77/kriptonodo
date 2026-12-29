import {
  concat,
  encodeAbiParameters,
  hashTypedData,
  hexToBytes,
  keccak256,
  toHex,
  type Address,
  type Hex,
  type TypedDataDomain,
} from "viem";

export type Llamada = { destino: Address; valor: bigint; datos: Hex };

/** Lo que entrega una llave de dispositivo, sea la del teléfono (WebAuthn) o la guardada en el navegador. */
export type Asercion = { r: Hex; s: Hex; authenticatorData: Uint8Array; clientDataJSON: string };

export type Llave = {
  qx: Hex;
  qy: Hex;
  firmar(reto: Uint8Array): Promise<Asercion>;
};

const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

const AUTH = {
  type: "tuple",
  name: "auth",
  components: [
    { name: "r", type: "bytes32" },
    { name: "s", type: "bytes32" },
    { name: "challengeIndex", type: "uint256" },
    { name: "typeIndex", type: "uint256" },
    { name: "authenticatorData", type: "bytes" },
    { name: "clientDataJSON", type: "string" },
  ],
} as const;

export const FIRMA = [
  {
    type: "tuple",
    components: [
      { name: "qx", type: "bytes32" },
      { name: "qy", type: "bytes32" },
      { name: "raiz", type: "bytes32" },
      AUTH,
    ],
  },
] as const;

const LLAMADAS = [
  {
    type: "tuple[]",
    components: [
      { name: "destino", type: "address" },
      { name: "valor", type: "uint256" },
      { name: "datos", type: "bytes" },
    ],
  },
] as const;

export const base64url = (b: Uint8Array) =>
  btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

export const deBase64url = (t: string) =>
  Uint8Array.from(atob(t.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

const dominioCuenta = (cuenta: Address, cadena: number): TypedDataDomain => ({
  name: "Cuenta KriptoNodo",
  version: "1",
  chainId: cadena,
  verifyingContract: cuenta,
});

export function huellaOrden(cuenta: Address, cadena: number, llamadas: Llamada[], nonce: bigint, plazo: bigint): Hex {
  return hashTypedData({
    domain: dominioCuenta(cuenta, cadena),
    types: {
      Orden: [
        { name: "llamadas", type: "bytes32" },
        { name: "nonce", type: "uint256" },
        { name: "plazo", type: "uint256" },
      ],
    },
    primaryType: "Orden",
    message: { llamadas: keccak256(encodeAbiParameters(LLAMADAS, [llamadas])), nonce, plazo },
  });
}

export function huellaMensaje(cuenta: Address, cadena: number, contenido: Hex): Hex {
  return hashTypedData({
    domain: dominioCuenta(cuenta, cadena),
    types: { Mensaje: [{ name: "contenido", type: "bytes32" }] },
    primaryType: "Mensaje",
    message: { contenido },
  });
}

/** Firma una huella con la llave y la deja lista para el contrato. `raiz` es la huella del código en uso. */
export async function firmarHuella(llave: Llave, raiz: Hex, huella: Hex): Promise<Hex> {
  const reto = hexToBytes(keccak256(concat([huella, raiz])));
  return armarFirma(llave, raiz, await llave.firmar(reto));
}

export const armarFirma = (llave: { qx: Hex; qy: Hex }, raiz: Hex, a: Awaited<ReturnType<Llave["firmar"]>>): Hex =>
  encodeAbiParameters(FIRMA, [
    {
      qx: llave.qx,
      qy: llave.qy,
      raiz,
      auth: {
        r: a.r,
        s: a.s,
        challengeIndex: 23n,
        typeIndex: 1n,
        authenticatorData: toHex(a.authenticatorData),
        clientDataJSON: a.clientDataJSON,
      },
    },
  ]);

/** Separa r y s, y deja s en su mitad baja, que es la única que acepta el contrato. */
export function separarFirma(cruda: Uint8Array): { r: Hex; s: Hex } {
  const r = toHex(cruda.slice(0, 32));
  let s = BigInt(toHex(cruda.slice(32, 64)));
  if (s > N / 2n) s = N - s;
  return { r, s: toHex(s, { size: 32 }) };
}

/** Los autenticadores entregan la firma en formato DER; aquí pasa a 64 bytes. */
export function derACruda(der: Uint8Array): Uint8Array {
  const salida = new Uint8Array(64);
  let i = 2;
  for (const base of [0, 32]) {
    if (der[i] !== 0x02) throw new Error("Firma ilegible");
    const largo = der[i + 1];
    let parte = der.slice(i + 2, i + 2 + largo);
    while (parte.length > 32) parte = parte.slice(1);
    salida.set(parte, base + 32 - parte.length);
    i += 2 + largo;
  }
  return salida;
}

const sha256 = async (b: Uint8Array) => new Uint8Array(await crypto.subtle.digest("SHA-256", b as BufferSource));

/**
 * Llave guardada por el navegador, sin huella ni rostro. Arma la misma respuesta que daría un teléfono,
 * con el origen de la página donde corre. La clave privada no se puede leer ni sacar del navegador.
 */
export async function llaveDeNavegador(par: CryptoKeyPair, origen: string): Promise<Llave> {
  const publica = new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey));
  return {
    qx: toHex(publica.slice(1, 33)),
    qy: toHex(publica.slice(33, 65)),
    async firmar(reto) {
      const clientDataJSON = `{"type":"webauthn.get","challenge":"${base64url(reto)}","origin":"${origen}","crossOrigin":false}`;
      const authenticatorData = new Uint8Array(37);
      authenticatorData.set(await sha256(new TextEncoder().encode(new URL(origen).hostname)), 0);
      authenticatorData[32] = 0x01; // presencia; la verificación por huella solo la da una llave física
      const mensaje = new Uint8Array(69);
      mensaje.set(authenticatorData, 0);
      mensaje.set(await sha256(new TextEncoder().encode(clientDataJSON)), 37);
      const cruda = new Uint8Array(
        await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, par.privateKey, mensaje as BufferSource),
      );
      return { ...separarFirma(cruda), authenticatorData, clientDataJSON };
    },
  };
}

export const nuevoPar = () =>
  crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]) as Promise<CryptoKeyPair>;

// ——— Mensajes con tipo que comparten la web, el servidor y los contratos ———

export const TIPO_VALE = {
  Vale: [
    { name: "de", type: "address" },
    { name: "para", type: "address" },
    { name: "monto", type: "uint256" },
    { name: "numero", type: "uint256" },
    { name: "emitido", type: "uint64" },
    { name: "vence", type: "uint64" },
    { name: "nota", type: "string" },
  ],
} as const;

export type Vale = {
  de: Address;
  para: Address;
  monto: bigint;
  numero: bigint;
  emitido: bigint;
  vence: bigint;
  nota: string;
};

export const TIPO_LATIDO = {
  Latido: [
    { name: "sesion", type: "uint256" },
    { name: "segundos", type: "uint64" },
  ],
} as const;

export const TIPO_CONSTANCIA = {
  Constancia: [
    { name: "asunto", type: "bytes32" },
    { name: "evidencia", type: "bytes32" },
    { name: "beneficiario", type: "address" },
    { name: "vence", type: "uint256" },
  ],
} as const;

/** Permiso de corta duración para subir o bajar el archivo de un tramo. */
export const TIPO_ACCESO = {
  Acceso: [
    { name: "accion", type: "string" },
    { name: "trato", type: "uint256" },
    { name: "tramo", type: "uint256" },
    { name: "vence", type: "uint256" },
  ],
} as const;

export const dominio = (name: string, cadena: number, contrato: Address) =>
  ({ name, version: "1", chainId: cadena, verifyingContract: contrato }) as const;

export const NOMBRES = {
  vales: "Vales KriptoNodo",
  segundos: "Pago por segundo KriptoNodo",
  verificadores: "Verificadores KriptoNodo",
  acceso: "Archivos KriptoNodo",
  accesos: "Accesos KriptoNodo",
} as const;
