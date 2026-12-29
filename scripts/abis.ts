// Convierte lo que compila Hardhat en un archivo que entienden el servidor y la web.
import { readFileSync, writeFileSync } from "node:fs";

const contratos: Record<string, string> = {
  dolar: "DolarDePrueba.sol/DolarDePrueba",
  sello: "SelloDeSitios.sol/SelloDeSitios",
  cuenta: "CuentaKriptoNodo.sol/CuentaKriptoNodo",
  fabrica: "CuentaKriptoNodo.sol/FabricaDeCuentas",
  verificadores: "Verificadores.sol/Verificadores",
  reputacion: "Reputacion.sol/Reputacion",
  tratos: "Tratos.sol/Tratos",
  vales: "ValesSinSenal.sol/ValesSinSenal",
  segundos: "PagoPorSegundo.sol/PagoPorSegundo",
  recompensas: "Recompensas.sol/Recompensas",
  tandas: "Tandas.sol/Tandas",
  credito: "Credito.sol/Credito",
  accesos: "Accesos.sol/Accesos",
};

type Entrada = { type: string; name?: string; internalType?: string };

export function generarAbis() {
  const abis: Record<string, Entrada[]> = {};
  const errores = new Map<string, Entrada>();
  for (const [nombre, ruta] of Object.entries(contratos)) {
    const { abi } = JSON.parse(readFileSync(`artefactos/contratos/${ruta}.json`, "utf8")) as { abi: Entrada[] };
    abis[nombre] = abi;
    for (const e of abi) if (e.type === "error") errores.set(JSON.stringify(e), e);
  }
  const { abi: ajeno } = JSON.parse(
    readFileSync("artefactos/@semaphore-protocol/contracts/Semaphore.sol/Semaphore.json", "utf8"),
  ) as { abi: Entrada[] };
  for (const e of ajeno) if (e.type === "error") errores.set(JSON.stringify(e), e);
  abis.errores = [...errores.values()];
  const sinRuido = JSON.stringify(abis, (k, v) => (k === "internalType" ? undefined : v));
  const texto = `// Generado por scripts/abis.ts a partir de los contratos. No se edita a mano.\nexport const abis = ${sinRuido} as const;\n`;
  writeFileSync("compartido/abis.ts", texto);
}

if (import.meta.main) generarAbis();
