// Arranca el sistema completo ya construido y lo usa como una persona, en un navegador de verdad.
// Uso: npm run build && npm run test:navegador
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import puppeteer, { type Browser, type Page } from "puppeteer-core";
import { LOTE } from "../../compartido/rpc.ts";

const PUERTO = 5710;
const SITIO = `http://localhost:${PUERTO}`;
const CLON = `http://localhost:${PUERTO + 1}`;
const NAVEGADORES = [
  process.env.NAVEGADOR,
  "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
];

const datos = mkdtempSync(join(tmpdir(), "kriptonodo-"));
let servidor: ChildProcess;
let navegador: Browser;

before(async () => {
  const ruta = NAVEGADORES.find((r) => r && existsSync(r));
  assert.ok(ruta, "No encontré Chrome ni Edge. Escribe su ruta en la variable NAVEGADOR");
  // Sin las variables de quien lo corre: la prueba siempre usa la red simulada.
  const limpio = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("KRIPTONODO_")));
  servidor = spawn(process.execPath, ["servidor/principal.ts"], {
    env: { ...limpio, KRIPTONODO_PUERTO: String(PUERTO), KRIPTONODO_DATOS: datos },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise<void>((listo, falla) => {
    const limite = setTimeout(() => falla(new Error("El servidor no arrancó en un minuto")), 60_000);
    servidor.stdout!.on("data", (t) => String(t).includes("está listo") && (clearTimeout(limite), listo()));
    servidor.on("exit", (c) => falla(new Error(`El servidor se cerró con código ${c}`)));
  });
  navegador = await puppeteer.launch({ executablePath: ruta, headless: true, args: ["--no-sandbox"] });
});

after(async () => {
  await navegador?.close();
  servidor?.removeAllListeners("exit");
  servidor?.kill();
  rmSync(datos, { recursive: true, force: true });
});

// ——— Ayudas ———

const enviar = (ruta: string, cuerpo: unknown) =>
  fetch(SITIO + ruta, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo) });

const texto = (p: Page, donde = "body") => p.$eval(donde, (e) => (e as HTMLElement).innerText);

async function esperar(p: Page, que: string, donde = "main", limite = 30_000) {
  await p
    .waitForFunction((t, d) => (document.querySelector(d) as HTMLElement | null)?.innerText.includes(t), { timeout: limite }, que, donde)
    .catch(async () => assert.fail(`No apareció «${que}». Pantalla:\n${await texto(p)}`));
}

async function pulsar(p: Page, nombre: string, donde = "body") {
  const boton = await p
    .waitForFunction(
      (t, d) =>
        [...document.querySelectorAll<HTMLButtonElement>(`${d} button, ${d} a`)].find(
          (x) => x.innerText.trim().startsWith(t) && !x.disabled && x.getClientRects().length > 0,
        ),
      { timeout: 15_000 },
      nombre,
      donde,
    )
    .catch(async () => assert.fail(`No está el botón «${nombre}». Pantalla:\n${await texto(p)}`));
  await (boton as unknown as { click(): Promise<void> }).click();
}

async function escribir(p: Page, etiqueta: string, valor: string) {
  const id = await p
    .waitForFunction(
      (e) => [...document.querySelectorAll<HTMLLabelElement>("main label")].find((x) => x.innerText.trim().startsWith(e))?.htmlFor,
      { timeout: 15_000 },
      etiqueta,
    )
    .then((h) => h.jsonValue());
  await p.locator(`#${escapar(id!)}`).fill(valor);
}
const escapar = (id: string) => id.replace(/[^\w-]/g, (c) => `\\${c}`);

const firmar = (p: Page) => pulsar(p, "", "dialog[open] .acciones");
const ir = (p: Page, ruta: string) => p.evaluate((r) => void (location.hash = `#/app${r}`), ruta);

async function persona(sitio = SITIO) {
  const p = await (await navegador.createBrowserContext()).newPage();
  await p.setViewport({ width: 1440, height: 900 });
  await p.goto(`${sitio}/#/app/sin-conexion`, { waitUntil: "load" });
  await pulsar(p, "Crear en este navegador");
  await esperar(p, "$1,000.00 disponible", "body");
  return p;
}

// ——— Servidor ———

