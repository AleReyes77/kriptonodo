// Solo en la red simulada: gente de práctica que acepta tratos, entra a tandas y aporta a tiempo, para que
// una sola persona pueda recorrer todo.
import type { Address } from "viem";
import { demostrar, Identity, reconstruir } from "../compartido/reputacion.ts";
import { abis } from "../compartido/abis.ts";
import type { Persona } from "./config.ts";
import { practica } from "./practica.ts";
import type { Red } from "./red.ts";
import type { Trato, Verificador } from "./verificar.ts";

const USD = (n: number) => BigInt(Math.round(n * 1e6));
const DIA = 86_400;
/** Estira la historia de ejemplo para que ocupe el mes completo. */
const RITMO = 1.44;
const NOMBRES = ["Marta", "Elías", "Rosa", "Tomás", "Socorro", "Julián", "Ileana"];
const CIRCUITO = { wasm: "web/public/circuito/semaphore-12.wasm", zkey: "web/public/circuito/semaphore-12.zkey" };

type Tanda = {
  estado: number;
  ronda: number;
  lugares: number;
  cierre: bigint;
  conReputacion: boolean;
  aporte: bigint;
  garantias: number;
};
type Miembro = { quien: Address; pagadaHasta: number; retirado: boolean; retenido: bigint };

export async function miembrosDelGrupo(red: Red, nivel: number): Promise<bigint[]> {
  const eventos = await red.publico.getContractEvents({
    address: red.dir.reputacion,
    abi: abis.reputacion,
    fromBlock: red.desdeBloque,
  });
  return reconstruir(
    eventos.filter(
      (e) =>
        (e.eventName === "EntroAlGrupo" || e.eventName === "SalioDelGrupo") &&
        (e.args as { nivel?: number }).nivel === nivel,
    ) as never,
  );
}

export class Vecinos {
  readonly personas: Persona[];
  private readonly red: Red;
  private readonly identidades = new Map<Address, Identity>();
  private readonly invitados = new Set<bigint>();
  private ocupado = false;

  constructor(red: Red) {
    this.red = red;
    this.personas = NOMBRES.map((nombre, i) => ({ nombre, direccion: red.cuentas[i + 1] }));
  }

  private quien(nombre: string) {
    return this.personas.find((p) => p.nombre === nombre)!.direccion;
  }

