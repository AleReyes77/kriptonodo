import assert from "node:assert/strict";
import { before, test } from "node:test";
import { encodeFunctionData, keccak256, toBytes, zeroHash, type Address, type Hex } from "viem";
import { abis } from "../compartido/abis.ts";
import {
  firmarHuella,
  huellaMensaje,
  huellaOrden,
  llaveDeNavegador,
  nuevoPar,
  type Llamada,
  type Llave,
} from "../compartido/firmas.ts";
import { montar, rechazo, USD, cadena } from "./ayuda.ts";

const ORIGEN = "https://kriptonodo.test";
const RAIZ = keccak256(toBytes("codigo v1"));
const RAIZ2 = keccak256(toBytes("codigo v2"));

let m: Awaited<ReturnType<typeof montar>>;
let par: CryptoKeyPair;
let llave: Llave;
let cuenta: Address;

before(async () => {
  m = await montar();
  await m.hacer(0, "sello", "registrar", ["KriptoNodo", RAIZ, "", [ORIGEN]]);
  par = await nuevoPar();
  llave = await llaveDeNavegador(par, ORIGEN);
  cuenta = await m.leer("fabrica", "direccion", [llave.qx, llave.qy, 1n]);
  await m.hacer(1, "fabrica", "crear", [llave.qx, llave.qy, 1n]);
  await m.hacer(1, "dolar", "pedir", [cuenta]);
});

const pagar = (monto: bigint): Llamada => ({
  destino: m.dir.dolar,
  valor: 0n,
  datos: encodeFunctionData({ abi: abis.dolar, functionName: "transfer", args: [m.cuentas[5], monto] }),
});

async function ordenar(l: Llave, raiz: Hex, llamadas: Llamada[], cambios: { nonce?: bigint; plazo?: bigint } = {}) {
  const nonce =
    cambios.nonce ?? ((await m.publico.readContract({ address: cuenta, abi: abis.cuenta, functionName: "nonce" })) as bigint);
  const plazo = cambios.plazo ?? (await m.ahora()) + 300n;
  const firma = await firmarHuella(l, raiz, huellaOrden(cuenta, cadena.id, llamadas, nonce, plazo));
  const pedido = {
    address: cuenta,
    abi: abis.cuenta,
    functionName: "ejecutar",
    args: [llamadas, plazo, firma],
    account: m.cuentas[1],
  } as const;
  await m.publico.simulateContract(pedido);
  const hash = await m.de(1).writeContract(pedido);
  await m.publico.waitForTransactionReceipt({ hash });
  return pedido;
}

test("la dirección se conoce antes de crear la cuenta y crearla dos veces no hace daño", async () => {
  assert.ok(await m.publico.getCode({ address: cuenta }));
  await m.hacer(2, "fabrica", "crear", [llave.qx, llave.qy, 1n]);
});

test("cumple una orden firmada en el sitio original, y no se puede repetir", async () => {
  const pedido = await ordenar(llave, RAIZ, [pagar(USD(3)), pagar(USD(2))]);
  assert.equal(await m.saldo(m.cuentas[5]), USD(5));
  assert.equal(await rechazo(m.publico.simulateContract(pedido)), "FirmaRechazada(6)");
});

test("un clon en otra dirección no puede mover el dinero aunque tenga la misma llave", async () => {
  const enClon = await llaveDeNavegador(par, "https://kriptonodo-premios.test");
  assert.equal(await rechazo(ordenar(enClon, RAIZ, [pagar(USD(1))])), "FirmaRechazada(1)");
});

test("un código que no es el publicado se rechaza, aunque la dirección sea la buena", async () => {
  assert.equal(await rechazo(ordenar(llave, RAIZ2, [pagar(USD(1))])), "FirmaRechazada(2)");
  assert.equal(await rechazo(ordenar(llave, zeroHash, [pagar(USD(1))])), "FirmaRechazada(2)");
});

test("no se puede cambiar el origen ni la raíz después de firmar", async () => {
  const enClon = await llaveDeNavegador(par, "https://kriptonodo-premios.test");
  const trampa: Llave = {
    ...enClon,
    firmar: async (reto) => {
      const a = await enClon.firmar(reto);
      return { ...a, clientDataJSON: a.clientDataJSON.replace("https://kriptonodo-premios.test", ORIGEN) };
    },
  };
  assert.equal(await rechazo(ordenar(trampa, RAIZ, [pagar(USD(1))])), "FirmaRechazada(6)");
});

