// Contenido que se abre con un pase de reputación. El contrato dice quién puede entrar; aquí se guarda y se entrega.
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Address, Hex } from "viem";
import { huellaPase, LECTOR } from "../compartido/accesos.ts";
import { Archivos, firmaValida } from "./archivos.ts";
import type { Red } from "./red.ts";

export type Recurso = { publica: Address; dura: number; nivel: number; activo: boolean; contenido: Hex; nombre: string; detalle: string };
type Ficha = { contenido: Hex; nombre: string; bytes: number };

export class Recursos {
  private readonly red: Red;
  /** Aparte de los archivos de los tratos: allá basta con conocer la huella, porque van cifrados. */
  private readonly archivos: Archivos;
  private readonly carpeta: string;

  constructor(red: Red, datos: string) {
    this.red = red;
    this.archivos = new Archivos(join(datos, "accesos"));
    this.carpeta = join(datos, "accesos", red.genesis.slice(2, 18));
    mkdirSync(this.carpeta, { recursive: true });
  }

  /** El lector solo se abre en lo que publica este servidor: si no, cualquiera lo ofrecería con menos requisitos. */
  esLector(r: Recurso): boolean {
    return r.contenido === LECTOR && r.publica.toLowerCase() === this.red.relevo.account.address.toLowerCase();
  }

  /** Lo que se subió para este recurso, si es justo lo que dice el contrato. */
  async ficha(id: bigint, r: Recurso): Promise<Ficha | null> {
    try {
      const f = JSON.parse(await readFile(join(this.carpeta, `${id}.json`), "utf8")) as Ficha;
      return f.contenido === r.contenido ? f : null;
    } catch {
      return null;
    }
  }

  async subir(id: bigint, r: Recurso, datos: Buffer, nombre: string): Promise<void> {
    const contenido = `0x${createHash("sha256").update(datos).digest("hex")}`;
    if (contenido !== r.contenido) throw new Error("Ese archivo no es el que se registró en el contrato");
    await this.archivos.guardar(datos);
    await writeFile(join(this.carpeta, `${id}.json`), JSON.stringify({ contenido, nombre, bytes: datos.length }));
  }

  async bajar(id: bigint, r: Recurso): Promise<{ nombre: string; datos: Buffer }> {
    const f = await this.ficha(id, r);
    if (!f) throw new Error("Quien lo publicó todavía no subió el contenido");
    return { nombre: f.nombre, datos: await this.archivos.leer(f.contenido) };
  }

  leer(id: bigint): Promise<Recurso> {
    return this.red.leer<Recurso>("accesos", "ver", [id]);
  }

  /** ¿Firmó esta cuenta el pedido, hace poco? */
  async firmado(recurso: bigint, cuenta: Address, vence: bigint, firma: Hex): Promise<boolean> {
    const t = await this.red.ahora();
    if (vence < t || vence > t + 900n) return false;
    return firmaValida(this.red, cuenta, huellaPase(this.red.cadena.id, this.red.dir.accesos, { recurso, cuenta, vence }), firma);
  }
}