  /** Un mes de historia: tratos, tandas, recompensas y un servicio, repartidos en el tiempo. */
  async sembrar(verificador: Verificador): Promise<void> {
    const { red } = this;
    const [marta, elias, rosa, tomas, socorro, julian, ileana] = this.personas.map((p) => p.direccion);
    const repo = "practica/tienda-del-mercado";
    const horas = (h: number) => red.avanzar(Math.round(h * RITMO * 3600));
    const plazo = async (dias: number) => (await red.ahora()) + BigInt(dias * DIA);

    for (let vuelta = 0; vuelta < 3; vuelta++) {
      await Promise.all(this.personas.map(({ direccion }) => red.enviar("dolar", "pedir", [direccion], direccion)));
      await horas(1.1);
    }
    await Promise.all(
      this.personas.map(async ({ direccion }) => {
        for (const c of ["tratos", "vales", "segundos", "recompensas", "tandas"] as const) {
          await red.enviar("dolar", "approve", [red.dir[c], 2n ** 255n], direccion);
        }
      }),
    );
    await red.enviar(
      "segundos",
      "publicar",
      [
        red.relevo.account.address,
        "Curso: contratos que pagan solos",
        "Cuatro lecciones cortas de Solidity con el código que usa este mismo sistema.",
        USD(1.2),
        2500,
      ],
      julian,
    );

    const proponer = async (cliente: Address, trabajador: Address, titulo: string, montos: number[], detalles?: object[]) => {
      const tramos = montos.map((m, i) => ({
        monto: USD(m),
        condicion: detalles?.[i] && "repo" in detalles[i] ? 1 : detalles?.[i] && "url" in detalles[i] ? 2 : 0,
        detalle: JSON.stringify(detalles?.[i] ?? {}),
      }));
      await red.enviar("tratos", "proponer", [trabajador, titulo, await plazo(45), tramos], cliente);
      const id = await red.leer<bigint>("tratos", "total");
      await horas(2);
      await red.enviar("tratos", "aceptar", [id], trabajador);
      return id;
    };
    const aprobar = (id: bigint, tramo: number, cliente: Address) => red.enviar("tratos", "aprobar", [id, BigInt(tramo)], cliente);

    // Cinco personas con historial limpio: el grupo donde se esconde quien demuestra su reputación.
    const encargos: [Address, string, string, string][] = [
      [marta, "Catálogo para la ferretería", "Fotos de producto", "Ajustes del catálogo"],
      [rosa, "Sistema de inventario", "Manual de uso", "Reporte mensual"],
      [tomas, "Página de la panadería", "Logotipo", "Menú imprimible"],
      [socorro, "Registro de pacientes", "Capacitación del equipo", "Respaldo de datos"],
      [ileana, "Punto de venta", "Diseño de recibos", "Integración con la caja"],
    ];
    const abiertos: [bigint, Address][] = [];
    for (const [i, [cliente, uno, dos, tres]] of encargos.entries()) {
      const a = await proponer(cliente, elias, uno, [180 + i * 40]);
      const b = await proponer(cliente, julian, dos, [60 + i * 15]);
      await horas(20);
      await aprobar(a, 0, cliente);
      const c = await proponer(cliente, elias, tres, [90 + i * 20]);
      abiertos.push([b, cliente], [c, cliente]);
      if (i > 0) for (const [id, quien] of abiertos.splice(0, 2)) await aprobar(id, 0, quien);
      if (i === 1) {
        await red.enviar("tandas", "crear", ["Cuchubal del mercado", USD(60), 5, 7 * DIA, 1, true, false], rosa);
        for (const p of [rosa, ileana, tomas, marta, socorro]) await red.enviar("tandas", "entrar", [1n], p);
      }
      if (i === 2) {
        await red.enviar("recompensas", "crear", [repo, 3n, "El carrito se vacía al recargar", await plazo(40), USD(75)], marta);
      }
      await horas(44);
      if (i > 1) for (const p of [rosa, ileana, tomas, marta, socorro]) await red.enviar("tandas", "aportar", [1n], p);
    }
    for (const [id, quien] of abiertos) await aprobar(id, 0, quien);
    for (const cliente of [marta, rosa, tomas, socorro, ileana]) {
      const identidad = new Identity();
      this.identidades.set(cliente, identidad);
      await red.enviar("reputacion", "entrar", [0, identidad.commitment], cliente);
      await horas(3);
    }

    // Un trato grande a medio camino: dos tramos comprobados y uno pendiente.
    const pr = practica.abrirPR(repo, undefined, undefined, "Panel de pedidos: primera versión");
    const grande = await proponer(tomas, elias, "Panel de pedidos", [320, 280, 200], [
      { nota: "Primera versión del panel", repo, pr: pr.numero, exige: "aprobado" },
      { nota: "Reportes por semana" },
      { nota: "Panel en producción", url: "practica://salud", codigo: 200 },
    ]);
    await horas(30);
    practica.mover(repo, pr.numero, "fusionar");
    await verificador.soltar(grande, 0);
    await red.enviar("tandas", "crear", ["Tanda de la cuadra", USD(25), 5, 7 * DIA, 1, false, false], marta);
    for (const p of [marta, rosa, tomas, socorro]) await red.enviar("tandas", "entrar", [2n], p);
    await horas(26);
    await aprobar(grande, 1, tomas);

    const arreglo = practica.abrirPR(repo, 3, elias, "Guardar el carrito en el dispositivo");
    practica.mover(repo, arreglo.numero, "fusionar");
    await verificador.pagarRecompensa(1n, arreglo.numero);
    await horas(18);
    await red.enviar("recompensas", "crear", [repo, 4n, "El total no suma el envío", await plazo(30), USD(35)], rosa);
    await red.enviar("recompensas", "sumar", [2n, USD(10)], marta);
    await horas(22);
    await red.enviar("recompensas", "crear", [repo, 7n, "La foto se ve girada en teléfonos", await plazo(30), USD(20)], tomas);
    await red.enviar("tandas", "aportar", [1n], ileana);
    await horas(15);
    await red.enviar("recompensas", "crear", [repo, 9n, "El botón de pagar no se alcanza con el teclado", await plazo(30), USD(28)], ileana);
    await red.enviar("vales", "cargar", [USD(150)], socorro);

    // Lo que falte para llegar a la hora de verdad.
    if (red.desfase < 0) await red.avanzar(-red.desfase);
  }

