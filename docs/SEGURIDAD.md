# Seguridad

Los contratos no han pasado una auditoría externa. Antes de usar dinero real hace falta una.

## En quién hay que confiar

| Parte | Qué puede hacer | Qué no puede hacer |
|---|---|---|
| Quien opera KriptoNodo | Publicar otra versión del sitio y detenerlo en una emergencia. Mientras esté detenido, las cuentas de KriptoNodo no pueden firmar, así que su dinero queda quieto | Mover fondos o cambiar las reglas de un contrato |
| El relevo | Negarse a enviar una orden | Cambiarla o inventar una |
| Un verificador | Mentir en su propia firma | Liberar un pago él solo: hacen falta dos |
| Dos verificadores de acuerdo | Liberar un tramo sin que se cumpla, y elegir quién ganó una recompensa | Pagar un escrow a alguien que no sea la persona acordada |
| Quien cobra por segundo | Cerrar la sesión | Cobrar tiempo que no firmaste |
| Quien organiza una tanda | Nada especial después de crearla | Tocar el fondo |
| Quien pide un préstamo | No devolverlo: pierde la garantía y queda anotado | Pedir otro con la misma reputación mientras deba |
| Quien opera el servidor de contenido | Leer lo publicado en Accesos o dejar de entregarlo | Saber cuál miembro del grupo entró, o cambiar el contenido sin que se note |

En la instalación local, los tres verificadores corren en la misma computadora. Eso sirve para practicar, pero no reparte la confianza. En una red pública cada uno debe estar en un servidor distinto, de una organización distinta.

## Riesgos conocidos

- **Vales sin fondos.** Sin internet nadie puede comprobar que alguien no gastó dos veces la misma bolsa. Si pasa, quien recibe puede cobrar lo que haya, el resto queda como deuda pública y la otra parte pierde su reputación. Conviene usar vales para montos pequeños.
- **Tandas de confianza.** Solo la modalidad blindada impide cobrar e irse. En la otra responde la garantía, que puede no alcanzar.
- **Quien publica el sitio.** Es el punto que más confianza pide. Puede registrar una versión maliciosa, que engañaría a quien la abra, o detener el sitio y dejar las cuentas sin firmar. Cada cambio queda público, pero hoy no hay espera ni una salida alterna. En producción esa llave debería ser de varias personas y tener un retraso.
- **Reputación fabricada.** Alguien con paciencia puede crear varias cuentas, cumplirse promesas a sí mismo y entrar a un grupo. Exigir dos personas distintas lo encarece, no lo impide. Por eso quien presta no debe arriesgar más de lo que está dispuesto a perder: la garantía es la única protección completa, y el contrato no permite que queden más de $200 sin cubrir por ella.
- **Préstamos sin pagar.** La promesa rota se anota en la cuenta que pidió, no en la que ganó la reputación, porque el contrato no sabe cuál es. Esa reputación ya no puede pedir otro préstamo hasta saldar, pero sus demás usos siguen abiertos.
- **Cuenta de crédito perdida.** El crédito queda atado a la primera cuenta que lo usa. Si se pierde esa cuenta, esa reputación no puede volver a pedir.
- **Contenido de Accesos.** No va cifrado: quien opera el servidor puede leerlo, y quien entra puede copiarlo. Sirve para reservar contenido, no para guardar secretos.
- **Archivos cifrados.** El pago y la llave se entregan en un solo paso, y se comprueba que el archivo se pueda descargar. Nadie revisa que el contenido sea el prometido hasta que se abre.
- **Billeteras externas.** No pasan por la revisión de dominio. Para eso hay que usar una cuenta de KriptoNodo.
- **Llave del navegador.** Se pierde si se borran los datos del sitio. Agrega una llave de respaldo.
- **Privacidad de la reputación.** La prueba no dice quién eres, pero en un grupo pequeño es fácil adivinar. Usarla desde la misma cuenta del historial, o pasar dinero de una a otra, también te delata.
- **Registros de la cadena.** Montos, direcciones y notas de los vales son públicos.

## Defensas del servidor

- Las direcciones que revisa un verificador se resuelven antes de conectar, y se rechazan las internas o privadas.
- Límite de tamaño y de peticiones por dirección.
- Las llaves se leen solo de variables de entorno. `.env` no entra en git.
- El sitio no carga nada de terceros y su política de contenido lo impide.

## Qué cubren las pruebas

62 pruebas de los contratos y del contenido protegido: reglas de cada módulo, préstamos que se pagan y que vencen, contenido pedido sin pase o con la firma de otro, firmas desde sitios clonados, pruebas de reputación alteradas y tandas con gente que falla al azar, donde se comprueba que no se crea ni se pierde dinero.

Aparte, un recorrido en un navegador real revisa que el servidor no entregue archivos ajenos al sitio, que un escrow no pague con la API caída, que cerrar la pestaña corte el cobro y que una copia del sitio no pueda mover dinero.

Todo eso corre en cada cambio. Las dependencias con vulnerabilidades conocidas se corrigen con versiones fijas en `overrides`, dentro de `package.json`.
