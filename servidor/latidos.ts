import { hashTypedData, recoverAddress, type Address, type Hex } from "viem";
import { dominio, NOMBRES, TIPO_LATIDO } from "../compartido/firmas.ts";
import type { Red } from "./red.ts";

type Sesion = {
  servicio: bigint;
  usuario: Address;
  llave: Address;
  tarifaHora: bigint;
  tope: bigint;
  inicio: bigint;
  cerrada: boolean;
};
type Viva = { sesion: Sesion; segundos: bigint; firma: Hex; visto: number; cerrando: boolean };

/** Sin latidos durante este tiempo se da la pestaña por cerrada. */
export const SILENCIO_MS = 12_000;

/** Lleva la cuenta de los latidos y cierra en la red cada sesión en cuanto deja de latir. */
export class Latidos {
  private readonly red: Red;
  private readonly vivas = new Map<bigint, Viva>();

  constructor(red: Red) {
    this.red = red;
    setInterval(() => void this.repasar(), 2000).unref();
  }

  /** Empieza a vigilar una sesión recién abierta, aunque nunca llegue a mandar un latido. */
  async seguir(id: bigint): Promise<Viva> {
    const ya = this.vivas.get(id);
    if (ya) return ya;
    const sesion = await this.red.leer<Sesion>("segundos", "verSesion", [id]);
    if (BigInt(sesion.usuario) === 0n) throw new Error("Esa sesión no existe");
    if (sesion.cerrada) throw new Error("Esa sesión ya se cerró");
    const servicio = await this.red.leer<{ operador: Address }>("segundos", "verServicio", [sesion.servicio]);
    if (servicio.operador.toLowerCase() !== this.red.relevo.account.address.toLowerCase()) {
      throw new Error("Esa sesión la lleva otro operador");
    }
    const viva: Viva = { sesion, segundos: 0n, firma: "0x", visto: Date.now(), cerrando: false };
    this.vivas.set(id, viva);
    return viva;
  }

  async latir(id: bigint, segundos: bigint, firma: Hex): Promise<{ segundos: bigint; costo: bigint; seAcabo: boolean }> {
    const v = await this.seguir(id);
    if (v.cerrando) throw new Error("Esa sesión se está cerrando");
    if (segundos > (await this.red.ahora()) - v.sesion.inicio) throw new Error("Ese tiempo todavía no ha pasado");
    if (segundos < v.segundos) throw new Error("El contador no puede ir hacia atrás");
    const huella = hashTypedData({
      domain: dominio(NOMBRES.segundos, this.red.cadena.id, this.red.dir.segundos),
      types: TIPO_LATIDO,
      primaryType: "Latido",
      message: { sesion: id, segundos },
    });
    const quien = await recoverAddress({ hash: huella, signature: firma });
    if (quien.toLowerCase() !== v.sesion.llave.toLowerCase()) throw new Error("Ese latido no es de esta sesión");
    Object.assign(v, { segundos, firma, visto: Date.now() });
    const costo = (v.sesion.tarifaHora * segundos) / 3600n;
    const seAcabo = costo >= v.sesion.tope;
    if (seAcabo) void this.cerrar(id);
    return { segundos, costo: seAcabo ? v.sesion.tope : costo, seAcabo };
  }

  /** El contenido solo se entrega a quien presenta el último latido de una sesión que sigue viva. */
  puedeVer(id: bigint, firma: string): boolean {
    const v = this.vivas.get(id);
    return Boolean(v && !v.cerrando && v.firma !== "0x" && v.firma === firma && Date.now() - v.visto < SILENCIO_MS);
  }

  async cerrar(id: bigint): Promise<void> {
    const v = await this.seguir(id);
    if (v.cerrando) return;
    v.cerrando = true;
    try {
      await this.red.enviar("segundos", "cerrar", [id, v.segundos, v.firma]);
      this.vivas.delete(id);
    } catch (e) {
      console.error(`No se pudo cerrar la sesión ${id}:`, e instanceof Error ? e.message : e);
      v.cerrando = false;
      v.visto = Date.now();
    }
  }

  private async repasar() {
    for (const [id, v] of this.vivas) if (!v.cerrando && Date.now() - v.visto > SILENCIO_MS) await this.cerrar(id);
  }
}