  empezar() {
    setInterval(() => void this.vuelta(), 1500).unref();
  }

  invitar(tanda: bigint) {
    this.invitados.add(tanda);
  }

  /** Rosa le encarga algo a quien está probando, para ver el otro lado de un trato. */
  async encargar(para: Address): Promise<bigint> {
    const plazo = (await this.red.ahora()) + BigInt(14 * DIA);
    const tramos = [
      {
        monto: USD(45),
        condicion: 1,
        detalle: JSON.stringify({
          nota: "Catálogo con filtros",
          repo: "practica/tienda-del-mercado",
          pr: 12,
          exige: "aprobado",
        }),
      },
      {
        monto: USD(30),
        condicion: 2,
        detalle: JSON.stringify({ nota: "La tienda responde en producción", url: "practica://salud", codigo: 200 }),
      },
      { monto: USD(25), condicion: 3, detalle: JSON.stringify({ nota: "Fotos finales en alta calidad" }) },
    ];
    await this.red.enviar("tratos", "proponer", [para, "Tienda del mercado", plazo, tramos], this.quien("Rosa"));
    return this.red.leer<bigint>("tratos", "total");
  }

  private async vuelta() {
    if (this.ocupado) return;
    this.ocupado = true;
    try {
      await this.aceptarTratos();
      await this.moverTandas();
    } catch {
      // Un vecino que tropieza no detiene a los demás; se intenta otra vez en la próxima vuelta.
    } finally {
      this.ocupado = false;
    }
  }

  private async aceptarTratos() {
    const total = await this.red.leer<bigint>("tratos", "total");
    for (let id = total; id > 0n && id > total - 20n; id--) {
      const [t] = await this.red.leer<[Trato]>("tratos", "ver", [id]);
      if (t.estado === 0 && this.personas.some((p) => p.direccion.toLowerCase() === t.trabajador.toLowerCase())) {
        await this.red.enviar("tratos", "aceptar", [id], t.trabajador);
      }
    }
  }

  private async moverTandas() {
    const total = await this.red.leer<bigint>("tandas", "total");
    for (let id = 1n; id <= total; id++) {
      const [t, ms] = await this.red.leer<[Tanda, Miembro[]]>("tandas", "ver", [id]);
      const dentro = new Set(ms.map((x) => x.quien.toLowerCase()));

      if (t.estado === 0 && this.invitados.has(id)) {
        const libre = this.personas.find(
          (p) => !dentro.has(p.direccion.toLowerCase()) && (!t.conReputacion || this.identidades.has(p.direccion)),
        );
        if (libre) await this.entrar(id, t, libre.direccion);
        continue;
      }
      if (t.estado !== 1) continue;
      if ((await this.red.ahora()) > t.cierre) {
        await this.red.enviar("tandas", "cerrarRonda", [id]);
        continue;
      }
      // Los vecinos esperan a que pague quien está probando, para que se vea cómo cae la última cuota.
      const deFuera = ms.filter((x) => !this.personas.some((p) => p.direccion.toLowerCase() === x.quien.toLowerCase()));
      if (deFuera.length === 0) continue;
      const debe = ms.find(
        (x) => !x.retirado && x.pagadaHasta <= t.ronda && x.retenido < t.aporte && !deFuera.includes(x),
      );
      if (debe) await this.red.enviar("tandas", "aportar", [id], debe.quien);
    }
  }

  private async entrar(id: bigint, t: Tanda, quien: Address) {
    if (!t.conReputacion) return void (await this.red.enviar("tandas", "entrar", [id], quien));
    const alcance = await this.red.leer<bigint>("tandas", "alcanceDe", [id]);
    const prueba = await demostrar(this.identidades.get(quien)!, await miembrosDelGrupo(this.red, 0), alcance, quien, CIRCUITO);
    await this.red.enviar("tandas", "entrarConReputacion", [id, prueba], quien);
  }
}
