// Lo que guarda el servidor solo sale con un pase vigente del contrato. Aquí se intenta sacarlo sin tenerlo.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { sha256, toBytes, type Address, type Hex } from "viem";
import { dominioPase, FICHA_DEL_LECTOR, LECTOR, TIPO_PASE } from "../compartido/accesos.ts";
import { demostrar, Identity } from "../compartido/reputacion.ts";
import { traerCircuito } from "../scripts/circuito.ts";

const datos = mkdtempSync(join(tmpdir(), "kriptonodo-"));
process.env.KRIPTONODO_DATOS = datos;
delete process.env.KRIPTONODO_RPC;

const { conectar } = await import("../servidor/red.ts");
const { Archivos } = await import("../servidor/archivos.ts");
const { Verificador } = await import("../servidor/verificar.ts");
const { Latidos } = await import("../servidor/latidos.ts");
const { Indice } = await import("../servidor/indice.ts");
const { Recursos } = await import("../servidor/recursos.ts");
const { limpiarGrupos } = await import("../servidor/grupos.ts");
const { rutas } = await import("../servidor/rutas.ts");

const red = await conectar(() => {});
const archivos = new Archivos(datos);
const indice = new Indice(red);
const app = rutas({ red, archivos, indice, verificador: new Verificador(red, archivos), latidos: new Latidos(red), recursos: new Recursos(red, datos) });
const [AUTOR, CUMPLE, EXTRANO, CUENTA_NUEVA, OTRO, OTRA_MAS] = red.cuentas.slice(1);
const SECRETO = "Lo que solo ve quien cumple";
const identidad = new Identity("cumple");
let circuito: { wasm: string; zkey: string };

after(() => {
  rmSync(datos, { recursive: true, force: true });
  setTimeout(() => process.exit(), 200).unref();
});

async function pase(recurso: bigint, cuenta: Address, firma?: { como?: Address; vence?: bigint }): Promise<Record<string, string>> {
  const vence = firma?.vence ?? (await red.ahora()) + 600n;
  const f = (await red.pedir({
    method: "eth_signTypedData_v4",
    params: [
      firma?.como ?? cuenta,
      {
        domain: { ...dominioPase(red.cadena.id, red.dir.accesos) },
        types: {
          EIP712Domain: [
            { name: "name", type: "string" },
            { name: "version", type: "string" },
            { name: "chainId", type: "uint256" },
            { name: "verifyingContract", type: "address" },
          ],
          ...TIPO_PASE,
        },
        primaryType: "Pase",
        message: { recurso: String(recurso), cuenta, vence: String(vence) },
      },
    ],
  })) as Hex;
  return { "x-cuenta": cuenta, "x-vence": String(vence), "x-firma": f };
}
const pedir = async (ruta: string, headers: Record<string, string> = {}, mas: RequestInit = {}) => {
  const r = await app.request(`/api${ruta}`, { headers, ...mas });
  return r.headers.get("content-type")?.includes("json") ? ((await r.json()) as Record<string, any>) : { texto: await r.text(), nombre: r.headers.get("x-nombre") };
};
const subir = async (id: bigint, quien: Address, texto: string) =>
  pedir(`/accesos/${id}/contenido`, { ...(await pase(id, quien)), "x-nombre": "guia.md" }, { method: "PUT", body: texto });

before(async () => {
  circuito = await traerCircuito();
  await red.enviar("dolar", "pedir", [CUMPLE], CUMPLE);
  await red.enviar("dolar", "approve", [red.dir.tratos, 2n ** 255n], CUMPLE);
  for (const otro of [OTRO, OTRA_MAS, OTRO]) {
    await red.enviar("tratos", "proponer", [otro, "Encargo", (await red.ahora()) + 5000n, [{ monto: 1n, condicion: 0, detalle: "{}" }]], CUMPLE);
    const id = await red.leer<bigint>("tratos", "total");
    await red.enviar("tratos", "aceptar", [id], otro);
    await red.enviar("tratos", "aprobar", [id, 0n], CUMPLE);
  }
  await red.enviar("reputacion", "entrar", [0, identidad.commitment], CUMPLE);
  await red.enviar("accesos", "publicar", [0, 86_400, sha256(toBytes(SECRETO)), "Guía", ""], AUTOR);
});

test("el contenido lo sube su autor, y tiene que ser el que registró en el contrato", async () => {
  assert.match((await subir(1n, EXTRANO, SECRETO)).error, /Solo quien lo publicó/);
  assert.match((await subir(1n, AUTOR, "otra cosa")).error, /no es el que se registró/);
  assert.equal((await pedir("/accesos")).lista[0].listo, false);
  assert.equal((await subir(1n, AUTOR, SECRETO)).listo, true);
  assert.equal((await pedir("/accesos")).lista[0].listo, true);
});

