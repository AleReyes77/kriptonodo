import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { dominio, NOMBRES, TIPO_LATIDO, TIPO_VALE, type Vale } from "../compartido/firmas.ts";
import { cadena, montar, rechazo, USD } from "./ayuda.ts";

let m: Awaited<ReturnType<typeof montar>>;
const DIA = 86_400;

before(async () => {
  m = await montar();
  await m.fondear(1, 2, 3, 4);
});

async function vale(de: number, para: number, monto: number, cambios: Partial<Vale> = {}) {
  const t = await m.ahora();
  const v: Vale = {
    de: m.cuentas[de],
    para: m.cuentas[para],
    monto: USD(monto),
    numero: BigInt("0x" + Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("hex")),
    emitido: t,
    vence: t + BigInt(2 * DIA),
    nota: "dos quintales de café",
    ...cambios,
  };
  const firma = await m.de(de).signTypedData({
    domain: dominio(NOMBRES.vales, cadena.id, m.dir.vales),
    types: TIPO_VALE,
    primaryType: "Vale",
    message: v,
  });
  return [v, firma] as const;
}

test("un vale firmado sin red lo cobra cualquiera, llega a quien debe y solo una vez", async () => {
  await m.hacer(1, "vales", "cargar", [USD(100)]);
  const v = await vale(1, 2, 30);
  const antes = await m.saldo(m.cuentas[2]);
  await m.hacer(4, "vales", "cobrar", [...v]);
  assert.equal((await m.saldo(m.cuentas[2])) - antes, USD(30));
  assert.equal(await rechazo(m.hacer(4, "vales", "cobrar", [...v])), "ValeUsado");
});

test("cambiar el monto o el destino rompe la firma", async () => {
  const [v, firma] = await vale(1, 2, 5);
  assert.equal(await rechazo(m.hacer(2, "vales", "cobrar", [{ ...v, monto: USD(50) }, firma])), "FirmaInvalida");
  assert.equal(await rechazo(m.hacer(3, "vales", "cobrar", [{ ...v, para: m.cuentas[3] }, firma])), "FirmaInvalida");
});

test("un vale vencido, eterno o del futuro no vale", async () => {
  const t = await m.ahora();
  const caso = async (c: Partial<Vale>) => rechazo(m.hacer(2, "vales", "cobrar", [...(await vale(1, 2, 1, c))]));
  assert.equal(await caso({ emitido: t - 100n, vence: t - 10n }), "ValeVencido");
  assert.equal(await caso({ vence: t + BigInt(30 * DIA) }), "ValeInvalido");
  assert.equal(await caso({ emitido: t + BigInt(DIA), vence: t + BigInt(2 * DIA) }), "ValeInvalido");
});

test("firmar de más: cobra lo que hay, queda deuda pública y una promesa rota", async () => {
  await m.hacer(3, "vales", "cargar", [USD(10)]);
  const a = await vale(3, 2, 8);
  const b = await vale(3, 4, 8);
  await m.hacer(2, "vales", "cobrar", [...a]);
  assert.equal(await rechazo(m.hacer(4, "vales", "cobrar", [...b])), `SinFondos(${USD(2)})`);
  assert.equal(await rechazo(m.hacer(2, "vales", "cobrarLoQueHaya", [...b])), "NoTeCorresponde");
  await m.hacer(4, "vales", "cobrarLoQueHaya", [...b]);
  assert.equal(await m.leer("vales", "deudaTotal", [m.cuentas[3]]), USD(6));
  assert.equal((await m.leer("reputacion", "historial", [m.cuentas[3]])).rotas, 1);
  await m.hacer(3, "vales", "pagarDeuda", [m.cuentas[4], USD(100)]);
  assert.equal(await m.leer("vales", "deudaTotal", [m.cuentas[3]]), 0n);
});

