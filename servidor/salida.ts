// Peticiones a direcciones que escribe la gente. Sin este cuidado, alguien podría usar el servidor para
// asomarse a la red interna donde está alojado.
import { lookup } from "node:dns";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";

const prohibidas = new BlockList();
for (const [red, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) prohibidas.addSubnet(red, bits, "ipv4");

export function esPublica(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return !prohibidas.check(ip, "ipv4");
  // En IPv6 solo se permite el rango global. Eso deja fuera locales, privadas y las que envuelven IPv4.
  if (v === 6) return /^[23][0-9a-f]{3}:/i.test(ip) && !/^2002:|^2001:0?:|^2001:db8:/i.test(ip);
  return false;
}

export type Respuesta = { codigo: number; cuerpo: Buffer };

export function traer(direccion: string, limite = 1_000_000, cabeceras: Record<string, string> = {}): Promise<Respuesta> {
  return new Promise((bien, mal) => {
    const u = new URL(direccion);
    if (u.protocol !== "https:") return mal(new Error("Solo se consultan direcciones https"));
    const anfitrion = u.hostname.replace(/^\[|\]$/g, "");
    if (isIP(anfitrion) && !esPublica(anfitrion)) return mal(new Error("Esa dirección no es pública"));

    const r = request(
      u,
      {
        method: "GET",
        headers: { "user-agent": "kriptonodo-verificador", accept: "*/*", ...cabeceras },
        timeout: 8000,
        // La revisión va en el momento de conectar: el nombre no puede cambiar de destino después.
        lookup: (nombre, opciones, listo) =>
          lookup(nombre, { ...opciones, all: true }, (error, todas) => {
            const lista = (todas ?? []) as unknown as { address: string; family: number }[];
            if (error) return listo(error, "", 4);
            if (!lista.length || lista.some((a) => !esPublica(a.address))) {
              return listo(new Error("Esa dirección no es pública"), "", 4);
            }
            if ((opciones as { all?: boolean }).all) (listo as Function)(null, lista);
            else listo(null, lista[0].address, lista[0].family);
          }),
      },
      (res) => {
        const partes: Buffer[] = [];
        let total = 0;
        res.on("data", (d: Buffer) => {
          total += d.length;
          if (total > limite) r.destroy(new Error("La respuesta es demasiado grande"));
          else partes.push(d);
        });
        res.on("end", () => bien({ codigo: res.statusCode ?? 0, cuerpo: Buffer.concat(partes) }));
        res.on("error", mal);
      },
    );
    const tope = setTimeout(() => r.destroy(new Error("No respondió a tiempo")), 12_000);
    r.on("close", () => clearTimeout(tope));
    r.on("timeout", () => r.destroy(new Error("No respondió a tiempo")));
    r.on("error", mal);
    r.end();
  });
}
