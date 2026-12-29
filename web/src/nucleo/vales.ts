import { p256 } from "@noble/curves/p256";
import { concat, decodeAbiParameters, hashTypedData, hexToBytes, keccak256, toHex, type Address, type Hex } from "viem";
import { armarFirma, base64url, dominio, FIRMA, huellaMensaje, NOMBRES, TIPO_VALE, type Vale } from "../../../compartido/firmas.ts";
import { meter, sacar } from "./baul.ts";
import { firmarTipado, type Cuenta } from "./cuenta.ts";
import { explicar } from "./errores.ts";
import { almacen, avisar, estado, latir } from "./estado.ts";
import { dinero, igual } from "./formato.ts";
import { ahora, api, dirDe, leer } from "./red.ts";

export type Guardado = {
  id: Hex;
  vale: Vale;
  firma: Hex;
  lado: "firmado" | "recibido";
  estado: "pendiente" | "cobrado" | "vencido" | "sin-fondos" | "rechazado";
  motivo?: string;
};

export const vales = almacen({ lista: [] as Guardado[] });

const clave = () => `vales-${estado.ver().info?.genesis ?? "?"}`;

export async function cargarVales() {
  vales.poner({ lista: (await sacar<Guardado[]>(clave()).catch(() => undefined)) ?? [] });
}

function anotar(g: Guardado) {
  const lista = [g, ...vales.ver().lista.filter((x) => x.id !== g.id || x.lado !== g.lado)];
  vales.poner({ lista });
  void meter(clave(), lista);
}

const dominioVales = () => dominio(NOMBRES.vales, estado.ver().info!.cadena.id, dirDe("vales"));

const huella = (v: Vale) =>
  hashTypedData({ domain: dominioVales(), types: TIPO_VALE, primaryType: "Vale", message: v });

const DIAS_3 = 3 * 86_400;

export async function firmarVale(c: Cuenta, para: Address, monto: bigint, nota: string): Promise<Guardado> {
  const t = ahora();
  const vale: Vale = {
    de: c.direccion,
    para,
    monto,
    numero: BigInt(toHex(crypto.getRandomValues(new Uint8Array(8)))),
    emitido: BigInt(t),
    vence: BigInt(t + DIAS_3 - 60),
    nota,
  };
  const firma = await firmarTipado(c, dominioVales(), TIPO_VALE, "Vale", vale as unknown as Record<string, unknown>);
  const g: Guardado = { id: huella(vale), vale, firma, lado: "firmado", estado: "pendiente" };
  anotar(g);
  return g;
}

// ——— Para pasarlo de un teléfono a otro ———

const PREFIJO = "KRIPTONODO1.";
const INCOMPLETO = "El vale llegó incompleto. Vuelve a copiarlo o a leerlo.";
const LETRAS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Letras mayúsculas y números: un código QR las guarda en mucho menos espacio que otro texto. */
function aLetras(b: Uint8Array): string {
  let s = "";
  let resto = 0;
  let bits = 0;
  for (const x of b) {
    resto = (resto << 8) | x;
    bits += 8;
    while (bits >= 5) s += LETRAS[(resto >> (bits -= 5)) & 31];
    resto &= (1 << bits) - 1;
  }
  return bits ? s + LETRAS[(resto << (5 - bits)) & 31] : s;
}

function deLetras(s: string): Uint8Array {
  const b: number[] = [];
  let resto = 0;
  let bits = 0;
  for (const l of s) {
    const v = LETRAS.indexOf(l);
    if (v < 0) throw new Error(INCOMPLETO);
    resto = (resto << 5) | v;
    bits += 5;
    if (bits >= 8) b.push((resto >> (bits -= 8)) & 255);
    resto &= (1 << bits) - 1;
  }
  return new Uint8Array(b);
}

const lector = (b: Uint8Array) => {
  let i = 0;
  const toma = (n: number) => {
    if (i + n > b.length) throw new Error(INCOMPLETO);
    return b.slice(i, (i += n));
  };
  return { toma, conLargo: () => toma(toma(1)[0]), todo: () => b.slice(i) };
};
const conLargo = (b: Uint8Array) => [new Uint8Array([b.length]), b];
const corto = (v: bigint) => hexToBytes(toHex(v));
const utf = (s: string) => new TextEncoder().encode(s);
const deUtf = (b: Uint8Array) => new TextDecoder().decode(b);
const unir = (l: Uint8Array[]) => hexToBytes(concat(l.map((x) => toHex(x))));

/** Lo que de verdad firma la cuenta de quien paga. */
const firmada = (v: Vale) => huellaMensaje(v.de, estado.ver().info!.cadena.id, huella(v));