test("retirar la bolsa tarda más que la vida de un vale", async () => {
  await m.hacer(4, "vales", "cargar", [USD(20)]);
  const v = await vale(4, 1, 15);
  await m.hacer(4, "vales", "pedirRetiro", [USD(20)]);
  assert.equal(await rechazo(m.hacer(4, "vales", "retirar", [])), "TodaviaNo");
  await m.hacer(1, "vales", "cobrar", [...v]);
  await m.avanzar(3 * DIA + 10);
  const antes = await m.saldo(m.cuentas[4]);
  await m.hacer(4, "vales", "retirar", []);
  assert.equal((await m.saldo(m.cuentas[4])) - antes, USD(5));
});

// ——— Pago por segundo ———

const llave = privateKeyToAccount(generatePrivateKey());
const latido = (sesion: bigint, segundos: bigint, quien = llave): Promise<Hex> =>
  quien.signTypedData({
    domain: dominio(NOMBRES.segundos, cadena.id, m.dir.segundos),
    types: TIPO_LATIDO,
    primaryType: "Latido",
    message: { sesion, segundos },
  });

async function abrir(tope: number) {
  if ((await m.leer("segundos", "totalServicios")) === 0n) {
    await m.hacer(5, "segundos", "publicar", [m.cuentas[6], "Curso de contratos", "", USD(3.6), 2000, 0]);
  }
  await m.hacer(1, "segundos", "abrir", [1n, USD(tope), llave.address]);
  return m.leer<bigint>("segundos", "totalSesiones");
}

test("se cobra exactamente el tiempo del último latido y vuelve el resto", async () => {
  const id = await abrir(10);
  await m.avanzar(600);
  const [antesP, antesU] = [await m.saldo(m.cuentas[5]), await m.saldo(m.cuentas[1])];
  await m.hacer(6, "segundos", "cerrar", [id, 125n, await latido(id, 125n)]);
  assert.equal((await m.saldo(m.cuentas[5])) - antesP, USD(0.125));
  assert.equal((await m.saldo(m.cuentas[1])) - antesU, USD(9.875));
  assert.equal(await rechazo(m.hacer(6, "segundos", "cerrar", [id, 125n, await latido(id, 125n)])), "SesionYaCerrada");
});

test("el proveedor no puede inventar tiempo ni pasarse del tope", async () => {
  const id = await abrir(1);
  await m.avanzar(60);
  assert.equal(await rechazo(m.hacer(6, "segundos", "cerrar", [id, 50n, await latido(id, 40n)])), "LatidoInvalido");
  assert.equal(await rechazo(m.hacer(6, "segundos", "cerrar", [id, 9000n, await latido(id, 9000n)])), "LatidoInvalido");
  const ajena = privateKeyToAccount(generatePrivateKey());
  assert.equal(await rechazo(m.hacer(6, "segundos", "cerrar", [id, 50n, await latido(id, 50n, ajena)])), "LatidoInvalido");
  assert.equal(await rechazo(m.hacer(3, "segundos", "cerrar", [id, 50n, await latido(id, 50n)])), "NoTeCorresponde");
  await m.avanzar(5000);
  const antes = await m.saldo(m.cuentas[5]);
  await m.hacer(5, "segundos", "cerrar", [id, 5000n, await latido(id, 5000n)]);
  assert.equal((await m.saldo(m.cuentas[5])) - antes, USD(1));
});

test("si el proveedor desaparece, quien usa recupera lo suyo en una hora", async () => {
  const id = await abrir(5);
  await m.avanzar(100);
  await m.hacer(1, "segundos", "pedirCierre", [id, 50n]);
  assert.equal(await rechazo(m.hacer(1, "segundos", "terminarCierre", [id])), "TodaviaNo");
  await m.avanzar(3601);
  const antes = await m.saldo(m.cuentas[1]);
  await m.hacer(1, "segundos", "terminarCierre", [id]);
  assert.equal((await m.saldo(m.cuentas[1])) - antes, USD(4.95));
});

test("sin ningún latido no se cobra nada", async () => {
  const id = await abrir(5);
  const antes = await m.saldo(m.cuentas[1]);
  await m.hacer(6, "segundos", "cerrar", [id, 0n, "0x"]);
  assert.equal((await m.saldo(m.cuentas[1])) - antes, USD(5));
  assert.equal(await m.saldo(m.dir.segundos), 0n);
});
