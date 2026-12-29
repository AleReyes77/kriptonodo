import { defineConfig } from "hardhat/config";

export default defineConfig({
  paths: { sources: "./contratos", tests: "./pruebas", cache: "./cache", artifacts: "./artefactos" },
  solidity: {
    version: "0.8.30",
    settings: { optimizer: { enabled: true, runs: 400 }, evmVersion: "cancun", viaIR: true },
    // Las piezas auditadas de Semaphore (MIT) que se publican junto a KriptoNodo.
    npmFilesToBuild: [
      "@semaphore-protocol/contracts/Semaphore.sol",
      "@semaphore-protocol/contracts/base/SemaphoreVerifier.sol",
    ],
  },
  networks: {
    local: { type: "edr-simulated", chainType: "op", chainId: 31337, allowBlocksWithSameTimestamp: true },
  },
});