test("una firma hecha dentro de un marco ajeno se rechaza", async () => {
  const enMarco: Llave = {
    ...llave,
    firmar: async (reto) => {
      const falsa = await llaveDeNavegador(par, ORIGEN);
      const a = await falsa.firmar(reto);
      return { ...a, clientDataJSON: a.clientDataJSON.replace('"crossOrigin":false', '"crossOrigin":true') };
    },
  };
  assert.equal(await rechazo(ordenar(enMarco, RAIZ, [pagar(USD(1))])), "FirmaRechazada(5)");
});

test("otra llave no sirve, y una orden vencida tampoco", async () => {
  const ajena = await llaveDeNavegador(await nuevoPar(), ORIGEN);
  assert.equal(await rechazo(ordenar(ajena, RAIZ, [pagar(USD(1))])), "FirmaRechazada(4)");
  assert.equal(await rechazo(ordenar(llave, RAIZ, [pagar(USD(1))], { plazo: 1n })), "OrdenVencida");
});

test("si una llamada de la lista falla, no se cumple ninguna", async () => {
  const antes = await m.saldo(m.cuentas[5]);
  const r = await rechazo(ordenar(llave, RAIZ, [pagar(USD(1)), pagar(USD(999_999))]));
  assert.notEqual(r, "no hubo rechazo");
  assert.equal(await m.saldo(m.cuentas[5]), antes);
});

test("se agrega otra llave, se quita la primera y nunca queda sin ninguna", async () => {
  const segunda = await llaveDeNavegador(await nuevoPar(), ORIGEN);
  const datos = (nombre: "agregarLlave" | "quitarLlave", l: Llave): Llamada => ({
    destino: cuenta,
    valor: 0n,
    datos: encodeFunctionData({ abi: abis.cuenta, functionName: nombre, args: [l.qx, l.qy] }),
  });
  await ordenar(llave, RAIZ, [datos("agregarLlave", segunda)]);
  await ordenar(segunda, RAIZ, [pagar(USD(1))]);
  await ordenar(segunda, RAIZ, [datos("quitarLlave", llave)]);
  assert.equal(await rechazo(ordenar(llave, RAIZ, [pagar(USD(1))])), "FirmaRechazada(4)");
  assert.equal(await rechazo(ordenar(segunda, RAIZ, [datos("quitarLlave", segunda)])), "UltimaLlave");
  await ordenar(segunda, RAIZ, [datos("agregarLlave", llave)]);
  await ordenar(llave, RAIZ, [pagar(USD(1))]);
});

test("nadie de afuera puede agregar llaves", async () => {
  const p = { address: cuenta, abi: abis.cuenta, functionName: "agregarLlave", args: [RAIZ, RAIZ], account: m.cuentas[3] } as const;
  assert.equal(await rechazo(m.publico.simulateContract(p)), "SoloLaCuenta");
});

test("al publicar una versión nueva, la anterior vale solo durante la gracia", async () => {
  await m.hacer(0, "sello", "publicar", [1n, RAIZ2, "", 3600n]);
  await ordenar(llave, RAIZ, [pagar(USD(1))]);
  await ordenar(llave, RAIZ2, [pagar(USD(1))]);
  await m.avanzar(3700);
  assert.equal(await rechazo(ordenar(llave, RAIZ, [pagar(USD(1))])), "FirmaRechazada(2)");
  await ordenar(llave, RAIZ2, [pagar(USD(1))]);
  await m.hacer(0, "sello", "detener", [1n, true]);
  assert.equal(await rechazo(ordenar(llave, RAIZ2, [pagar(USD(1))])), "FirmaRechazada(3)");
  await m.hacer(0, "sello", "detener", [1n, false]);
});

test("solo el dueño cambia el sello, y puede retirar una dirección", async () => {
  assert.equal(await rechazo(m.hacer(3, "sello", "publicar", [1n, RAIZ, "", 0n])), "NoEsTuSitio");
  await m.hacer(0, "sello", "permitirOrigen", [1n, "https://otra.test"]);
  await m.hacer(0, "sello", "quitarOrigen", [1n, "https://otra.test"]);
  const [, origenes] = await m.leer<[unknown, string[]]>("sello", "ver", [1n]);
  assert.deepEqual(origenes, [ORIGEN]);
});

test("un vale firmado por la cuenta en un clon tampoco se cobra", async () => {
  const contenido = keccak256(toBytes("cualquier mensaje"));
  const h = huellaMensaje(cuenta, cadena.id, contenido);
  const ver = async (l: Llave) =>
    m.publico.readContract({
      address: cuenta,
      abi: abis.cuenta,
      functionName: "revisarFirma",
      args: [contenido, await firmarHuella(l, RAIZ2, h)],
    });
  assert.equal(await ver(llave), 0);
  assert.equal(await ver(await llaveDeNavegador(par, "https://kriptonodo-premios.test")), 1);
});
