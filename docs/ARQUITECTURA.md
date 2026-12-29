# Arquitectura

```mermaid
flowchart LR
  persona([Persona]) --> web[Consola web]
  web -- "orden firmada" --> relevo[Servidor: relevo]
  web -- lecturas --> red
  relevo -- "paga la red" --> red[(Contratos)]
  mundo[GitHub, API, archivos] --> v[Verificadores, 2 de 3]
  v -- "constancia firmada" --> red
```

## Contratos (`contratos/`)

| Contrato | Guarda | Se mueve cuando |
|---|---|---|
| `CuentaKriptoNodo` | El dinero de cada persona | Firma una llave de la cuenta desde el sitio registrado |
| `Tratos` | El depósito de cada escrow | Hay dos constancias de verificadores, o el visto bueno del cliente. Al vencer, lo no entregado vuelve |
| `ValesSinSenal` | La bolsa de cada persona para vales | Llega un vale firmado y sin usar. Retirar la bolsa tarda 3 días, lo mismo que vive un vale |
| `PagoPorSegundo` | El tope de cada sesión | Se cierra la sesión con el último latido firmado |
| `Tandas` | Aportes y garantías | Todos pagan o vence la ronda |
| `Recompensas` | El premio de cada error | Los verificadores confirman la solución fusionada. Al vencer, cada quien recupera lo suyo |
| `Credito` | El dinero de cada oferta y las garantías | Alguien demuestra su reputación y pide. Al pagar vuelve la garantía; al vencer pasa a quien prestó |
| `Accesos` | Qué contenido existe, qué hay que demostrar y quién tiene pase | No guarda dinero |
| `Reputacion` | Qué cumplió cada cuenta, y los grupos de Semaphore | Solo la escriben los módulos de arriba que prometen algo |
| `SelloDeSitios` | Dominios y huella del código | Lo cambia quien registró el sitio |
| `Verificadores` | La lista de verificadores y el mínimo de firmas | Nunca: queda fija al publicarse |
| `DolarDePrueba` | Moneda de práctica con 6 decimales, como USDC | Cualquiera pide 1,000 por hora |

Ninguno tiene una función de administrador para sacar o congelar fondos ajenos, y ninguno se puede actualizar.

## Cuentas

La cuenta es un contrato que se abre con una llave P-256: la huella o el rostro del dispositivo (passkey), o una llave guardada en el navegador. La firma cubre el dominio de la página y la huella de su código, y el contrato las compara con el registro antes de ejecutar nada.

También se puede conectar una billetera externa. En ese caso firma la billetera y no pasa por la revisión del dominio.

## Reputación: dos grupos y para qué sirven

| Grupo | Se entra con | Se sale |
|---|---|---|
| Cumple a tiempo | 3 promesas cumplidas con 2 personas distintas y ninguna rota | Con una promesa rota, para siempre |
| Desarrollo activo | Un Pull Request fusionado o una recompensa resuelta en los últimos 180 días | Al pasar 180 días sin entregar código. Se puede volver a entrar |

Cada uso pide la prueba de una forma distinta:

- **Crédito.** La prueba lleva siempre el mismo propósito, así que cada persona deja siempre el mismo número. El contrato lo ata a la primera cuenta que lo usa y no permite dos préstamos a la vez, sin saber de quién es.
- **Accesos.** El propósito cambia con cada contenido y cada periodo. Da un pase por periodo y no se puede relacionar un pase con el siguiente si se usa otra cuenta.
- **Descuentos.** El propósito es el servicio y el día: sirve una vez al día en cada servicio.
- **Tandas.** El propósito es la tanda: nadie ocupa dos lugares en la misma.

El servidor guarda los archivos de los accesos aparte de todo lo demás. Para entregar uno pide una firma de la cuenta y le pregunta al contrato si tiene pase.

## Servidor (`servidor/`)

Hace seis trabajos separados:

- **Relevo:** paga la red por las cuentas de KriptoNodo. No puede cambiar una orden, solo enviarla o negarse.
- **Verificador:** mira GitHub, la API o el archivo, y firma lo que vio. Con `KRIPTONODO_TESTIGOS` pide la segunda firma a otros servidores, que revisan por su cuenta.
- **Latidos:** guarda el último tiempo firmado de cada sesión y la cierra cuando dejan de llegar.
- **Índice:** ordena los eventos de la cadena para las listas y la gráfica. Se puede rehacer desde cero.
- **Contenido:** guarda y entrega lo publicado en Accesos, solo a cuentas con pase.
- **Limpieza de grupos:** saca de un grupo a quien dejó de cumplir sus condiciones. Cualquiera puede hacerlo; el servidor solo se encarga de que no se olvide.

Sin configuración levanta además una red simulada dentro del mismo proceso.

## Web (`web/`)

- `portada/`: página de presentación.
- `app/`: la consola, una pantalla por módulo.
- `nucleo/`: cuentas, firmas, vales, sesión por segundo y revisión de integridad.

Es una aplicación instalable. El service worker guarda los archivos solo si su huella coincide con el manifiesto, así que abre y firma vales sin internet.

`npm run build` calcula la huella del sitio: el SHA-256 del manifiesto con las huellas de cada archivo. Ese número es el que se registra en `SelloDeSitios`.

## Formato del vale

`KRIPTONODO1.` seguido de base32, unos 400 caracteres. Lleva de quién, para quién, cuánto, un número al azar, las fechas, la nota y la firma. Usa solo letras mayúsculas y números para que el QR sea menos denso.

## El camino a una aplicación de teléfono

Las piezas de `nucleo/` y `compartido/` no dependen de la pantalla. Una aplicación nativa agrega lo que un navegador no permite: anunciarse por Bluetooth para pasar el mismo vale sin cámara, y reenviarlo entre varios teléfonos.
