// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.28;

import {ISemaphore} from "@semaphore-protocol/contracts/interfaces/ISemaphore.sol";

/// @title Reputación
/// @notice Lleva la cuenta de las promesas cumplidas y rotas. Quien cumple entra a un grupo y desde
/// ahí puede demostrar, con una prueba de conocimiento cero, que pertenece a él sin decir quién es.
contract Reputacion {
    enum Clase {
        Pago,
        Entrega,
        Codigo,
        Prestamo
    }

    struct Historial {
        uint32 cumplidas;
        uint32 rotas;
        uint32 personas;
        uint32 codigo;
        uint64 ultimoCodigo;
    }

    uint8 public constant CUMPLIDOR = 0;
    uint8 public constant CONSTRUCTOR = 1;
    uint32 public constant CUMPLIDAS_MINIMAS = 3;
    uint32 public constant PERSONAS_MINIMAS = 2;
    /// @notice «Activo» quiere decir que entregó código dentro de este tiempo.
    uint256 public constant ACTIVIDAD = 180 days;

    ISemaphore public immutable SEMAFORO;
    address private immutable CREADOR;

    uint256[2] public grupos;
    /// @notice Cuánta gente hay hoy en cada grupo. El árbol no sirve para contarla: guarda el hueco de quien sale.
    uint256[2] public tamano;
    mapping(address => Historial) private _historial;
    mapping(address => mapping(address => bool)) private _yaTrataron;
    mapping(address => bool) public esModulo;
    mapping(uint8 nivel => mapping(address => uint256)) public compromisoDe;
    /// @notice Cada cuenta usa siempre la misma identidad: si no, tendría una reputación por cada grupo.
    mapping(address => uint256) public identidadDe;
    mapping(uint8 nivel => mapping(uint256 => bool)) public anuladorUsado;
    bool public conectada;

    event PromesaAnotada(address indexed quien, address indexed conQuien, Clase clase, bool cumplida, address modulo);
    event EntroAlGrupo(uint8 indexed nivel, uint256 compromiso);
    event SalioDelGrupo(uint8 indexed nivel, uint256 compromiso);
    event PruebaAceptada(uint8 indexed nivel, uint256 indexed alcance, uint256 anulador);

    error NoAutorizado();
    error YaConectada();
    error NoCumpleLosRequisitos();
    error YaEstaEnElGrupo();
    error NoEstaEnElGrupo();
    error SigueCumpliendo();
    error PruebaAjena();
    error PruebaRepetida();
    error PruebaInvalida();
    error NivelDesconocido();
    error OtraIdentidad();

    constructor(ISemaphore semaforo) {
        SEMAFORO = semaforo;
        CREADOR = msg.sender;
        // Una raíz vieja vale 15 minutos: lo justo para que llegue una prueba hecha hace un momento.
        grupos[CUMPLIDOR] = semaforo.createGroup(address(this), 15 minutes);
        grupos[CONSTRUCTOR] = semaforo.createGroup(address(this), 15 minutes);
    }

    /// @notice Se llama una sola vez al publicar. Después nadie puede agregar módulos.
    function conectar(address[] calldata modulos) external {
        if (msg.sender != CREADOR) revert NoAutorizado();
        if (conectada) revert YaConectada();
        conectada = true;
        for (uint256 i; i < modulos.length; ++i) esModulo[modulos[i]] = true;
    }

    function anotar(address quien, address conQuien, Clase clase, bool cumplida) external {
        if (!esModulo[msg.sender]) revert NoAutorizado();
        Historial storage h = _historial[quien];
        // Tratar con uno mismo no construye reputación, pero romper una promesa siempre cuenta.
        if (cumplida) {
            if (quien == conQuien) return;
            ++h.cumplidas;
            if (clase == Clase.Codigo) {
                ++h.codigo;
                h.ultimoCodigo = uint64(block.timestamp);
            }
            if (!_yaTrataron[quien][conQuien]) {
                _yaTrataron[quien][conQuien] = true;
                ++h.personas;
            }
        } else {
            ++h.rotas;
        }
        emit PromesaAnotada(quien, conQuien, clase, cumplida, msg.sender);
    }

    function historial(address quien) external view returns (Historial memory) {
        return _historial[quien];
    }

    function alcanza(uint8 nivel, address quien) public view returns (bool) {
        Historial storage h = _historial[quien];
        if (nivel == CUMPLIDOR) {
            return h.rotas == 0 && h.cumplidas >= CUMPLIDAS_MINIMAS && h.personas >= PERSONAS_MINIMAS;
        }
        if (nivel == CONSTRUCTOR) return h.codigo != 0 && block.timestamp <= h.ultimoCodigo + ACTIVIDAD;
        revert NivelDesconocido();
    }

    /// @param compromiso Huella pública de una identidad secreta que solo vive en el dispositivo.
    function entrar(uint8 nivel, uint256 compromiso) external {
        if (!alcanza(nivel, msg.sender)) revert NoCumpleLosRequisitos();
        if (compromisoDe[nivel][msg.sender] != 0) revert YaEstaEnElGrupo();
        uint256 identidad = identidadDe[msg.sender];
        if (identidad == 0) identidadDe[msg.sender] = compromiso;
        else if (identidad != compromiso) revert OtraIdentidad();
        compromisoDe[nivel][msg.sender] = compromiso;
        ++tamano[nivel];
        SEMAFORO.addMember(grupos[nivel], compromiso);
        emit EntroAlGrupo(nivel, compromiso);
    }

    /// @notice Cualquiera puede sacar del grupo a quien dejó de cumplir.
    function sacar(uint8 nivel, address quien, uint256[] calldata hermanos) external {
        uint256 compromiso = compromisoDe[nivel][quien];
        if (compromiso == 0 || compromiso == type(uint256).max) revert NoEstaEnElGrupo();
        if (alcanza(nivel, quien)) revert SigueCumpliendo();
        // Una promesa rota no se borra. Quien solo dejó de programar puede volver cuando entregue de nuevo.
        compromisoDe[nivel][quien] = nivel == CUMPLIDOR ? type(uint256).max : 0;
        --tamano[nivel];
        SEMAFORO.removeMember(grupos[nivel], compromiso, hermanos);
        emit SalioDelGrupo(nivel, compromiso);
    }

    /// @notice Comprueba una prueba anónima y la gasta. Solo la usan los módulos.
    /// @param alcance Para qué sirve: la misma persona no puede usar dos pruebas con el mismo alcance.
    /// @param portador Quien la presenta; va firmado dentro de la prueba para que no se pueda robar.
    function comprobar(
        uint8 nivel,
        uint256 alcance,
        address portador,
        ISemaphore.SemaphoreProof calldata prueba
    ) external {
        if (!esModulo[msg.sender]) revert NoAutorizado();
        if (nivel <= CONSTRUCTOR && anuladorUsado[nivel][prueba.nullifier]) revert PruebaRepetida();
        verificar(nivel, alcance, portador, prueba);
        anuladorUsado[nivel][prueba.nullifier] = true;
        emit PruebaAceptada(nivel, alcance, prueba.nullifier);
    }

    /// @notice Comprueba sin gastar, para quien lleva su propia cuenta de los anuladores.
    function verificar(
        uint8 nivel,
        uint256 alcance,
        address portador,
        ISemaphore.SemaphoreProof calldata prueba
    ) public view {
        if (nivel > CONSTRUCTOR) revert NivelDesconocido();
        if (prueba.scope != alcance || prueba.message != uint256(uint160(portador))) revert PruebaAjena();
        if (!SEMAFORO.verifyProof(grupos[nivel], prueba)) revert PruebaInvalida();
    }
}