test("no entrega archivos que no son del sitio", async () => {
  for (const ruta of ["/.env", "/package.json", "/data/", "/servidor/config.ts", "/%2e%2e/package.json", "/..%2f..%2fpackage.json"]) {
    const t = await (await fetch(SITIO + ruta)).text();
    assert.ok(t === "No" || t.startsWith("<!doctype html>") || t.startsWith("<!DOCTYPE html>"), `${ruta} respondió: ${t.slice(0, 80)}`);
  }
});

test("la cadena no acepta órdenes de administración por la web", async () => {
  for (const method of ["eth_sendTransaction", "eth_accounts", "evm_increaseTime", "hardhat_setBalance", "debug_traceTransaction"]) {
    const r = (await (await enviar("/rpc", { jsonrpc: "2.0", id: 1, method, params: [] })).json()) as { error?: { code: number } };
    assert.equal(r.error?.code, -32601, method);
  }
});

test("un grupo de lecturas demasiado grande se rechaza completo", async () => {
  const lote = (n: number) => enviar("/rpc", Array.from({ length: n }, (_, id) => ({ jsonrpc: "2.0", id, method: "eth_chainId", params: [] })));
  assert.equal(((await (await lote(LOTE)).json()) as unknown[]).length, LOTE);
  assert.equal((await lote(LOTE + 1)).status, 400);
});

test("el revisor de sitios no se deja mandar a direcciones internas", async () => {
  for (const url of ["http://169.254.169.254/latest", "https://127.0.0.1/", "https://192.168.1.1/", "https://[::1]/", "file:///etc/passwd"]) {
    assert.equal((await enviar("/api/sello/revisar", { url })).status, 400, url);
  }
});

// ——— Navegador ———

test("un escrow no paga con la API caída, y paga cuando responde", async () => {
  const p = await persona();
  await ir(p, "/escrow/nuevo");
  await escribir(p, "Qué trabajo es", "Tienda en línea");
  await escribir(p, "Quién lo hace", "Elías");
  await escribir(p, "Qué se entrega", "API en producción");
  await escribir(p, "Pago", "80");
  const cual = await p.waitForSelector("ol.tramos select");
  await cual!.select(await cual!.evaluate((s) => [...(s as HTMLSelectElement).options].find((o) => o.text.includes("API"))!.value));
  await pulsar(p, "Usar la de práctica");

  await enviar("/api/practica/api", { nombre: "salud", viva: false });
  await pulsar(p, "Depositar y crear");
  await firmar(p);
  await esperar(p, "$920.00 disponible", "body");
  await esperar(p, "En marcha");
  await pulsar(p, "Comprobar ahora");
  await esperar(p, "Respondió 503");
  assert.equal(await p.$("ol.tramos > li.pagado"), null);

  await enviar("/api/practica/api", { nombre: "salud", viva: true });
  await p.waitForSelector("ol.tramos > li.pagado", { timeout: 30_000 });
  await esperar(p, "Terminado");
});

test("cerrar la pestaña corta el pago por segundo", async () => {
  const cierres = async () => {
    const { sucesos } = (await (await fetch(`${SITIO}/api/actividad?modulo=segundos`)).json()) as { sucesos: { evento: string }[] };
    return sucesos.filter((s) => s.evento === "SesionCerrada").length;
  };
  const antes = await cierres();
  const p = await persona();
  const otra = await p.browserContext().newPage();
  await otra.goto(`${SITIO}/#/app/por-segundo`, { waitUntil: "load" });
  await otra.bringToFront();
  await pulsar(otra, "Abrir sesión");
  await firmar(otra);
  await esperar(otra, "Terminar", "body");
  await new Promise((r) => setTimeout(r, 3000));
  await otra.close({ runBeforeUnload: false });

  const limite = Date.now() + 15_000;
  while ((await cierres()) === antes) {
    assert.ok(Date.now() < limite, "La sesión siguió abierta después de cerrar la pestaña");
    await new Promise((r) => setTimeout(r, 400));
  }
});

