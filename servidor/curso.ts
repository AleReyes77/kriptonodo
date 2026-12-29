/** Contenido del servicio de ejemplo que se paga por segundo. Solo sale del servidor con la sesión viva. */
export const CURSO = [
  {
    clave: "deposito",
    nombre: "El depósito va primero",
    texto: [
      "Un acuerdo falla cuando una parte tiene que confiar en que la otra pagará después. Un contrato inteligente quita esa espera: el dinero entra antes de empezar y nadie lo puede sacar fuera de las reglas.",
      "Fíjate en el orden. Primero se guarda el trato y al final se mueve el dinero. Si el depósito falla, todo lo anterior se deshace.",
    ],
    codigo:
      "function proponer(address trabajador, uint256 monto) external returns (uint256 id) {\n    id = ++total;\n    tratos[id] = Trato(msg.sender, trabajador, monto, Estado.Propuesto);\n    emit TratoPropuesto(id, msg.sender, trabajador, monto);\n    DOLAR.safeTransferFrom(msg.sender, address(this), monto);\n}",
    ojo: "safeTransferFrom y no transferFrom: hay monedas que no avisan cuando el envío falla.",
  },
  {
    clave: "orden",
    nombre: "Primero anota, después paga",
    texto: [
      "El robo más conocido de la historia de Ethereum ocurrió porque un contrato pagaba antes de anotar que ya había pagado. Quien cobraba volvía a llamar a la función desde adentro y cobraba otra vez.",
      "La defensa es una costumbre: revisar, anotar y solo entonces mover el dinero.",
    ],
    codigo:
      "function pagar(uint256 id) external {\n    Trato storage t = tratos[id];\n    if (t.estado != Estado.Activo) revert EstadoIncorrecto(); // 1. revisar\n    t.estado = Estado.Pagado;                                  // 2. anotar\n    DOLAR.safeTransfer(t.trabajador, t.monto);                 // 3. mover\n}",
    ojo: "Si cambias el paso 2 por el 3, el contrato sigue pasando las pruebas normales. Solo una prueba que ataque lo descubre.",
  },
  {
    clave: "oraculo",
    nombre: "Traer un hecho del mundo real",
    texto: [
      "Un contrato no puede abrir GitHub ni consultar una API. Alguien tiene que mirar y dar fe de lo que vio. Si ese alguien es uno solo, el sistema entero depende de su honestidad.",
      "Por eso KriptoNodo pide firmas de varios verificadores que miran por separado, y el contrato cuenta cuántas son válidas antes de pagar.",
    ],
    codigo:
      "uint256 validas;\naddress anterior;\nfor (uint256 i; i < firmas.length; ++i) {\n    address quien = ECDSA.recover(huella, firmas[i]);\n    if (quien <= anterior) revert FirmasDesordenadas();\n    anterior = quien;\n    if (esVerificador[quien]) ++validas;\n}\nif (validas < MINIMO) revert FaltanFirmas();",
    ojo: "Exigir las firmas en orden evita que una misma se cuente dos veces.",
  },
  {
    clave: "salida",
    nombre: "Siempre una salida",
    texto: [
      "Un contrato sin fecha de vencimiento puede dejar dinero atrapado para siempre: alguien pierde su llave, un servicio cierra, una condición nunca se cumple.",
      "Cada depósito necesita un camino de regreso que no dependa de la otra parte ni de los verificadores.",
    ],
    codigo:
      "function recuperar(uint256 id) external {\n    Trato storage t = tratos[id];\n    if (block.timestamp <= t.plazo + MARGEN) revert TodaviaEnPlazo();\n    uint256 queda = t.pendiente;\n    t.pendiente = 0;\n    DOLAR.safeTransfer(t.cliente, queda);\n}",
    ojo: "El margen después del plazo protege a quien entregó a tiempo y espera que su entrega se confirme.",
  },
] as const;
