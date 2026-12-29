import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { decodeErrorResult, BaseError, isAddress, isHex, type Address, type Hex } from "viem";
import { abis } from "../compartido/abis.ts";
import { raizDe, sha256Hex, type Manifiesto } from "../compartido/condiciones.ts";
import { LIMITE_RECURSO } from "../compartido/accesos.ts";
import { LOTE } from "../compartido/rpc.ts";
import { accesoValido, LIMITE_ARCHIVO, type Archivos } from "./archivos.ts";
import { config, local } from "./config.ts";
import { CURSO } from "./curso.ts";
import type { Indice } from "./indice.ts";
import type { Latidos } from "./latidos.ts";
import { Lector } from "./lector.ts";
import { practica } from "./practica.ts";
import type { Red } from "./red.ts";
import type { Recurso, Recursos } from "./recursos.ts";
import { traer } from "./salida.ts";
import type { Vecinos } from "./vecinos.ts";
import type { Tramo, Trato, Verificador } from "./verificar.ts";

type Piezas = { red: Red; verificador: Verificador; archivos: Archivos; latidos: Latidos; indice: Indice; recursos: Recursos; vecinos?: Vecinos };

const METODOS = new Set([
  "eth_blockNumber", "eth_call", "eth_chainId", "eth_estimateGas", "eth_feeHistory", "eth_gasPrice",
  "eth_getBalance", "eth_getBlockByHash", "eth_getBlockByNumber", "eth_getCode", "eth_getLogs",
  "eth_getTransactionByHash", "eth_getTransactionCount", "eth_getTransactionReceipt",
  "eth_maxPriorityFeePerGas", "eth_sendRawTransaction", "net_version", "web3_clientVersion",
]);

class Aviso extends Error {}

/** Convierte números grandes en texto, porque JSON no los conoce. */
const json = (c: Context, datos: unknown, codigo: 200 | 400 | 403 | 404 | 429 | 500 | 502 = 200) =>
  c.body(JSON.stringify(datos, (_, v) => (typeof v === "bigint" ? v.toString() : v)), codigo, {
    "content-type": "application/json; charset=utf-8",
  });

export function errorDeContrato(e: unknown): { nombre: string; datos: string[] } | undefined {
  if (!(e instanceof BaseError)) return;
  let salida: { nombre: string; datos: string[] } | undefined;
  e.walk((x) => {
    const o = x as { raw?: unknown; data?: unknown };
    const d = [o.raw, o.data, (o.data as { data?: unknown } | undefined)?.data].find(
      (v): v is Hex => typeof v === "string" && isHex(v) && v.length >= 10,
    );
    if (!d) return false;
    try {
      const r = decodeErrorResult({ abi: abis.errores, data: d });
      salida = { nombre: r.errorName, datos: (r.args ?? []).map(String) };
    } catch {
      // error de un contrato que no conocemos
    }
    return false;
  });
  return salida;
}

const entero = (v: unknown): bigint => {
  if ((typeof v !== "string" && typeof v !== "number") || !/^\d{1,78}$/.test(String(v))) throw new Aviso("Falta un número");
  return BigInt(v);
};
const direccion = (v: unknown): Address => {
  if (typeof v !== "string" || !isAddress(v, { strict: false })) throw new Aviso("Esa dirección no es válida");
  return v;
};
const hex = (v: unknown, bytes?: number): Hex => {
  if (typeof v !== "string" || !isHex(v) || (bytes && v.length !== 2 + bytes * 2)) throw new Aviso("Dato inválido");
  return v;
};
const cuerpo = async (c: Context) => {
  const o = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!o || typeof o !== "object") throw new Aviso("No se entendió el pedido");
  return o;
};

/** Cubeta por visitante: `tope` pedidos y se rellena en un minuto. */
function freno(tope: number) {
  const cubetas = new Map<string, { quedan: number; desde: number }>();
  setInterval(() => {
    for (const [k, v] of cubetas) if (Date.now() - v.desde > 60_000) cubetas.delete(k);
  }, 60_000).unref();
  return async (c: Context, sigue: () => Promise<void>) => {
    const conexion = (c.env as { incoming?: { socket?: { remoteAddress?: string } } })?.incoming?.socket?.remoteAddress;
    const quien = (config.proxy && c.req.header("x-forwarded-for")?.split(",").at(-1)?.trim()) || conexion || "?";
    const ahora = Date.now();
    let v = cubetas.get(quien);
    if (!v || ahora - v.desde > 60_000) cubetas.set(quien, (v = { quedan: tope, desde: ahora }));
    if (v.quedan-- <= 0) return json(c, { error: "Demasiados pedidos seguidos. Espera un minuto." }, 429);
    await sigue();
  };
}

