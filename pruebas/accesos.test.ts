import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Identity, hermanosDe } from "../compartido/reputacion.ts";
import { montar, rechazo, USD } from "./ayuda.ts";
import { CONSTRUCTOR, grupos } from "./grupos.ts";

let m: Awaited<ReturnType<typeof montar>>;
let g: Awaited<ReturnType<typeof grupos>>;
const [PUBLICA, DEV, DEV2, NUEVA, NUEVA2, PAGA] = [1, 2, 3, 4, 5, 6];
const DIA = 86_400;
const HUELLA = `0x${"ab".repeat(32)}`;
const [idDev, idDev2] = [new Identity("dev"), new Identity("dev2")];
const prueba = async (id: Identity, recurso: bigint, portador: number, nivel = CONSTRUCTOR) =>
  g.probar(nivel, id, await m.leer<bigint>("accesos", "alcanceDe", [recurso]), portador);

before(async () => {
  m = await montar();
  g = await grupos(m);
  await m.fondear(DEV, DEV2, NUEVA, PAGA);
  for (const [quien, id] of [[DEV, idDev], [DEV2, idDev2]] as const) {
    await g.programar(quien, PAGA);
    await m.hacer(quien, "reputacion", "entrar", [CONSTRUCTOR, id.commitment]);
  }
});
after(() => setTimeout(() => process.exit(), 200).unref());

test("un desarrollador activo entra desde una cuenta nueva y el pase vence", async () => {
  assert.equal(await rechazo(m.hacer(PUBLICA, "accesos", "publicar", [CONSTRUCTOR, 60, HUELLA, "Muy corto", ""])), "DatosInvalidos");
  assert.equal(await rechazo(m.hacer(PUBLICA, "accesos", "publicar", [2, 7 * DIA, HUELLA, "Nivel raro", ""])), "DatosInvalidos");
  await m.hacer(PUBLICA, "accesos", "publicar", [CONSTRUCTOR, 7 * DIA, HUELLA, "Plantillas", "Para quien programa"]);

  assert.equal(await m.leer("accesos", "puede", [1n, m.cuentas[NUEVA]]), false);
  const p = await prueba(idDev, 1n, NUEVA);
  assert.equal(await rechazo(m.hacer(DEV2, "accesos", "entrar", [1n, p])), "PruebaAjena");
  await m.hacer(NUEVA, "accesos", "entrar", [1n, p]);
  assert.equal(await m.leer("accesos", "puede", [1n, m.cuentas[NUEVA]]), true);
  assert.equal(await m.leer("accesos", "puede", [1n, m.cuentas[PUBLICA]]), true, "quien publica siempre entra");

  // La misma persona no puede repartir pases a otras cuentas en el mismo periodo.
  const otra = await prueba(idDev, 1n, NUEVA2);
  const r = await rechazo(m.hacer(NUEVA2, "accesos", "entrar", [1n, otra]));
  assert.equal(r, "PruebaRepetida");

  await m.avanzar(7 * DIA + 1);
  assert.equal(await m.leer("accesos", "puede", [1n, m.cuentas[NUEVA]]), false);
  await m.hacer(NUEVA, "accesos", "entrar", [1n, await prueba(idDev, 1n, NUEVA)]);
});

test("solo quien publicó cambia el recurso, y en pausa no da pases nuevos", async () => {
  assert.equal(await rechazo(m.hacer(DEV, "accesos", "cambiar", [1n, false, HUELLA])), "NoTeCorresponde");
  await m.hacer(PUBLICA, "accesos", "cambiar", [1n, false, HUELLA]);
  assert.equal(await rechazo(m.hacer(DEV2, "accesos", "entrar", [1n, await prueba(idDev2, 1n, DEV2)])), "RecursoEnPausa");
  assert.equal(await m.leer("accesos", "puede", [1n, m.cuentas[NUEVA]]), true, "los pases dados siguen valiendo");
  await m.hacer(PUBLICA, "accesos", "cambiar", [1n, true, HUELLA]);
});

test("quien deja de programar sale del grupo y vuelve cuando entrega de nuevo", async () => {
  assert.equal(await rechazo(m.hacer(PAGA, "reputacion", "sacar", [CONSTRUCTOR, m.cuentas[DEV], []])), "SigueCumpliendo");
  await m.avanzar(181 * DIA);
  assert.equal(await m.leer("reputacion", "alcanza", [CONSTRUCTOR, m.cuentas[DEV]]), false);
  await g.programar(DEV2, PAGA);

  const antes = await g.miembros(CONSTRUCTOR);
  await m.hacer(PAGA, "reputacion", "sacar", [CONSTRUCTOR, m.cuentas[DEV], hermanosDe(antes, idDev.commitment)]);
  await assert.rejects(prueba(idDev, 1n, NUEVA), "ya no está en el grupo");
  await m.hacer(DEV2, "accesos", "entrar", [1n, await prueba(idDev2, 1n, DEV2)]);

  assert.equal(await rechazo(m.hacer(DEV, "reputacion", "entrar", [CONSTRUCTOR, idDev.commitment])), "NoCumpleLosRequisitos");
  await g.programar(DEV, PAGA);
  await m.hacer(DEV, "reputacion", "entrar", [CONSTRUCTOR, idDev.commitment]);
  await m.hacer(NUEVA, "accesos", "entrar", [1n, await prueba(idDev, 1n, NUEVA)]);
});

test("un servicio por segundo puede dar su rebaja solo a desarrolladores", async () => {
  await m.hacer(PUBLICA, "segundos", "publicar", [m.cuentas[7], "Servidor de pruebas", "", USD(10), 5000, CONSTRUCTOR]);
  assert.equal(await rechazo(m.hacer(PUBLICA, "segundos", "publicar", [m.cuentas[7], "X", "", USD(10), 0, 2])), "DatosInvalidos");
  const alcance = await m.leer<bigint>("segundos", "alcanceDeHoy", [1n]);
  await m.hacer(NUEVA, "segundos", "abrirConReputacion", [1n, USD(5), m.cuentas[7], await g.probar(CONSTRUCTOR, idDev2, alcance, NUEVA)]);
  assert.equal((await m.leer("segundos", "verSesion", [1n])).tarifaHora, USD(5));
});
