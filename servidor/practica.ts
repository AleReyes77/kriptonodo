// Solo existe en la red simulada: un repositorio y una API de mentira para recorrer todo sin salir de casa.
import type { Address } from "viem";

export type PullRequest = {
  numero: number;
  autor: string;
  titulo: string;
  cuerpo: string;
  aprobado: boolean;
  fusionado: boolean;
  sha: string;
};

const sha = () => Buffer.from(crypto.getRandomValues(new Uint8Array(20))).toString("hex");

const repos = new Map<string, { errores: { numero: number; titulo: string }[]; prs: PullRequest[] }>([
  [
    "practica/tienda-del-mercado",
    {
      errores: [
        { numero: 4, titulo: "El total no suma el envío" },
        { numero: 7, titulo: "La foto se ve girada en teléfonos" },
        { numero: 9, titulo: "El botón de pagar no se alcanza con el teclado" },
      ],
      prs: [
        {
          numero: 12,
          autor: "elias",
          titulo: "Página de catálogo con filtros",
          cuerpo: "Primera entrega.",
          aprobado: false,
          fusionado: false,
          sha: sha(),
        },
      ],
    },
  ],
]);

const apis = new Map([["salud", false]]);

export const practica = {
  repos: () => [...repos].map(([nombre, r]) => ({ nombre, ...r })),
  apis: () => [...apis].map(([nombre, viva]) => ({ nombre, viva })),
  verPR: (repo: string, numero: number) => repos.get(repo)?.prs.find((p) => p.numero === numero),
  prs: (repo: string) => repos.get(repo)?.prs ?? [],
  viva: (nombre: string) => apis.get(nombre) === true,

  cambiarApi(nombre: string, viva: boolean) {
    if (apis.has(nombre)) apis.set(nombre, viva);
  },

  abrirPR(repo: string, error: number | undefined, direccion: Address | undefined, titulo?: string) {
    const r = repos.get(repo);
    if (!r) throw new Error("Ese repositorio de práctica no existe");
    const numero = Math.max(12, ...r.prs.map((p) => p.numero)) + 1;
    const cuerpo = [error && `Fixes #${error}`, direccion && `kriptonodo:${direccion}`].filter(Boolean).join("\n");
    const pr: PullRequest = {
      numero,
      autor: "tu-usuario",
      titulo: titulo?.slice(0, 100) || (error ? `Arregla el error ${error}` : "Entrega nueva"),
      cuerpo,
      aprobado: false,
      fusionado: false,
      sha: sha(),
    };
    r.prs.push(pr);
    return pr;
  },

  mover(repo: string, numero: number, que: "aprobar" | "fusionar") {
    const pr = practica.verPR(repo, numero);
    if (!pr) throw new Error("Ese Pull Request no existe");
    pr.aprobado = true;
    if (que === "fusionar") pr.fusionado = true;
    return pr;
  },
};
