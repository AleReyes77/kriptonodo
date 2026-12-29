import assert from "node:assert/strict";
import { before, test } from "node:test";
import { montar, rechazo, USD } from "./ayuda.ts";

let m: Awaited<ReturnType<typeof montar>>;
const SEMANA = 7 * 86_400;
const APORTE = 10;

type Miembro = { quien: string; aportes: number; recibido: bigint; recibio: boolean; retirado: boolean; garantia: bigint };

before(async () => {
  m = await montar();
  await m.fondear(0, 1, 2, 3, 4, 5);
});

async function crear(n: number, garantias: number, blindada: boolean) {
  await m.hacer(0, "tandas", "crear", ["Tanda del barrio", USD(APORTE), n, SEMANA, garantias, blindada, false]);
  const id = await m.leer<bigint>("tandas", "total");
  for (let i = 0; i < n; i++) await m.hacer(i, "tandas", "entrar", [id]);
  return id;
}

/** Espera hasta la fecha de cierre de la ronda y la cierra desde una cuenta ajena. */
async function vencer(id: bigint) {
  const [t] = await m.leer<[{ cierre: bigint }]>("tandas", "ver", [id]);
  await m.avanzar(Number(t.cierre - (await m.ahora())) + 1);
  await m.hacer(5, "tandas", "cerrarRonda", [id]);
}

const saldos = (n: number) => Promise.all(Array.from({ length: n }, (_, i) => m.saldo(m.cuentas[i])));

test("si todos cumplen, cada quien pone y recibe lo mismo, y la olla se entrega al último pago", async () => {
  const antes = await saldos(4);
  const id = await crear(4, 1, false);
  for (let r = 0; r < 4; r++) {
    for (let i = 0; i < 4; i++) await m.hacer(i, "tandas", "aportar", [id]);
    const [t, ms] = await m.leer<[{ ronda: number }, Miembro[]]>("tandas", "ver", [id]);
    assert.equal(ms[r].recibido, USD(APORTE * 4));
    if (r < 3) assert.equal(t.ronda, r + 1);
  }
  assert.deepEqual(await saldos(4), antes);
  assert.equal(await m.saldo(m.dir.tandas), 0n);
});

test("nadie cierra antes de tiempo, aporta dos veces ni entra a una tanda que ya empezó", async () => {
  const id = await crear(3, 0, false);
  assert.equal(await rechazo(m.hacer(0, "tandas", "cerrarRonda", [id])), "TodaviaNo");
  await m.hacer(0, "tandas", "aportar", [id]);
  assert.equal(await rechazo(m.hacer(0, "tandas", "aportar", [id])), "YaAportaste");
  assert.equal(await rechazo(m.hacer(4, "tandas", "aportar", [id])), "NoEstas");
  assert.equal(await rechazo(m.hacer(4, "tandas", "entrar", [id])), "EstadoIncorrecto");
  assert.equal(await rechazo(m.hacer(1, "tandas", "salir", [id])), "EstadoIncorrecto");
  while ((await m.leer<[{ estado: number }]>("tandas", "ver", [id]))[0].estado === 1) {
    await vencer(id);
  }
});

test("antes de empezar se puede salir con la garantía completa y los lugares se corren", async () => {
  const antes = await m.saldo(m.cuentas[1]);
  await m.hacer(0, "tandas", "crear", ["Otra", USD(APORTE), 3, SEMANA, 2, true, false]);
  const id = await m.leer<bigint>("tandas", "total");
  for (const i of [0, 1]) await m.hacer(i, "tandas", "entrar", [id]);
  await m.hacer(0, "tandas", "salir", [id]);
  await m.hacer(1, "tandas", "salir", [id]);
  assert.equal(await m.saldo(m.cuentas[1]), antes);
  assert.equal(await rechazo(m.hacer(1, "tandas", "salir", [id])), "NoEstas");
});

test("blindada: cobrar de primero y desaparecer no le quita nada a nadie", async () => {
  const antes = await saldos(4);
  const rotas = async () => (await m.leer("reputacion", "historial", [m.cuentas[0]])).rotas as number;
  const rotasAntes = await rotas();
  const id = await crear(4, 1, true);
  for (let i = 0; i < 4; i++) await m.hacer(i, "tandas", "aportar", [id]);
  // La cuenta 0 ya cobró y no vuelve a aparecer.
  for (let r = 1; r < 4; r++) {
    for (let i = 1; i < 4; i++) await m.hacer(i, "tandas", "aportar", [id]);
  }
  // La última ronda de la cuenta 0 sale de su garantía, y eso sí se anota como falla.
  await vencer(id);
  assert.deepEqual(await saldos(4), antes);
  assert.equal(await rotas(), rotasAntes + 1);
  assert.equal(await m.saldo(m.dir.tandas), 0n);
});

/** Generador repetible: si una semilla falla, se puede volver a correr igual. */
function azar(semilla: number) {
  return () => {
    semilla = (semilla * 1664525 + 1013904223) >>> 0;
    return semilla / 2 ** 32;
  };
}

for (const semilla of [1, 2, 3, 4, 5, 6, 7, 8]) {
  test(`gente que falla al azar, semilla ${semilla}: no se crea ni se pierde dinero`, async () => {
    const r = azar(semilla * 7919);
    const n = 3 + Math.floor(r() * 3);
    const blindada = semilla % 2 === 0;
    const garantias = Math.floor(r() * Math.min(n, 3));
    const cumple = Array.from({ length: n }, () => r() < 0.5);
    cumple[Math.floor(r() * n)] = true;
    const antes = await saldos(n);
    const id = await crear(n, garantias, blindada);

    for (let vueltas = 0; vueltas < 50; vueltas++) {
      const [t, ms] = await m.leer<[{ estado: number; ronda: number }, Miembro[]]>("tandas", "ver", [id]);
      if (t.estado === 2) break;
      for (let i = 0; i < n; i++) {
        const [t2] = await m.leer<[{ estado: number; ronda: number }]>("tandas", "ver", [id]);
        if (t2.estado !== 1 || t2.ronda !== t.ronda) break;
        if (ms[i].retirado || (!cumple[i] && r() < 0.6)) continue;
        await m.hacer(i, "tandas", "aportar", [id]);
      }
      const [t3] = await m.leer<[{ estado: number; ronda: number }]>("tandas", "ver", [id]);
      if (t3.estado === 1 && t3.ronda === t.ronda) {
        await vencer(id);
      }
    }

    const [t] = await m.leer<[{ estado: number }]>("tandas", "ver", [id]);
    assert.equal(t.estado, 2, "la tanda terminó");
    assert.equal(await m.saldo(m.dir.tandas), 0n, "no queda dinero atrapado");
    const despues = await saldos(n);
    const cambio = despues.map((d, i) => d - antes[i]);
    assert.equal(cambio.reduce((a, b) => a + b, 0n), 0n, "la suma no cambia");
    if (blindada) {
      cumple.forEach((c, i) => c && assert.ok(cambio[i] >= 0n, `quien cumplió (${i}) perdió ${cambio[i]}`));
    }
  });
}
