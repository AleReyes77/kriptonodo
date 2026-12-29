// Construye todo: contratos (solo si cambiaron), web, huella del sitio y modo sin conexión.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { build } from "vite";
import { textoManifiesto, type Manifiesto } from "../compartido/condiciones.ts";
import { generarAbis } from "./abis.ts";
import { traerCircuito } from "./circuito.ts";

const huella = (datos: string | Buffer) => createHash("sha256").update(datos).digest("hex");

function* archivos(carpeta: string): Generator<string> {
  for (const n of readdirSync(carpeta).sort()) {
    const ruta = join(carpeta, n);
    if (statSync(ruta).isDirectory()) yield* archivos(ruta);
    else yield ruta;
  }
}

const fuentes = huella([...archivos("contratos"), "hardhat.config.ts"].map((f) => readFileSync(f, "utf8")).join("\0"));
const marca = "artefactos/.huella";
if (!existsSync(marca) || readFileSync(marca, "utf8") !== fuentes) {
  console.log("Compilando contratos…");
  execFileSync(process.execPath, ["node_modules/hardhat/dist/src/cli.js", "build", "--quiet"], { stdio: "inherit" });
  mkdirSync("artefactos", { recursive: true });
  writeFileSync(marca, fuentes);
}
generarAbis();
await traerCircuito();

console.log("Construyendo la web…");
await build({ logLevel: "warn" });

const m: Manifiesto = {};
for (const f of archivos("dist")) m[relative("dist", f).replaceAll("\\", "/")] = huella(readFileSync(f));
const raiz = huella(textoManifiesto(m));
writeFileSync("dist/manifiesto.json", JSON.stringify(m, null, 1));

// El circuito pesa casi 5 MB y solo lo usa quien demuestra reputación: se guarda cuando se pide.
const deEntrada = Object.fromEntries(Object.entries(m).filter(([k]) => !k.startsWith("circuito/")));
const sw = readFileSync("scripts/sw.js", "utf8")
  .replace("__RAIZ__", raiz)
  .replace("__ARCHIVOS__", JSON.stringify(deEntrada));
writeFileSync("dist/sw.js", sw);
console.log(`Huella del sitio: 0x${raiz}`);