export function rutas({ red, verificador, archivos, latidos, indice, recursos, vecinos }: Piezas): Hono {
  const app = new Hono();
  const lector = new Lector(red);
  const { dir } = red;

  app.onError((e, c) => {
    const contrato = errorDeContrato(e);
    if (contrato) return json(c, { error: "El contrato rechazó la operación", contrato }, 400);
    if (e instanceof Aviso) return json(c, { error: e.message }, 400);
    // Los errores comunes del servidor ya vienen escritos para la gente; los de viem, no.
    const texto = e instanceof BaseError ? "La red no aceptó la operación" : e.message;
    return json(c, { error: texto }, 400);
  });

  // El mismo sitio servido desde otra parte, como IPFS: solo entran los orígenes que se escribieron en la configuración.
  app.use("/api/*", async (c, sigue) => {
    const origen = c.req.header("origin");
    const propio = origen !== undefined && config.origenes.includes(origen);
    if (propio) {
      c.header("access-control-allow-origin", origen);
      c.header("vary", "origin");
    }
    if (c.req.method === "OPTIONS") {
      if (propio) {
        c.header("access-control-allow-headers", "content-type, x-latido, x-vence, x-firma, x-cuenta, x-nombre");
        c.header("access-control-expose-headers", "x-nombre");
        c.header("access-control-allow-methods", "GET, POST, PUT");
      }
      return c.body(null, 204);
    }
    await sigue();
  });

  app.use("/api/*", bodyLimit({ maxSize: LIMITE_ARCHIVO + 1024, onError: (c) => json(c, { error: "Pesa demasiado" }, 400) }));

  // ——— Red ———

  app.get("/api/red", (c) =>
    json(c, {
      local,
      grifo: red.grifo,
      cadena: { id: red.cadena.id, nombre: red.cadena.name },
      explorador: red.cadena.blockExplorers?.default.url,
      direcciones: dir,
      desdeBloque: red.desdeBloque,
      genesis: red.genesis,
      desfase: red.desfase,
      sitio: config.sitio,
      relevo: red.relevo.account.address,
      testigos: red.testigos.length,
      personas: vecinos?.personas ?? [],
      clon: local ? config.puerto + 1 : undefined,
    }),
  );

  const unRpc = async (p: { id?: unknown; method?: unknown; params?: unknown }) => {
    const base = { jsonrpc: "2.0", id: p.id ?? null };
    if (typeof p.method !== "string" || !METODOS.has(p.method)) {
      return { ...base, error: { code: -32601, message: "Método no disponible" } };
    }
    try {
      return { ...base, result: await red.pedir({ method: p.method, params: (p.params as unknown[]) ?? [] }) };
    } catch (e) {
      const x = e as { code?: number; message: string; data?: unknown };
      return { ...base, error: { code: typeof x.code === "number" ? x.code : -32000, message: x.message, data: x.data } };
    }
  };

  app.options("/rpc", (c) =>
    c.body(null, 204, {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "content-type",
      "access-control-allow-methods": "POST",
    }),
  );
  app.post("/rpc", bodyLimit({ maxSize: 512 * 1024 }), freno(local ? 6000 : 900), async (c) => {
    const p = await c.req.json().catch(() => null);
    c.header("access-control-allow-origin", "*");
    if (Array.isArray(p)) {
      // Se rechaza completo: si se recortara, quien pregunta esperaría respuestas que nunca llegan.
      if (p.length > LOTE) return json(c, { error: `Máximo ${LOTE} lecturas por petición` }, 400);
      return json(c, await Promise.all(p.map(unRpc)));
    }
    if (!p || typeof p !== "object") return json(c, { error: "No se entendió el pedido" }, 400);
    return json(c, await unRpc(p));
  });

  /** Lo que ha pasado en los contratos, con su operación en la red para comprobarlo aparte. */
  app.get("/api/actividad", freno(240), async (c) => {
    const { quien, modulo, id } = c.req.query();
    await indice.repasar();
    return json(c, indice.ver({ quien: quien ? direccion(quien) : undefined, modulo, id, limite: 300 }));
  });

  // ——— Cuentas ———

  app.post("/api/cuenta", freno(20), async (c) => {
    const b = await cuerpo(c);
    const [qx, qy] = [hex(b.qx, 32), hex(b.qy, 32)];
    const cuenta = await red.leer<Address>("fabrica", "direccion", [qx, qy, config.sitio]);
    if (!(await red.publico.getCode({ address: cuenta }))) await red.enviar("fabrica", "crear", [qx, qy, config.sitio]);
    return json(c, { cuenta });
  });

  /** El relevo paga la red, pero solo por operaciones de KriptoNodo. No puede cambiar lo que se firmó. */
  app.post("/api/relevo", freno(60), async (c) => {
    const b = await cuerpo(c);
    const cuenta = direccion(b.cuenta);
    if (!Array.isArray(b.llamadas) || b.llamadas.length === 0 || b.llamadas.length > 12) throw new Aviso("Orden vacía");
    const llamadas = b.llamadas.map((x: Record<string, unknown>) => ({
      destino: direccion(x.destino),
      valor: entero(x.valor),
      datos: hex(x.datos),
    }));
    const propias = new Set([...Object.values(dir), cuenta].map((d) => d.toLowerCase()));
    for (const l of llamadas) {
      if (!propias.has(l.destino.toLowerCase()) || l.valor !== 0n) throw new Aviso("El relevo solo paga operaciones de KriptoNodo");
    }
    const [qx, qy, sitio] = await red.publico.readContract({ address: cuenta, abi: abis.cuenta, functionName: "original" });
    const esperada = await red.leer<Address>("fabrica", "direccion", [qx, qy, sitio]);
    if (esperada.toLowerCase() !== cuenta.toLowerCase()) throw new Aviso("Esa cuenta no salió de la fábrica de KriptoNodo");
    const hash = await red.enviarA({ address: cuenta, abi: abis.cuenta as never }, "ejecutar", [
      llamadas,
      entero(b.plazo),
      hex(b.firma),
    ]);
    return json(c, { hash });
  });

  app.post("/api/grifo", freno(10), async (c) => {
    if (!red.grifo) throw new Aviso("En esta red la moneda no se reparte aquí: pídela a su emisor");
    const quien = direccion((await cuerpo(c)).quien);
    await red.enviar("dolar", "pedir", [quien]);
    // Las billeteras de afuera pagan su propia red: en la simulada también se les da para eso.
    if (local && !(await red.publico.getCode({ address: quien }))) {
      const hash = await red.relevo.sendTransaction({ to: quien, value: 10n ** 18n });
      await red.publico.waitForTransactionReceipt({ hash });
    }
    return json(c, { listo: true });
  });

  /** Cualquiera de los dos lados de un vale puede mandarlo a cobrar; la red la paga el relevo. */
  app.post("/api/vales/cobrar", freno(40), async (c) => {
    const b = await cuerpo(c);
    const v = b.vale as Record<string, unknown>;
    const vale = {
      de: direccion(v?.de),
      para: direccion(v?.para),
      monto: entero(v?.monto),
      numero: entero(v?.numero),
      emitido: entero(v?.emitido),
      vence: entero(v?.vence),
      nota: String(v?.nota ?? ""),
    };
    return json(c, { hash: await red.enviar("vales", "cobrar", [vale, hex(b.firma)]) });
  });

  // ——— Verificación ———

  app.post("/api/verificar/trato", freno(30), async (c) => {
    const b = await cuerpo(c);
    return json(c, await verificador.soltar(entero(b.id), Number(entero(b.tramo))));
  });

  app.post("/api/verificar/recompensa", freno(30), async (c) => {
    const b = await cuerpo(c);
    return json(c, await verificador.pagarRecompensa(entero(b.id), Number(entero(b.pr))));
  });

  /** Otro servidor pide una segunda opinión: este mira por su cuenta y firma solo si ve lo mismo. */
  app.post("/api/testigo", freno(60), async (c) => {
    const b = await cuerpo(c);
    const vence = entero(b.vence);
    if (vence > (await red.ahora()) + 1800n) throw new Aviso("Pide una constancia demasiado larga");
    const id = entero(b.id);
    const v =
      b.clase === "recompensa"
        ? await verificador.recompensa(id, Number(entero(b.pr)))
        : await verificador.trato(id, Number(entero(b.tramo)));
    if (!v.cumplida) throw new Aviso(v.motivo);
    if (v.evidencia !== b.evidencia) throw new Aviso("Este servidor vio otra cosa");
    return json(c, { firmas: await verificador.firmar(v, vence) });
  });

  // ——— Archivos cifrados ———

  const acceso = async (c: Context, accion: "subir" | "bajar", quienes: (t: Trato) => Address[]) => {
    const [id, tramo] = [entero(c.req.param("id")), entero(c.req.param("tramo"))];
    const [t, tramos] = await red.leer<[Trato, Tramo[]]>("tratos", "ver", [id]);
    const p = tramos[Number(tramo)];
    if (!p || p.condicion !== 3) throw new Aviso("Ese tramo no lleva archivo");
    const firma = hex(c.req.header("x-firma"));
    const datos = { accion, trato: id, tramo, vence: entero(c.req.header("x-vence")) };
    for (const quien of quienes(t)) if (await accesoValido(red, quien, datos, firma)) return p;
    throw new Aviso("Tu cuenta no tiene permiso sobre este archivo");
  };

  app.put("/api/archivos/:id/:tramo", freno(20), async (c) => {
    const p = await acceso(c, "subir", (t) => [t.trabajador]);
    if (p.estado !== 0) throw new Aviso("Ese tramo ya se resolvió");
    const datos = Buffer.from(await c.req.arrayBuffer());
    if (datos.length === 0) throw new Aviso("El archivo llegó vacío");
    return json(c, { archivo: await archivos.guardar(datos), bytes: datos.length });
  });

  app.get("/api/archivos/:id/:tramo", freno(60), async (c) => {
    const p = await acceso(c, "bajar", (t) => [t.cliente, t.trabajador]);
    if (BigInt(p.archivo) === 0n) throw new Aviso("Todavía no hay archivo");
    const datos = await archivos.leer(p.archivo).catch(() => null);
    if (!datos) throw new Aviso("El archivo ya no está en este servidor");
    return c.body(new Uint8Array(datos), 200, { "content-type": "application/octet-stream" });
  });

  /** Constancia de que el archivo cifrado está disponible. Con ella el trabajador canjea la llave. */
  app.post("/api/verificar/archivo", freno(30), async (c) => {
    const b = await cuerpo(c);
    const [id, tramo] = [entero(b.id), Number(entero(b.tramo))];
    const v = await verificador.trato(id, tramo);
    if (!v.cumplida) throw new Aviso(v.motivo);
    const [evidencia, vence, firmas] = await verificador.constancia(v, { clase: "trato", id, tramo });
    return json(c, { evidencia, vence, firmas });
  });

  // ——— Reputación ———

  app.get("/api/reputacion/miembros/:nivel", freno(120), async (c) => {
    await indice.repasar();
    return json(c, { miembros: indice.miembros(Number(entero(c.req.param("nivel")))) });
  });

  app.get("/api/reputacion/promesas/:quien", freno(240), async (c) => {
    await indice.repasar();
    return json(c, { promesas: indice.promesasDe(direccion(c.req.param("quien"))).slice(-50).reverse() });
  });

  // ——— Accesos por reputación ———

  /** Quien pide firma con su cuenta, y el contrato dice si esa cuenta tiene un pase vigente. */
  const conPase = async (c: Context, soloAutor = false): Promise<[bigint, Recurso]> => {
    const id = entero(c.req.param("id"));
    const cuenta = direccion(c.req.header("x-cuenta"));
    if (!(await recursos.firmado(id, cuenta, entero(c.req.header("x-vence")), hex(c.req.header("x-firma"))))) {
      throw new Aviso("La firma no corresponde a este pedido. Intenta de nuevo.");
    }
    const r = await recursos.leer(id);
    if (soloAutor && r.publica.toLowerCase() !== cuenta.toLowerCase()) throw new Aviso("Solo quien lo publicó puede subir el contenido");
    if (!(await red.leer<boolean>("accesos", "puede", [id, cuenta]))) throw new Aviso("Tu cuenta no tiene un pase vigente para esto");
    return [id, r];
  };

  /** Qué se puede abrir ya: un recurso existe en el contrato antes de que su autor suba el contenido. */
  app.get("/api/accesos", freno(120), async (c) => {
    const total = await red.leer<bigint>("accesos", "total");
    const desde = total > 300n ? total - 299n : 1n;
    const lista = await Promise.all(
      Array.from({ length: Number(total - desde + 1n) }, async (_, i) => {
        const id = desde + BigInt(i);
        const r = await recursos.leer(id);
        const lectorPropio = recursos.esLector(r);
        const f = lectorPropio ? null : await recursos.ficha(id, r);
        return { id, clase: lectorPropio ? "lector" : "archivo", listo: lectorPropio || f !== null, bytes: f?.bytes ?? 0 };
      }),
    );
    return json(c, { lista });
  });

  app.put("/api/accesos/:id/contenido", freno(20), async (c) => {
    const [id, r] = await conPase(c, true);
    const datos = Buffer.from(await c.req.arrayBuffer());
    if (datos.length === 0) throw new Aviso("El contenido llegó vacío");
    if (datos.length > LIMITE_RECURSO) throw new Aviso("El contenido no puede pasar de 10 MB");
    let nombre = "contenido";
    try {
      nombre = decodeURIComponent(c.req.header("x-nombre") ?? "").replace(/[\u0000-\u001f/\\]/g, "").slice(0, 120) || nombre;
    } catch {
      // un nombre ilegible no impide guardar el contenido
    }
    await recursos.subir(id, r, datos, nombre);
    return json(c, { listo: true });
  });

  app.get("/api/accesos/:id/contenido", freno(60), async (c) => {
    const { nombre, datos } = await recursos.bajar(...(await conPase(c)));
    return c.body(new Uint8Array(datos), 200, {
      "content-type": "application/octet-stream",
      "cache-control": "no-store",
      "x-nombre": encodeURIComponent(nombre),
    });
  });

  app.post("/api/accesos/:id/lector", freno(60), async (c) => {
    const [, r] = await conPase(c);
    if (!recursos.esLector(r)) throw new Aviso("Ese acceso no es el del lector");
    return json(c, await lector.leer(hex((await cuerpo(c)).dato)));
  });

  // ——— Pago por segundo ———

  app.post("/api/segundos/:id/latido", freno(120), async (c) => {
    const b = await cuerpo(c);
    return json(c, await latidos.latir(entero(c.req.param("id")), entero(b.segundos), hex(b.firma, 65)));
  });

  // Llega con sendBeacon al cerrar la pestaña: el cuerpo trae el último latido.
  app.post("/api/segundos/:id/fin", freno(60), async (c) => {
    const id = entero(c.req.param("id"));
    const b = JSON.parse(await c.req.text()) as { segundos?: unknown; firma?: unknown };
    const firma = hex(b.firma, 65);
    await latidos.latir(id, entero(b.segundos), firma);
    await latidos.cerrar(id);
    return json(c, { cerrada: true });
  });

  app.get("/api/segundos/:id/curso/:n", freno(120), (c) => {
    const id = entero(c.req.param("id"));
    if (!latidos.puedeVer(id, c.req.header("x-latido") ?? "")) {
      return json(c, { error: "La sesión no está activa" }, 403);
    }
    const leccion = CURSO[Number(c.req.param("n"))];
    if (!leccion) return json(c, { error: "Esa lección no existe" }, 404);
    return json(c, { ...leccion, total: CURSO.length });
  });

  // ——— Sello ———

  /** Compara una dirección con el registro: ¿es la original, una copia, o nadie la registró? */
  app.post("/api/sello/revisar", freno(12), async (c) => {
    const b = await cuerpo(c);
    let u: URL;
    try {
      u = new URL(String(b.url));
    } catch {
      throw new Aviso("Escribe la dirección completa, con https://");
    }
    const deCasa = local && [config.puerto, config.puerto + 1].some((p) => u.origin === `http://localhost:${p}`);
    const bajar = async (ruta: string) => {
      const completa = new URL(ruta, `${u.origin}/`).href;
      if (deCasa) {
        const r = await fetch(completa.replace("localhost", "127.0.0.1"), { signal: AbortSignal.timeout(8000) });
        return { codigo: r.status, cuerpo: Buffer.from(await r.arrayBuffer()) };
      }
      return traer(completa, 5_000_000);
    };

    let raiz: Hex | undefined;
    let alterados: string[] = [];
    const r = await bajar("manifiesto.json").catch((e) => {
      throw new Aviso(`No se pudo abrir: ${(e as Error).message}`);
    });
    if (r.codigo === 200) {
      try {
        const m = JSON.parse(r.cuerpo.toString("utf8")) as Manifiesto;
        const lista = Object.entries(m).filter(([k, v]) => typeof v === "string" && !k.startsWith("circuito/"));
        if (lista.length && lista.length <= 80) {
          raiz = await raizDe(m);
          const revisados = await Promise.all(
            lista.map(async ([ruta, huella]) => {
              const x = await bajar(ruta).catch(() => null);
              return x && x.codigo === 200 && (await sha256Hex(new Uint8Array(x.cuerpo))) === huella ? null : ruta;
            }),
          );
          alterados = revisados.filter((x): x is string => x !== null);
        }
      } catch {
        // Sin manifiesto legible no hay huella que comparar.
      }
    }

    type Sitio = { nombre: string; raiz: Hex; version: bigint; detenido: boolean };
    const total = await red.leer<bigint>("sello", "total");
    const vistos: { id: bigint; nombre: string; origenes: string[]; mismoOrigen: boolean; mismoCodigo: boolean }[] = [];
    for (let id = 1n; id <= total && id <= 500n; id++) {
      const [s, origenes] = await red.leer<[Sitio, string[]]>("sello", "ver", [id]);
      const mismoOrigen = origenes.includes(u.origin);
      const mismoCodigo = Boolean(raiz && s.raiz === raiz);
      if (mismoOrigen || mismoCodigo) vistos.push({ id, nombre: s.nombre, origenes, mismoOrigen, mismoCodigo });
    }
    const original = vistos.find((v) => v.mismoOrigen);
    const copiado = vistos.find((v) => v.mismoCodigo);
    const veredicto = original
      ? original.mismoCodigo && alterados.length === 0
        ? "original"
        : "alterado"
      : copiado
        ? "copia"
        : "desconocido";
    return json(c, { origen: u.origin, veredicto, sitio: original ?? copiado, raiz, alterados });
  });

  // ——— Banco de pruebas: solo en la red simulada ———

  if (local && vecinos) {
    const p = new Hono();
    p.use("*", async (c, sigue) => {
      // Estas rutas cambian el mundo de práctica: solo se aceptan desde la propia página.
      const origen = c.req.header("origin");
      if (c.req.method !== "GET" && origen && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origen)) {
        return json(c, { error: "Solo desde esta computadora" }, 403);
      }
      await sigue();
    });
    p.get("/", (c) => json(c, { repos: practica.repos(), apis: practica.apis(), desfase: red.desfase }));
    p.post("/tiempo", async (c) => {
      const s = Number(entero((await cuerpo(c)).segundos));
      if (s < 1 || s > 100 * 86_400) throw new Aviso("Elige entre un segundo y cien días");
      await vecinos.avanzar(s);
      return json(c, { desfase: red.desfase });
    });
    p.post("/api", async (c) => {
      const b = await cuerpo(c);
      practica.cambiarApi(String(b.nombre), b.viva === true);
      void verificador.repasar();
      return json(c, { apis: practica.apis() });
    });
    p.post("/pr", async (c) => {
      const b = await cuerpo(c);
      const pr = practica.abrirPR(
        String(b.repo),
        b.error === undefined ? undefined : Number(entero(b.error)),
        b.direccion === undefined ? undefined : direccion(b.direccion),
        typeof b.titulo === "string" ? b.titulo : undefined,
      );
      return json(c, pr);
    });
    p.post("/pr/mover", async (c) => {
      const b = await cuerpo(c);
      const pr = practica.mover(String(b.repo), Number(entero(b.numero)), b.que === "aprobar" ? "aprobar" : "fusionar");
      void verificador.repasar();
      return json(c, pr);
    });
    p.post("/invitar", async (c) => {
      vecinos.invitar(entero((await cuerpo(c)).tanda));
      return json(c, { listo: true });
    });
    p.post("/encargo", async (c) => json(c, { id: await vecinos.encargar(direccion((await cuerpo(c)).para)) }));
    app.route("/api/practica", p);
  }

  app.all("/api/*", (c) => json(c, { error: "Esa ruta no existe" }, 404));
  return app;
}