test("la reputación ganada da crédito y abre contenido desde otra cuenta", { timeout: 120_000 }, async () => {
  const p = await persona();
  const deMas = (t: string) => esperar(p, `${t} disponible`, "body");
  const pagadas = async () => {
    const { sucesos } = (await (await fetch(`${SITIO}/api/actividad?modulo=recompensas`)).json()) as { sucesos: { evento: string }[] };
    return sucesos.filter((s) => s.evento === "RecompensaPagada").length;
  };
  /** Pulsa el botón de la tarjeta o fila que contiene ese texto. */
  const pulsarEn = async (que: string, t: string) => {
    const boton = await p
      .waitForFunction(
        (q, t) => [...document.querySelectorAll<HTMLElement>(`main ${q}`)].find((x) => x.innerText.includes(t))?.querySelector<HTMLButtonElement>("button.boton:not(:disabled)"),
        { timeout: 15_000 },
        que,
        t,
      )
      .catch(async () => assert.fail(`No hay botón en «${t}». Pantalla:\n${await texto(p)}`));
    await (boton as unknown as { click(): Promise<void> }).click();
  };

  // Sin historial no hay crédito.
  await ir(p, "/credito");
  await esperar(p, "Qué te falta");
  assert.doesNotMatch(await texto(p, "main"), /\nPedir\n/);

  for (let i = 0; i < 3; i++) {
    const antes = await pagadas();
    await ir(p, "/reputacion");
    await esperar(p, "Tu historial");
    await ir(p, "/recompensas");
    await pulsar(p, "Presentar solución", "main");
    await pulsar(p, "Hacer un Pull Request de práctica");
    await p.waitForFunction(() => [...document.querySelectorAll<HTMLInputElement>("main input")].some((x) => /^\d+$/.test(x.value)));
    await pulsar(p, "Comprobar y cobrar");
    const limite = Date.now() + 20_000;
    while ((await pagadas()) === antes) {
      assert.ok(Date.now() < limite, "La recompensa no se pagó");
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  await ir(p, "/reputacion");
  for (const dentro of [1, 2]) {
    await pulsar(p, "Entrar al grupo", "main");
    await firmar(p);
    await p.waitForFunction((n) => document.querySelector<HTMLElement>("main")!.innerText.split("Estás dentro").length > n, { timeout: 30_000 }, dentro);
  }

  // Desde aquí, una cuenta nueva que no tiene nada que ver con la del historial.
  await ir(p, "/cuenta");
  await pulsar(p, "Agregar otra cuenta");
  await pulsar(p, "Crear en este navegador");
  await deMas("$1,000.00");

  await ir(p, "/credito");
  await pulsarEn("tr", "Rosa");
  await firmar(p);
  await deMas("$1,090.00"); // Entran 120 y quedan 30 en garantía.
  await pulsar(p, "Pagar $124.00", "main");
  await firmar(p);
  await deMas("$996.00");
  await esperar(p, "Tus préstamos anteriores");

  await ir(p, "/accesos");
  await pulsarEn("article", "Cobrar sin que te queden debiendo");
  await firmar(p);
  await pulsar(p, "Firmar y abrir");
  await esperar(p, "Igual a la del contrato");

  // Con más acuerdos que los del inicio, el resumen sigue leyendo todo.
  await ir(p, "");
  await esperar(p, "Próximas fechas");
  await p
    .waitForFunction(() => !document.querySelector("main .cargando"), { timeout: 10_000 })
    .catch(async () => assert.fail(`El resumen no terminó de cargar. Pantalla:\n${await texto(p)}`));

  // La cuenta del historial ya no puede pedir: esa reputación quedó atada a la otra.
  await ir(p, "/cuenta");
  await pulsar(p, "Usar", "main ul.simple");
  await deMas("$1,093.00");
  await ir(p, "/credito");
  await pulsarEn("tr", "Rosa");
  await firmar(p);
  await esperar(p, "con otra cuenta tuya", ".avisos");
});

test("una copia del sitio se delata y no puede mover dinero", async () => {
  const p = await persona(CLON);
  await esperar(p, "Copia falsa", "body");
  await escribir(p, "Monto", "100");
  await pulsar(p, "Cargar");
  await firmar(p);
  await esperar(p, "El contrato rechazó la firma", ".avisos");
  assert.match(await texto(p), /\$1,000\.00 disponible/);
});

test("una orden no nace vencida aunque el reloj de la página venga atrasado", async () => {
  const p = await persona();
  await escribir(p, "Monto", "5");
  await enviar("/api/practica/tiempo", { segundos: 86_400 });
  await pulsar(p, "Cargar");
  await firmar(p);
  await esperar(p, "$995.00 disponible", "body");
});
