import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { abis } from "../compartido/abis.ts";
import { demostrar, hermanosDe, Identity, reconstruir } from "../compartido/reputacion.ts";
import { traerCircuito } from "../scripts/circuito.ts";
import { montar, rechazo, USD } from "./ayuda.ts";

let m: Awaited<ReturnType<typeof montar>>;
let circuito: { wasm: string; zkey: string };
const CUMPLIDOR = 0;
const llave = privateKeyToAccount(generatePrivateKey()).address;
const identidades = [new Identity("uno"), new Identity("dos"), new Identity("tres")];

// Quien demuestra es la cuenta 7: una cuenta nueva, sin historial y sin relación visible con la 1.
const NUEVA = 7;

before(async () => {
  circuito = await traerCircuito();
  m = await montar();
  await m.fondear(1, 2, 3, NUEVA);
  await m.hacer(5, "segundos", "publicar", [m.cuentas[6], "Taller", "", USD(10), 2000, 0]);
});

// La librería deja hilos de cálculo abiertos.
after(() => setTimeout(() => process.exit(), 200).unref());

async function cumplir(quien: number, veces: number) {
  for (let i = 0; i < veces; i++) {
    const otro = m.cuentas[8 + (i % 2)];
    const tramos = [{ monto: USD(1), condicion: 0, detalle: "{}" }];
    await m.hacer(quien, "tratos", "proponer", [otro, "Encargo", (await m.ahora()) + 1000n, tramos]);
    const id = await m.leer<bigint>("tratos", "total");
    await m.hacer(8 + (i % 2), "tratos", "aceptar", [id]);
    await m.hacer(quien, "tratos", "aprobar", [id, 0n]);
  }
}

const miembros = async () =>
  reconstruir(
    (await m.publico.getContractEvents({
      address: m.dir.reputacion,
      abi: abis.reputacion,
      fromBlock: 0n,
    }).then((l) => l.filter((e) => /AlGrupo|DelGrupo/.test(e.eventName) && (e.args as { nivel: number }).nivel === 0))) as never,
  );

test("solo entra al grupo quien ya cumplió, y una sola vez", async () => {
  assert.equal(await rechazo(m.hacer(1, "reputacion", "entrar", [CUMPLIDOR, identidades[0].commitment])), "NoCumpleLosRequisitos");
  for (const i of [1, 2, 3]) {
    await cumplir(i, 3);
    await m.hacer(i, "reputacion", "entrar", [CUMPLIDOR, identidades[i - 1].commitment]);
  }
  assert.equal(await rechazo(m.hacer(1, "reputacion", "entrar", [CUMPLIDOR, 99n])), "YaEstaEnElGrupo");
  assert.equal(await m.leer("reputacion", "tamano", [CUMPLIDOR]), 3n);
});

test("nadie puede anotarse reputación a mano ni agregar módulos después", async () => {
  assert.equal(await rechazo(m.hacer(1, "reputacion", "anotar", [m.cuentas[1], m.cuentas[2], 0, true])), "NoAutorizado");
  assert.equal(await rechazo(m.hacer(0, "reputacion", "conectar", [[m.cuentas[1]]])), "YaConectada");
});

test("una cuenta sin historial demuestra que cumple y obtiene la rebaja, sin decir quién es", async () => {
  const alcance = await m.leer<bigint>("segundos", "alcanceDeHoy", [1n]);
  const prueba = await demostrar(identidades[0], await miembros(), alcance, m.cuentas[NUEVA], circuito);

  // Copiada por otra persona no sirve.
  assert.equal(await rechazo(m.hacer(2, "segundos", "abrirConReputacion", [1n, USD(5), llave, prueba])), "PruebaAjena");

  await m.hacer(NUEVA, "segundos", "abrirConReputacion", [1n, USD(5), llave, prueba]);
  const s = await m.leer("segundos", "verSesion", [1n]);
  assert.equal(s.tarifaHora, USD(8));
  assert.equal(await rechazo(m.hacer(NUEVA, "segundos", "abrirConReputacion", [1n, USD(5), llave, prueba])), "PruebaRepetida");
});

test("una prueba alterada no pasa", async () => {
  const id = 1n;
  await m.hacer(1, "tandas", "crear", ["Solo cumplidores", USD(1), 2, 3600, 0, true, true]);
  const alcance = await m.leer<bigint>("tandas", "alcanceDe", [id]);
  const p = await demostrar(identidades[1], await miembros(), alcance, m.cuentas[NUEVA], circuito);
  const mala = { ...p, nullifier: p.nullifier + 1n };
  assert.equal(await rechazo(m.hacer(NUEVA, "tandas", "entrarConReputacion", [id, mala])), "PruebaInvalida");
  assert.equal(await rechazo(m.hacer(NUEVA, "tandas", "entrar", [id])), "PideReputacion");
  await m.hacer(NUEVA, "tandas", "entrarConReputacion", [id, p]);

  // La misma persona con otra cuenta no puede tomar un segundo lugar.
  const otra = await demostrar(identidades[1], await miembros(), alcance, m.cuentas[2], circuito);
  assert.equal(await rechazo(m.hacer(2, "tandas", "entrarConReputacion", [id, otra])), "PruebaRepetida");
});

test("quien rompe una promesa sale del grupo y sus pruebas dejan de servir", async () => {
  assert.equal(await rechazo(m.hacer(4, "reputacion", "sacar", [CUMPLIDOR, m.cuentas[3], []])), "SigueCumpliendo");
  const tramos = [{ monto: USD(1), condicion: 0, detalle: "{}" }];
  await m.hacer(1, "tratos", "proponer", [m.cuentas[3], "No llega", (await m.ahora()) + 100n, tramos]);
  const id = await m.leer<bigint>("tratos", "total");
  await m.hacer(3, "tratos", "aceptar", [id]);
  await m.avanzar(4000);
  await m.hacer(1, "tratos", "recuperar", [id]);

  const antes = await miembros();
  await m.hacer(4, "reputacion", "sacar", [CUMPLIDOR, m.cuentas[3], hermanosDe(antes, identidades[2].commitment)]);
  assert.equal(await m.leer("reputacion", "tamano", [CUMPLIDOR]), 2n);
  assert.equal(await rechazo(m.hacer(3, "reputacion", "entrar", [CUMPLIDOR, 77n])), "NoCumpleLosRequisitos");
  await m.avanzar(16 * 60);
  const alcance = await m.leer<bigint>("segundos", "alcanceDeHoy", [1n]);
  const vieja = await demostrar(identidades[2], antes, alcance, m.cuentas[3], circuito);
  assert.equal(
    await rechazo(m.hacer(3, "segundos", "abrirConReputacion", [1n, USD(1), llave, vieja])),
    "Semaphore__MerkleTreeRootIsExpired",
  );

  // Los demás siguen pudiendo demostrar con el grupo actualizado.
  const buena = await demostrar(identidades[1], await miembros(), alcance, m.cuentas[NUEVA], circuito);
  await m.hacer(NUEVA, "segundos", "abrirConReputacion", [1n, USD(1), llave, buena]);
});
