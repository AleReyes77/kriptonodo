import { serve } from "@hono/node-server";
import { existsSync, readFileSync } from "node:fs";
import { Hono } from "hono";
import { raizDe, type Manifiesto } from "../compartido/condiciones.ts";
import { Archivos } from "./archivos.ts";
import { config, local } from "./config.ts";
import { estaticos } from "./estaticos.ts";
import { Indice } from "./indice.ts";
import { Latidos } from "./latidos.ts";
import { limpiarGrupos } from "./grupos.ts";
import { conectar } from "./red.ts";
import { Recursos } from "./recursos.ts";
import { rutas } from "./rutas.ts";
import { Vecinos } from "./vecinos.ts";
import { Verificador } from "./verificar.ts";

const SITIO = "dist";
if (!existsSync(`${SITIO}/index.html`)) {
  console.error("Falta construir la web. Corre: npm run build");
  process.exit(1);
}

const origenes = [`http://localhost:${config.puerto}`, `http://127.0.0.1:${config.puerto}`];

console.log(local ? "Preparando la red simulada…" : `Conectando con la red ${config.cadena}…`);
const red = await conectar(() => {});

const archivos = new Archivos(config.datos);
const verificador = new Verificador(red, archivos);
const recursos = new Recursos(red, config.datos);
let vecinos: Vecinos | undefined;
if (local) {
  const manifiesto = JSON.parse(readFileSync(`${SITIO}/manifiesto.json`, "utf8")) as Manifiesto;
  await red.enviar("sello", "registrar", ["KriptoNodo", await raizDe(manifiesto), "", origenes]);
  vecinos = new Vecinos(red);
  await vecinos.sembrar(verificador, recursos);
  vecinos.empezar();
}

const latidos = new Latidos(red);
const indice = new Indice(red);
indice.empezar(local ? 1500 : 6000);

let repasando = false;
setInterval(async () => {
  if (repasando) return;
  repasando = true;
  await verificador.repasar().catch(() => {});
  repasando = false;
}, local ? 5_000 : 60_000).unref();

// Quien rompió una promesa o dejó de programar sale de su grupo, para que las pruebas digan la verdad.
let limpiando = false;
setInterval(async () => {
  if (limpiando) return;
  limpiando = true;
  await limpiarGrupos(red, indice).catch(() => {});
  limpiando = false;
}, local ? 4_000 : 600_000).unref();

const app = new Hono();
app.route("/", rutas({ red, verificador, archivos, latidos, indice, recursos, vecinos }));
app.get("*", estaticos(SITIO));

serve({ fetch: app.fetch, port: config.puerto, hostname: config.anfitrion }, () => {
  console.log(`\nKriptoNodo está listo en http://localhost:${config.puerto}\n`);
  if (local) {
    console.log("Red simulada: dinero de mentira, y cada arranque empieza de cero.");
    console.log(`Copia falsa para probar el sello: puerto ${config.puerto + 1}`);
  }
}).on("error", (e: NodeJS.ErrnoException) => {
  console.error(e.code === "EADDRINUSE" ? `El puerto ${config.puerto} ya está ocupado: ¿KriptoNodo ya está abierto?` : e.message);
  process.exit(1);
});

// Una copia del sitio en otra dirección, con el guardia de la página arrancado, como haría un estafador.
if (local) {
  const clon = new Hono();
  clon.route("/", rutas({ red, verificador, archivos, latidos, indice, recursos, vecinos }));
  clon.get("*", estaticos(SITIO, (ruta, datos) =>
    ruta === "index.html"
      ? Buffer.from(datos.toString("utf8").replace("<html ", '<html data-clon="si" '))
      : datos,
  ));
  serve({ fetch: clon.fetch, port: config.puerto + 1, hostname: config.anfitrion }).on("error", () => {
    console.error(`El puerto ${config.puerto + 1} está ocupado: la copia falsa no estará disponible.`);
  });
}
