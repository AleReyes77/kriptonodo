import { StrictMode, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import "./estilo/base.css";
import "./nucleo/tema.ts";
import App from "./app/App.tsx";
import { Portada } from "./portada/Portada.tsx";

const leerRuta = () => (location.hash.startsWith("#/") ? location.hash.slice(1) : "");

function Raiz() {
  const [ruta, setRuta] = useState(leerRuta);
  useEffect(() => {
    const cambio = () => setRuta(leerRuta());
    addEventListener("hashchange", cambio);
    return () => removeEventListener("hashchange", cambio);
  }, []);

  /** Entre la portada y la consola, una página se convierte en la otra. */
  const pasar = useCallback((destino: string) => {
    const cambiar = () => {
      flushSync(() => setRuta(destino));
      location.hash = destino;
      scrollTo({ top: 0, behavior: "instant" });
    };
    if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return cambiar();
    document.startViewTransition(cambiar);
  }, []);

  return ruta.startsWith("/app") ? <App ruta={ruta.slice(4) || "/"} salir={() => pasar("")} /> : <Portada abrir={pasar} />;
}

createRoot(document.getElementById("raiz")!).render(
  <StrictMode>
    <Raiz />
  </StrictMode>,
);

// Modo sin conexión. La copia falsa de práctica no lo tiene.
if ("serviceWorker" in navigator && import.meta.env.PROD && document.documentElement.dataset.clon !== "si") {
  const habia = Boolean(navigator.serviceWorker.controller);
  void navigator.serviceWorker.register("./sw.js").catch(() => {});
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // Llegó una versión nueva: se cambia sola, menos cuando hay algo a medio firmar o una sesión corriendo.
    if (habia && !document.querySelector("dialog[open], .encurso")) location.reload();
  });
}
addEventListener("vite:preloadError", () => location.reload());
