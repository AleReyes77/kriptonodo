/** Contenido de ejemplo que se abre demostrando reputación. Solo sale del servidor con un pase vigente. */
export const GUIA_DE_COBRO = `# Cobrar sin que te queden debiendo

Esta guía es para quien ya cumple y quiere trabajar con gente nueva sin arriesgar semanas de trabajo.

## Antes de empezar

Escribe qué vas a entregar y cómo se sabe que está listo. «Página terminada» se discute; «la página responde en esta dirección y el formulario envía un correo» se comprueba.

Pide que el dinero quede depositado antes de la primera hora de trabajo. No es desconfianza: el depósito también le sirve a quien paga, porque vuelve solo si no entregas.

## Cómo partir el trabajo

- Entre tres y cinco tramos. Con uno solo, cualquier desacuerdo detiene todo el pago.
- El primero, pequeño y rápido. En una semana los dos sabrán si se entienden.
- El último, no mayor que los demás. Un tramo final muy grande invita a pedir cambios sin fin.

## Qué condición usar en cada tramo

- Código: que se libere al fusionar el Pull Request. Nadie tiene que acordarse de pagar.
- Algo que debe funcionar en línea: que se libere cuando la dirección responde bien.
- Diseño, fotos o documentos: archivo cifrado. Quien paga recibe la llave en la misma operación en que cobras.
- Una asesoría o una clase: pago por segundo. No hay factura que perseguir.

## Si algo sale mal

Avisa antes del plazo, no después. Si el plazo vence, el dinero de lo que falta vuelve a quien pagó y tu historial queda con una promesa rota, que no se borra.

Si el trabajo cambió mucho, cierra el trato en el tramo donde van y abre otro con lo nuevo. Dos tratos claros valen más que uno confuso.
`;

export const PLANTILLA_DE_PRUEBAS = `# Pruebas que un contrato de pagos no debería saltarse

Una lista corta para revisar un contrato que guarda dinero de otros. Cada punto salió de un error que se repite.

## La lista

- Cada depósito tiene una salida que no depende de la otra parte ni de un administrador.
- El estado se cambia antes de mover el dinero, en todas las funciones.
- Un envío que falla no bloquea a los demás. Lo que no se pudo enviar queda anotado para retirarlo.
- Los plazos se prueban un segundo antes y un segundo después.
- Una firma no sirve dos veces, ni en otro contrato, ni en otra red.
- Al terminar todo, el saldo del contrato es cero.

## Comprobar que no queda dinero atrapado

La prueba más barata y la que más errores encuentra: recorre el caso completo y compara el saldo final.

\`\`\`ts
test("al terminar no queda dinero en el contrato", async () => {
  await depositar(cliente, 300n);
  await aprobar(cliente, 0);        // se paga un tramo
  await adelantar(plazo + margen);
  await recuperar(cliente);         // vuelve lo que faltaba
  assert.equal(await saldo(contrato), 0n);
});
\`\`\`

## Comprobar el motivo del rechazo, no solo que falló

Una prueba que acepta cualquier error pasa también cuando el contrato falla por otra cosa.

\`\`\`ts
// Débil: también pasa si se acabó el saldo.
await assert.rejects(retirar(extrano));

// Mejor: dice por qué tiene que fallar.
assert.equal(await motivo(retirar(extrano)), "NoTeCorresponde");
\`\`\`

## Atacar con un contrato que vuelve a entrar

Escribe un receptor que, al recibir dinero, llama otra vez a la función que se lo envió. Si tu contrato paga antes de anotar, el saldo final lo delata. Con USDC no pasa, porque no avisa a quien recibe; con otras monedas, sí.
`;
