import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Identity } from "../compartido/reputacion.ts";
import { montar, rechazo, USD } from "./ayuda.ts";
import { CONSTRUCTOR, CUMPLIDOR, grupos } from "./grupos.ts";

let m: Awaited<ReturnType<typeof montar>>;
let g: Awaited<ReturnType<typeof grupos>>;
const [PRESTA, CUMPLE, OTRO, NUEVA, NUEVA2, NUEVA3, VECINO] = [1, 2, 3, 4, 5, 6, 7];
const DIA = 86_400;
const [idCumple, idOtro] = [new Identity("cumple"), new Identity("otro")];

const publicar = (o: Partial<Record<"monto" | "cargo" | "garantia" | "plazo" | "cupos" | "nivel", number>> = {}, quien = PRESTA) => {
  const { monto = 100, cargo = 5, garantia = 20, plazo = 30 * DIA, cupos = 3, nivel = CUMPLIDOR } = o;
  return m.hacer(quien, "credito", "publicar", [USD(monto), USD(cargo), USD(garantia), plazo, cupos, nivel, "Para herramientas"]);
};
const prueba = async (id: Identity, portador: number, nivel = CUMPLIDOR) =>
  g.probar(nivel, id, await m.leer<bigint>("credito", "alcance"), portador);

before(async () => {
  m = await montar();
  g = await grupos(m);
  await m.fondear(PRESTA, CUMPLE, OTRO, NUEVA, NUEVA2, NUEVA3, VECINO);
  for (const [quien, id] of [[CUMPLE, idCumple], [OTRO, idOtro]] as const) {
    await g.cumplir(quien);
    await m.hacer(quien, "reputacion", "entrar", [CUMPLIDOR, id.commitment]);
  }
});
after(() => setTimeout(() => process.exit(), 200).unref());

test("las condiciones de una oferta tienen límites", async () => {
  for (const mala of [
    { monto: 0, cargo: 0, garantia: 0 },
    { cargo: 21 }, // más del 20 %
    { garantia: 106 }, // garantía mayor que la deuda
    { monto: 250, cargo: 0, garantia: 49 }, // más de $200 sin cubrir
    { plazo: 3600 },
    { plazo: 181 * DIA },
    { cupos: 0 },
    { cupos: 101 },
    { nivel: 2 },
  ]) {
    assert.equal(await rechazo(publicar(mala)), "DatosInvalidos", JSON.stringify(mala));
  }
  const antes = await m.saldo(m.cuentas[PRESTA]);
  await publicar();
  assert.equal(antes - (await m.saldo(m.cuentas[PRESTA])), USD(300), "deposita todos los cupos al publicar");
});

test("una cuenta nueva pide prestado demostrando que cumple, sin decir quién es, y paga a tiempo", async () => {
  const p = await prueba(idCumple, NUEVA);
  assert.equal(await rechazo(m.hacer(OTRO, "credito", "pedir", [1n, USD(100), p])), "PruebaAjena");
  assert.equal(await rechazo(m.hacer(NUEVA, "credito", "pedir", [1n, USD(99), p])), "DatosInvalidos");

  const antes = await m.saldo(m.cuentas[NUEVA]);
  await m.hacer(NUEVA, "credito", "pedir", [1n, USD(100), p]);
  assert.equal((await m.saldo(m.cuentas[NUEVA])) - antes, USD(80), "recibe 100 y deja 20 en garantía");
  assert.equal(await rechazo(m.hacer(NUEVA, "credito", "pedir", [1n, USD(100), p])), "DebesOtroPrestamo(1)");

  const presta = await m.saldo(m.cuentas[PRESTA]);
  await m.hacer(NUEVA, "credito", "pagar", [1n, USD(40)]);
  assert.equal((await m.leer("credito", "verPrestamo", [1n])).estado, 0);
  // Otra persona puede ayudar, y nadie paga de más.
  await m.hacer(VECINO, "credito", "pagar", [1n, USD(500)]);
  assert.equal((await m.saldo(m.cuentas[PRESTA])) - presta, USD(105));
  assert.equal((await m.saldo(m.cuentas[NUEVA])) - antes, USD(60), "volvió la garantía completa");
  assert.equal((await m.leer("credito", "verPrestamo", [1n])).estado, 1);
  const h = await m.leer("reputacion", "historial", [m.cuentas[NUEVA]]);
  assert.deepEqual([h.cumplidas, h.rotas], [1, 0]);
  assert.equal(await rechazo(m.hacer(NUEVA, "credito", "pagar", [1n, USD(1)])), "EstadoIncorrecto");
});

test("una reputación solo sirve para una cuenta: no se puede pedir dos veces cambiando de cuenta", async () => {
  const conOtra = await prueba(idCumple, NUEVA2);
  assert.equal(await rechazo(m.hacer(NUEVA2, "credito", "pedir", [1n, USD(100), conOtra])), "ReputacionDeOtraCuenta");
  await m.hacer(NUEVA, "credito", "pedir", [1n, USD(100), await prueba(idCumple, NUEVA)]);
});

