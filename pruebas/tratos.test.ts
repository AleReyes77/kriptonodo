import assert from "node:assert/strict";
import { before, test } from "node:test";
import { keccak256, toHex, zeroHash, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { montar, rechazo, USD } from "./ayuda.ts";

let m: Awaited<ReturnType<typeof montar>>;
const CLIENTE = 1;
const TRABAJA = 2;
const [VISTO, PR, API, ARCHIVO] = [0, 1, 2, 3];
const DIA = 86_400n;

before(async () => {
  m = await montar(3, 2);
  await m.fondear(CLIENTE, TRABAJA, 3, 4);
});

async function proponer(tramos: [number, number][], aceptar = true) {
  await m.hacer(CLIENTE, "tratos", "proponer", [
    m.cuentas[TRABAJA],
    "Tienda en línea",
    (await m.ahora()) + 10n * DIA,
    tramos.map(([monto, condicion]) => ({ monto: USD(monto), condicion, detalle: "{}" })),
  ]);
  const id = await m.leer<bigint>("tratos", "total");
  if (aceptar) await m.hacer(TRABAJA, "tratos", "aceptar", [id]);
  return id;
}

test("un Pull Request verificado paga al instante, y la constancia no sirve dos veces ni para otro tramo", async () => {
  const id = await proponer([[40, PR], [60, API]]);
  const antes = await m.saldo(m.cuentas[TRABAJA]);
  const asunto = await m.leer<Hex>("tratos", "asuntoDe", [id, 0n]);
  const c = await m.constancia(asunto, '{"pr":7}', m.cuentas[TRABAJA], m.testigos.slice(0, 2));
  await m.hacer(4, "tratos", "soltar", [id, 0n, ...c]);
  assert.equal((await m.saldo(m.cuentas[TRABAJA])) - antes, USD(40));
  assert.equal(await rechazo(m.hacer(4, "tratos", "soltar", [id, 0n, ...c])), "EstadoIncorrecto");
  assert.match(await rechazo(m.hacer(4, "tratos", "soltar", [id, 1n, ...c])), /^FirmaAjena/);
  const h = await m.leer("reputacion", "historial", [m.cuentas[TRABAJA]]);
  assert.equal(h.codigo, 1);
});

test("hacen falta dos verificadores distintos: uno solo, repetido o ajeno, no alcanza", async () => {
  const id = await proponer([[10, API]]);
  const asunto = await m.leer<Hex>("tratos", "asuntoDe", [id, 0n]);
  const quien = m.cuentas[TRABAJA];
  const [a, b] = m.testigos;
  const intento = async (firmantes: typeof m.testigos) =>
    rechazo(m.hacer(4, "tratos", "soltar", [id, 0n, ...(await m.constancia(asunto, "x", quien, firmantes))]));
  assert.equal(await intento([a]), "FaltanFirmas");
  assert.match(await intento([a, a]), /^FirmaAjena/);
  assert.match(await intento([a, privateKeyToAccount(generatePrivateKey())]), /^FirmaAjena/);
  // Una constancia a nombre de otra persona tampoco desvía el dinero.
  const desviada = await m.constancia(asunto, "x", m.cuentas[4], [a, b]);
  assert.match(await rechazo(m.hacer(4, "tratos", "soltar", [id, 0n, ...desviada])), /^FirmaAjena/);
});

test("archivo cifrado: la llave y el dinero cambian de manos en un solo paso", async () => {
  const id = await proponer([[25, ARCHIVO]]);
  const llave = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const archivo = keccak256("0xc1f4ad0");
  await m.hacer(TRABAJA, "tratos", "depositarArchivo", [id, 0n, archivo, keccak256(llave)]);
  const asunto = await m.leer<Hex>("tratos", "asuntoDe", [id, 0n]);
  const c = await m.constancia(asunto, "disponible", m.cuentas[TRABAJA], m.testigos.slice(0, 2));
  assert.equal(await rechazo(m.hacer(TRABAJA, "tratos", "entregarLlave", [id, 0n, zeroHash, ...c])), "LlaveIncorrecta");
  assert.equal(await rechazo(m.hacer(4, "tratos", "entregarLlave", [id, 0n, llave, ...c])), "NoTeCorresponde");

  // Si cambia el archivo después de verificado, la constancia vieja deja de servir.
  await m.hacer(TRABAJA, "tratos", "depositarArchivo", [id, 0n, keccak256("0x01"), keccak256(llave)]);
  assert.match(await rechazo(m.hacer(TRABAJA, "tratos", "entregarLlave", [id, 0n, llave, ...c])), /^FirmaAjena/);
  await m.hacer(TRABAJA, "tratos", "depositarArchivo", [id, 0n, archivo, keccak256(llave)]);

  const antes = await m.saldo(m.cuentas[TRABAJA]);
  await m.hacer(TRABAJA, "tratos", "entregarLlave", [id, 0n, llave, ...c]);
  assert.equal((await m.saldo(m.cuentas[TRABAJA])) - antes, USD(25));
  const [trato, tramos] = await m.leer<[{ estado: number }, { llave: Hex }[]]>("tratos", "ver", [id]);
  assert.equal(tramos[0].llave, llave);
  assert.equal(trato.estado, 2);
});

test("el cliente no puede arrepentirse a medio trabajo, pero recupera lo no entregado al vencer", async () => {
  const id = await proponer([[10, VISTO], [30, VISTO]]);
  assert.equal(await rechazo(m.hacer(CLIENTE, "tratos", "cancelar", [id])), "NoTeCorresponde");
  assert.equal(await rechazo(m.hacer(CLIENTE, "tratos", "recuperar", [id])), "TodaviaEnPlazo");
  await m.hacer(CLIENTE, "tratos", "aprobar", [id, 0n]);
  await m.avanzar(Number(10n * DIA) + 3700);
  const antes = await m.saldo(m.cuentas[CLIENTE]);
  await m.hacer(CLIENTE, "tratos", "recuperar", [id]);
  assert.equal((await m.saldo(m.cuentas[CLIENTE])) - antes, USD(30));
  const h = await m.leer("reputacion", "historial", [m.cuentas[TRABAJA]]);
  assert.equal(h.rotas, 1);
});

test("antes de aceptarse se puede deshacer y vuelve todo; quien no aceptó no cobra", async () => {
  const antes = await m.saldo(m.cuentas[CLIENTE]);
  const id = await proponer([[15, VISTO]], false);
  assert.equal(await rechazo(m.hacer(CLIENTE, "tratos", "aprobar", [id, 0n])), "EstadoIncorrecto");
  await m.hacer(CLIENTE, "tratos", "cancelar", [id]);
  assert.equal(await m.saldo(m.cuentas[CLIENTE]), antes);
  assert.equal(await rechazo(m.hacer(TRABAJA, "tratos", "aceptar", [id])), "EstadoIncorrecto");
});

test("recompensa: varios suman, cobra el primero verificado y nadie más", async () => {
  const vence = (await m.ahora()) + 5n * DIA;
  await m.hacer(CLIENTE, "recompensas", "crear", ["org/repo", 12n, "Se cae al guardar", vence, USD(50)]);
  await m.hacer(3, "recompensas", "sumar", [1n, USD(20)]);
  const asunto = await m.leer<Hex>("recompensas", "asuntoDe", [1n]);
  const dos = m.testigos.slice(1);
  const c = await m.constancia(asunto, '{"pr":30}', m.cuentas[5], dos);
  assert.match(await rechazo(m.hacer(4, "recompensas", "pagar", [1n, m.cuentas[4], ...c])), /^FirmaAjena/);
  await m.hacer(4, "recompensas", "pagar", [1n, m.cuentas[5], ...c]);
  assert.equal(await m.saldo(m.cuentas[5]), USD(70));
  const otra = await m.constancia(asunto, '{"pr":31}', m.cuentas[4], dos);
  assert.equal(await rechazo(m.hacer(4, "recompensas", "pagar", [1n, m.cuentas[4], ...otra])), "YaTermino");
});

test("recompensa vencida: cada quien recupera lo suyo, una sola vez", async () => {
  const vence = (await m.ahora()) + DIA;
  await m.hacer(CLIENTE, "recompensas", "crear", ["org/repo", 13n, "Otro error", vence, USD(5)]);
  await m.hacer(3, "recompensas", "sumar", [2n, USD(7)]);
  assert.equal(await rechazo(m.hacer(3, "recompensas", "recuperar", [2n])), "TodaviaNo");
  await m.avanzar(Number(DIA) + 3700);
  const antes = await m.saldo(m.cuentas[3]);
  await m.hacer(3, "recompensas", "recuperar", [2n]);
  assert.equal((await m.saldo(m.cuentas[3])) - antes, USD(7));
  assert.equal(await rechazo(m.hacer(3, "recompensas", "recuperar", [2n])), "DatosInvalidos");
  await m.hacer(CLIENTE, "recompensas", "recuperar", [2n]);
  assert.equal(await m.saldo(m.dir.recompensas), 0n);
});