test("sin pase no sale, y con pase sale desde una cuenta que nadie relaciona", async () => {
  assert.match((await pedir("/accesos/1/contenido")).error, /./);
  assert.match((await pedir("/accesos/1/contenido", await pase(1n, CUENTA_NUEVA))).error, /no tiene un pase vigente/);
  assert.match((await pedir("/accesos/1/contenido", await pase(1n, AUTOR, { como: EXTRANO }))).error, /firma no corresponde/);
  const t = await red.ahora();
  assert.match((await pedir("/accesos/1/contenido", await pase(1n, AUTOR, { vence: t - 10n }))).error, /firma no corresponde/);
  assert.match((await pedir("/accesos/1/contenido", await pase(1n, AUTOR, { vence: t + 5000n }))).error, /firma no corresponde/);

  const { miembros } = await pedir("/reputacion/miembros/0");
  const alcance = await red.leer<bigint>("accesos", "alcanceDe", [1n]);
  const prueba = await demostrar(identidad, miembros.map(BigInt), alcance, CUENTA_NUEVA, circuito);
  await red.enviar("accesos", "entrar", [1n, prueba], CUENTA_NUEVA);
  const r = await pedir("/accesos/1/contenido", await pase(1n, CUENTA_NUEVA));
  assert.deepEqual([r.texto, r.nombre], [SECRETO, "guia.md"]);

  await red.avanzar(86_401);
  assert.match((await pedir("/accesos/1/contenido", await pase(1n, CUENTA_NUEVA))).error, /no tiene un pase vigente/);
});

test("conocer la huella, que es pública, no alcanza para sacar el contenido", async () => {
  // Publicar otro recurso con la misma huella deja a su autor sin nada que bajar.
  await red.enviar("accesos", "publicar", [0, 86_400, sha256(toBytes(SECRETO)), "Copia", ""], EXTRANO);
  assert.match((await pedir("/accesos/2/contenido", await pase(2n, EXTRANO))).error, /todavía no subió/);
  // Tampoco sirve la puerta de los archivos de un trato, donde basta con ser parte del trato.
  await assert.rejects(archivos.leer(sha256(toBytes(SECRETO))));
});

test("la herramienta solo se abre en el recurso que publicó el servidor", async () => {
  await red.enviar("accesos", "publicar", [0, 86_400, LECTOR, "Lector gratis", ""], EXTRANO);
  const cuerpo = { method: "POST", body: JSON.stringify({ dato: `0x${"00".repeat(32)}` }) };
  assert.match((await pedir("/accesos/3/lector", await pase(3n, EXTRANO), cuerpo)).error, /no es el del lector/);

  await red.enviar("accesos", "publicar", [...FICHA_DEL_LECTOR]);
  const relevo = red.relevo.account.address;
  assert.match((await pedir("/accesos/4/lector", await pase(4n, EXTRANO), cuerpo)).error, /no tiene un pase vigente/);
  assert.match((await pedir("/accesos/4/lector", await pase(4n, relevo), cuerpo)).error, /no está en esta red/);

  const hash = await red.enviar("dolar", "approve", [red.dir.tandas, 7n], CUMPLE);
  const r = await pedir("/accesos/4/lector", await pase(4n, relevo), { method: "POST", body: JSON.stringify({ dato: hash }) });
  assert.deepEqual([r.clase, r.bien, r.llamada.contrato, r.llamada.funcion], ["operacion", true, "dolar", "approve"]);
  assert.deepEqual(r.llamada.datos.map((d: any) => d.valor.toLowerCase()), [red.dir.tandas.toLowerCase(), "7"]);
  assert.equal(r.eventos[0].evento, "Approval");
});

test("el servidor saca del grupo a quien rompe una promesa, y sus pruebas dejan de salir", async () => {
  await red.enviar("dolar", "pedir", [OTRO], OTRO);
  await red.enviar("dolar", "approve", [red.dir.tratos, 2n ** 255n], OTRO);
  await red.enviar("tratos", "proponer", [CUMPLE, "No llega", (await red.ahora()) + 60n, [{ monto: 1n, condicion: 0, detalle: "{}" }]], OTRO);
  const id = await red.leer<bigint>("tratos", "total");
  await red.enviar("tratos", "aceptar", [id], CUMPLE);
  await red.avanzar(4000);
  await limpiarGrupos(red, indice);
  assert.equal((await pedir("/reputacion/miembros/0")).miembros[0], String(identidad.commitment), "mientras cumple, se queda");
  await red.enviar("tratos", "recuperar", [id], OTRO);
  await limpiarGrupos(red, indice);
  assert.deepEqual((await pedir("/reputacion/miembros/0")).miembros, ["0"]);
  const { promesas } = await pedir(`/reputacion/promesas/${CUMPLE}`);
  assert.deepEqual(promesas.map((p: any) => p.cumplida), [false, true, true, true]);
});