const inicioDe = (id: Hex, raiz: Hex) => `{"type":"webauthn.get","challenge":"${base64url(hexToBytes(keccak256(concat([id, raiz]))))}","origin":"`;
const COLA = '","crossOrigin":false}';
const huellaDeSitio = async (origen: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", utf(new URL(origen).hostname) as BufferSource));

/** Quita de la firma lo que quien la recibe puede volver a calcular. */
async function encoger(id: Hex, firma: Hex): Promise<Uint8Array> {
  const [f] = decodeAbiParameters(FIRMA, firma);
  const inicio = inicioDe(id, f.raiz);
  const json = f.auth.clientDataJSON;
  const fin = json.indexOf('"', inicio.length);
  if (!json.startsWith(inicio) || fin < 0) throw new Error("Otra forma de firma");
  const origen = json.slice(inicio.length, fin);
  const cola = json.slice(fin);
  return unir([
    new Uint8Array([Number(BigInt(f.qy) & 1n)]),
    ...[f.qx, f.raiz, f.auth.r, f.auth.s].map((x) => hexToBytes(x)),
    ...conLargo(hexToBytes(f.auth.authenticatorData).slice(32)),
    ...conLargo(utf(origen)),
    utf(cola === COLA ? "" : cola),
  ]);
}

async function agrandar(id: Hex, b: Uint8Array): Promise<Hex> {
  const l = lector(b);
  const par = l.toma(1)[0];
  const [qx, raiz, r, s] = [0, 1, 2, 3].map(() => toHex(l.toma(32)));
  const datos = l.conLargo();
  const origen = deUtf(l.conLargo());
  const punto = p256.ProjectivePoint.fromHex(unir([new Uint8Array([2 + (par & 1)]), hexToBytes(qx)])).toRawBytes(false);
  return armarFirma({ qx, qy: toHex(punto.slice(33)) }, raiz, {
    r,
    s,
    authenticatorData: unir([await huellaDeSitio(origen), datos]),
    clientDataJSON: inicioDe(id, raiz) + origen + (deUtf(l.todo()) || COLA),
  });
}

/** Junta el vale y su firma en un texto corto que una cámara lee sin esfuerzo en la pantalla del otro. */
export async function empacar(g: Guardado): Promise<string> {
  const { vale: v, firma } = g;
  const id = firmada(v);
  let modo = 1;
  let f = await encoger(id, firma).catch(() => null);
  // Las billeteras de afuera firman de otra manera: esas viajan completas.
  if (!f || (await agrandar(id, f).catch(() => null)) !== firma) [modo, f] = [0, hexToBytes(firma)];
  return (
    PREFIJO +
    aLetras(
      unir([
        hexToBytes(v.de),
        hexToBytes(v.para),
        ...conLargo(corto(v.monto)),
        ...conLargo(corto(v.numero)),
        hexToBytes(toHex(v.emitido, { size: 5 })),
        hexToBytes(toHex(v.vence - v.emitido, { size: 4 })),
        ...conLargo(utf(v.nota)),
        new Uint8Array([modo]),
        f,
      ]),
    )
  );
}

export async function desempacar(texto: string): Promise<{ vale: Vale; firma: Hex }> {
  const t = texto.replace(/\s/g, "").toUpperCase();
  if (!t.startsWith(PREFIJO) || t.length > 6000) throw new Error("Eso no es un vale de KriptoNodo");
  const l = lector(deLetras(t.slice(PREFIJO.length)));
  const [de, para] = [toHex(l.toma(20)), toHex(l.toma(20))];
  const [monto, numero] = [BigInt(toHex(l.conLargo())), BigInt(toHex(l.conLargo()))];
  const emitido = BigInt(toHex(l.toma(5)));
  const vale: Vale = { de, para, monto, numero, emitido, vence: emitido + BigInt(toHex(l.toma(4))), nota: deUtf(l.conLargo()) };
  const modo = l.toma(1)[0];
  const resto = l.todo();
  if (resto.length < 65) throw new Error("El vale llegó sin firma");
  try {
    return { vale, firma: modo === 1 ? await agrandar(firmada(vale), resto) : toHex(resto) };
  } catch {
    throw new Error("El vale está dañado o alguien lo cambió");
  }
}

/** Recibe un vale. Sin señal lo guarda y lo cobra después; con señal lo cobra de una vez. */
export async function recibir(c: Cuenta, texto: string): Promise<Guardado> {
  const { vale, firma } = await desempacar(texto);
  if (!igual(vale.para, c.direccion)) throw new Error("Ese vale está a nombre de otra cuenta");
  if (Number(vale.vence) < ahora()) throw new Error("Ese vale ya venció");
  const id = huella(vale);
  if (vales.ver().lista.some((x) => x.id === id && x.lado === "recibido")) throw new Error("Ya tenías guardado ese vale");
  const g: Guardado = { id, vale, firma, lado: "recibido", estado: "pendiente" };
  anotar(g);
  void sincronizar();
  return g;
}

let trabajando = false;

/** Manda a cobrar todo lo pendiente. Se llama solo al recuperar la conexión. */
export async function sincronizar(): Promise<void> {
  const e = estado.ver();
  if (trabajando || e.corte || e.conexion !== "si") return;
  trabajando = true;
  try {
    for (const g of vales.ver().lista) {
      if (g.estado !== "pendiente" && g.estado !== "sin-fondos") continue;
      const v = g.vale;
      if (await leer<boolean>("vales", "usado", [v.de, v.numero])) {
        anotar({ ...g, estado: "cobrado", motivo: undefined });
        continue;
      }
      if (Number(v.vence) < ahora()) {
        anotar({ ...g, estado: "vencido" });
        continue;
      }
      if (g.estado === "sin-fondos" && (await leer<bigint>("vales", "bolsa", [v.de])) < v.monto) continue;
      try {
        await api("/vales/cobrar", { vale: v, firma: g.firma });
        anotar({ ...g, estado: "cobrado", motivo: undefined });
        avisar(g.lado === "recibido" ? `Cobraste un vale de ${dinero(v.monto)}` : `Se cobró tu vale de ${dinero(v.monto)}`);
        latir();
      } catch (x) {
        const contrato = (x as { contrato?: { nombre: string } }).contrato?.nombre;
        if (contrato === "SinFondos") anotar({ ...g, estado: "sin-fondos", motivo: explicar(x) });
        else if (contrato) anotar({ ...g, estado: "rechazado", motivo: explicar(x) });
      }
    }
  } catch {
    // se corta la conexión a medio camino: queda pendiente
  } finally {
    trabajando = false;
  }
}
