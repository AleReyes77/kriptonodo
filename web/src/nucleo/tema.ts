import { almacen } from "./estado.ts";

type Tema = "oscuro" | "claro";
const guardado = localStorage.getItem("kriptonodo-tema");
export const tema = almacen({ es: (guardado === "claro" ? "claro" : "oscuro") as Tema });

function aplicar() {
  document.documentElement.dataset.tema = tema.ver().es;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", tema.ver().es === "claro" ? "#ffffff" : "#0a0a0b");
}
aplicar();

export function cambiarTema() {
  tema.poner({ es: tema.ver().es === "claro" ? "oscuro" : "claro" });
  localStorage.setItem("kriptonodo-tema", tema.ver().es);
  aplicar();
}
