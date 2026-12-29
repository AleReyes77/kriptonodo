# KriptoNodo

[English](README.md)

Un solo sistema web3 para pagar, cobrar y ahorrar con gente que no conoces. El dinero queda en contratos inteligentes y se mueve cuando el acuerdo se cumple, sin una empresa en medio que lo guarde.

Funciona completo en tu computadora con una red simulada y dinero de prueba. No necesitas billetera, cripto ni cuentas en ningún servicio.

> **Estado:** demostración. Los contratos no han pasado una auditoría externa. No los uses con dinero real.

## Qué hace

| Módulo | Qué resuelve | Cómo |
|---|---|---|
| **Escrow** | Pagar un trabajo por tramos sin intermediario | Cada tramo se libera cuando se aprueba o fusiona un Pull Request, cuando una API responde bien en producción, cuando se entrega un archivo cifrado o cuando el cliente da el visto bueno |
| **Pagos sin conexión** | Pagar donde no hay internet | Un vale firmado pasa de una pantalla a otra por código QR o texto. Se liquida solo cuando cualquiera de los dos recupera la conexión |
| **Pago por segundo** | Usar un servicio sin mensualidad | Pones un tope y firmas el tiempo que de verdad usas. Al cerrar o esconder la pestaña el cobro se corta y el resto vuelve |
| **Integridad web** | Páginas clonadas que roban firmas | Cada firma incluye el dominio y la huella del código. El contrato rechaza las que no coinciden con el registro |
| **Reputación** | Demostrar que cumples sin dar tu identidad | Prueba de conocimiento cero: demuestras que estás en el grupo de quienes cumplen, sin decir cuál eres. Hay dos: quien cumple a tiempo y quien programa de forma activa |
| **Crédito** | Pedir prestado sin documentos ni tarjeta | Alguien deposita un préstamo con sus condiciones. Quien demuestra su reputación lo recibe al instante, desde una cuenta que no dice quién es. Si no paga, pierde la garantía y queda anotado |
| **Accesos** | Contenido y herramientas para quien se lo ganó | La misma prueba abre una guía, un archivo o una herramienta durante unos días, sin registro y sin que quien publica sepa quién entró |
| **Tandas** | Cuchubales donde nadie puede irse con el dinero | Todos ven cada aporte. En la modalidad blindada, a quien cobra temprano se le aparta lo que todavía debe |
| **Recompensas** | Premios pequeños por errores de código abierto | La primera solución fusionada cobra al instante |

Los nueve comparten la misma cuenta, el mismo saldo y el mismo historial: lo que cumples en uno cuenta como reputación en los demás.

## Empezar

Necesitas Node.js 24 o más nuevo.

```
npm install
npm start
```

Abre `http://localhost:5610`. En VS Code también sirve F5, «Abrir en el navegador».

La primera vez tarda un poco más: compila los contratos y descarga el circuito de Semaphore (unos 5 MB), del que se comprueba la huella.

Cada arranque empieza de cero, con un mes de historia de ejemplo y vecinos de práctica que aceptan acuerdos y pagan sus cuotas. El **Banco de pruebas** de la barra lateral adelanta el reloj, aprueba Pull Requests de práctica y apaga la API de práctica.

En el puerto 5611 corre una copia falsa del sitio, para ver cómo el contrato rechaza sus firmas.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm start` | Construye y arranca todo |
| `npm test` | 62 pruebas de los contratos y del contenido protegido |
| `npm run test:navegador` | Recorre el sistema ya construido en Chrome o Edge |
| `npm run typecheck` | Revisa los tipos |
| `npm run ipfs` | Empaqueta el sitio en `salida/kriptonodo.car` y calcula su CID, sin subirlo |
| `npm run desplegar` | Publica los contratos en Base Sepolia o Polygon Amoy |

## Llevarlo a una red de pruebas

1. Copia `.env.example` como `.env` y llénalo con una cuenta que solo tenga fondos de prueba.
2. `npm run build`
3. `npm run desplegar`
4. `npm start`

El despliegue se niega a publicar en redes con dinero real.

## Documentación

- [Arquitectura](docs/ARQUITECTURA.md): cómo encajan los contratos, el servidor y la web.
- [Seguridad](docs/SEGURIDAD.md): quién puede hacer qué, en quién hay que confiar y qué falta.

## Licencia

[AGPL-3.0-or-later](LICENSE)
