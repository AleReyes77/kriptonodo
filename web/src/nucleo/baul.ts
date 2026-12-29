// Guarda en IndexedDB lo que solo debe vivir en este dispositivo: llaves, vales e identidades.
const abrir = () =>
  new Promise<IDBDatabase>((bien, mal) => {
    const p = indexedDB.open("kriptonodo", 1);
    p.onupgradeneeded = () => p.result.createObjectStore("baul");
    p.onsuccess = () => bien(p.result);
    p.onerror = () => mal(p.error);
  });

let base: Promise<IDBDatabase> | undefined;

async function hacer<T>(modo: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await (base ??= abrir());
  return new Promise((bien, mal) => {
    const t = db.transaction("baul", modo);
    const p = f(t.objectStore("baul"));
    t.oncomplete = () => bien(p.result);
    t.onerror = () => mal(t.error);
  });
}

export const sacar = <T>(clave: string) => hacer<T | undefined>("readonly", (s) => s.get(clave));
export const meter = (clave: string, valor: unknown) => hacer("readwrite", (s) => s.put(valor, clave));
