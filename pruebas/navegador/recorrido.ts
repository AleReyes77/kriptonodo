// Arranca el sistema completo ya construido y lo usa como una persona, en un navegador de verdad.
// Uso: npm run build && npm run test:navegador
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import puppeteer, { type Browser, type Page } from "puppeteer-core";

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

test("una copia del sitio se delata y no puede mover dinero", async () => {
  const p = await persona(CLON);
  await esperar(p, "Copia falsa", "body");
  await escribir(p, "Monto", "100");
  await pulsar(p, "Cargar");
  await firmar(p);
  await esperar(p, "El contrato rechazó la firma", ".avisos");
  assert.match(await texto(p), /\$1,000\.00 disponible/);
});
