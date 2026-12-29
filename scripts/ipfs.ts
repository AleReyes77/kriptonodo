// Empaqueta dist en un archivo CAR y calcula su CID, sin subir nada a ningún lado.
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { CAREncoderStream, createDirectoryEncoderStream, type Block } from "ipfs-car";

function* archivos(carpeta: string): Generator<string> {
  for (const n of readdirSync(carpeta).sort()) {
    const ruta = join(carpeta, n);
    if (statSync(ruta).isDirectory()) yield* archivos(ruta);
    else yield ruta;
  }
}

const lista = [...archivos("dist")].map((f) => new File([readFileSync(f)], relative("dist", f).replaceAll("\\", "/")));
// La raíz es el último bloque y el CAR la lleva en el encabezado: se juntan todos antes de escribirlo.
const bloques: Block[] = [];
await createDirectoryEncoderStream(lista).pipeTo(new WritableStream({ write: (b) => void bloques.push(b) }));
const raiz = bloques.at(-1)!.cid;

const partes: Uint8Array[] = [];
await new ReadableStream<Block>({
  start(c) {
    for (const b of bloques) c.enqueue(b);
    c.close();
  },
})
  .pipeThrough(new CAREncoderStream([raiz]))
  .pipeTo(new WritableStream({ write: (b: Uint8Array) => void partes.push(b) }));
const car = Buffer.concat(partes);

mkdirSync("salida", { recursive: true });
writeFileSync("salida/kriptonodo.car", car);
writeFileSync("salida/cid.txt", String(raiz));
console.log(`CID: ${raiz}\nArchivo: salida/kriptonodo.car (${(car.length / 1e6).toFixed(1)} MB)`);