test("quien no paga pierde la garantía, queda anotado y no puede pedir más hasta saldar", async () => {
  assert.equal(await rechazo(m.hacer(PRESTA, "credito", "vencer", [2n])), "TodaviaNo");
  await m.avanzar(30 * DIA + 60);
  assert.equal(await rechazo(m.hacer(PRESTA, "credito", "vencer", [2n])), "TodaviaNo", "falta el día de gracia");
  await m.avanzar(DIA);

  const presta = await m.saldo(m.cuentas[PRESTA]);
  await m.hacer(VECINO, "credito", "vencer", [2n]);
  assert.equal((await m.saldo(m.cuentas[PRESTA])) - presta, USD(20), "la garantía cubre una parte");
  assert.equal((await m.leer("reputacion", "historial", [m.cuentas[NUEVA]])).rotas, 1);
  assert.equal(await rechazo(m.hacer(PRESTA, "credito", "vencer", [2n])), "EstadoIncorrecto");
  assert.equal(await rechazo(m.hacer(NUEVA, "credito", "pedir", [1n, USD(100), await prueba(idCumple, NUEVA)])), "DebesOtroPrestamo(2)");
  assert.equal(await rechazo(m.hacer(NUEVA3, "credito", "pedir", [1n, USD(100), await prueba(idCumple, NUEVA3)])), "ReputacionDeOtraCuenta");

  await m.hacer(NUEVA, "credito", "pagar", [2n, USD(85)]);
  assert.equal((await m.leer("credito", "verPrestamo", [2n])).estado, 3);
  assert.equal((await m.saldo(m.cuentas[PRESTA])) - presta, USD(105));
  const h = await m.leer("reputacion", "historial", [m.cuentas[NUEVA]]);
  assert.deepEqual([h.cumplidas, h.rotas], [1, 1], "pagar tarde no borra el incumplimiento");
  assert.equal(await m.leer("credito", "pendienteDe", [m.cuentas[NUEVA]]), 0n);
});

test("si la garantía cubre todo, lo que sobra vuelve y la deuda queda saldada", async () => {
  await publicar({ monto: 50, cargo: 0, garantia: 50, plazo: DIA, cupos: 1 });
  const oferta = await m.leer<bigint>("credito", "totalOfertas");
  await m.hacer(NUEVA2, "credito", "pedir", [oferta, USD(50), await prueba(idOtro, NUEVA2)]);
  const id = await m.leer<bigint>("credito", "totalPrestamos");
  await m.hacer(NUEVA2, "credito", "pagar", [id, USD(30)]);
  await m.avanzar(2 * DIA + 60);
  const debe = await m.saldo(m.cuentas[NUEVA2]);
  await m.hacer(PRESTA, "credito", "vencer", [id]);
  assert.equal((await m.saldo(m.cuentas[NUEVA2])) - debe, USD(30));
  assert.equal((await m.leer("credito", "verPrestamo", [id])).estado, 3);
  assert.equal(await m.leer("credito", "pendienteDe", [m.cuentas[NUEVA2]]), 0n);
  assert.equal(await rechazo(m.hacer(NUEVA2, "credito", "pedir", [oferta, USD(50), await prueba(idOtro, NUEVA2)])), "SinCupos");
});

test("quien presta recupera lo que nadie tomó, y solo eso", async () => {
  assert.equal(await rechazo(m.hacer(OTRO, "credito", "retirar", [1n])), "NoTeCorresponde");
  const antes = await m.saldo(m.cuentas[PRESTA]);
  await m.hacer(PRESTA, "credito", "retirar", [1n]);
  assert.equal((await m.saldo(m.cuentas[PRESTA])) - antes, USD(100));
  assert.equal(await rechazo(m.hacer(PRESTA, "credito", "retirar", [1n])), "SinCupos");
  assert.equal(await m.saldo(m.dir.credito), 0n, "no queda dinero atrapado");
});

test("una oferta para desarrolladores no acepta la prueba de cumplir a tiempo", async () => {
  await publicar({ nivel: CONSTRUCTOR, cupos: 1 });
  const oferta = await m.leer<bigint>("credito", "totalOfertas");
  await g.programar(OTRO, VECINO);
  assert.equal(await rechazo(m.hacer(OTRO, "reputacion", "entrar", [CONSTRUCTOR, 123n])), "OtraIdentidad");
  await m.hacer(OTRO, "reputacion", "entrar", [CONSTRUCTOR, idOtro.commitment]);
  await g.programar(CUMPLE, VECINO);
  await m.hacer(CUMPLE, "reputacion", "entrar", [CONSTRUCTOR, idCumple.commitment]);

  assert.equal(await rechazo(m.hacer(NUEVA2, "credito", "pedir", [oferta, USD(100), await prueba(idOtro, NUEVA2)])), "Semaphore__MerkleTreeRootIsNotPartOfTheGroup");
  await m.hacer(NUEVA2, "credito", "pedir", [oferta, USD(100), await prueba(idOtro, NUEVA2, CONSTRUCTOR)]);
  assert.equal(await rechazo(m.hacer(PRESTA, "credito", "pedir", [oferta, USD(100), await prueba(idCumple, PRESTA)])), "DatosInvalidos");
});
