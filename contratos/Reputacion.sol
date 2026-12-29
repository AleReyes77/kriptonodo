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
        Codigo
    }

    struct Historial {
        uint32 cumplidas;
        uint32 rotas;
        uint32 personas;
        uint32 codigo;
    }

    uint8 public constant CUMPLIDOR = 0;
    uint8 public constant CONSTRUCTOR = 1;
    uint32 public constant CUMPLIDAS_MINIMAS = 3;
    uint32 public constant PERSONAS_MINIMAS = 2;

    ISemaphore public immutable SEMAFORO;
    address private immutable CREADOR;

    uint256[2] public grupos;
    mapping(address => Historial) private _historial;
    mapping(address => mapping(address => bool)) private _yaTrataron;
    mapping(address => bool) public esModulo;
    mapping(uint8 nivel => mapping(address => uint256)) public compromisoDe;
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
            if (clase == Clase.Codigo) ++h.codigo;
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
        if (nivel == CONSTRUCTOR) return h.codigo >= 1;
        revert NivelDesconocido();
    }

    /// @param compromiso Huella pública de una identidad secreta que solo vive en el dispositivo.
    function entrar(uint8 nivel, uint256 compromiso) external {
        if (!alcanza(nivel, msg.sender)) revert NoCumpleLosRequisitos();
        if (compromisoDe[nivel][msg.sender] != 0) revert YaEstaEnElGrupo();
        compromisoDe[nivel][msg.sender] = compromiso;
        SEMAFORO.addMember(grupos[nivel], compromiso);
        emit EntroAlGrupo(nivel, compromiso);
    }

    /// @notice Cualquiera puede sacar del grupo a quien dejó de cumplir.
    function sacar(uint8 nivel, address quien, uint256[] calldata hermanos) external {
        uint256 compromiso = compromisoDe[nivel][quien];
        if (compromiso == 0 || compromiso == type(uint256).max) revert NoEstaEnElGrupo();
        if (alcanza(nivel, quien)) revert SigueCumpliendo();
        // Queda marcado para que no pueda volver a entrar con otra identidad.
        compromisoDe[nivel][quien] = type(uint256).max;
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
        if (nivel > CONSTRUCTOR) revert NivelDesconocido();
        if (prueba.scope != alcance || prueba.message != uint256(uint160(portador))) revert PruebaAjena();
        if (anuladorUsado[nivel][prueba.nullifier]) revert PruebaRepetida();
        if (!SEMAFORO.verifyProof(grupos[nivel], prueba)) revert PruebaInvalida();
        anuladorUsado[nivel][prueba.nullifier] = true;
        emit PruebaAceptada(nivel, alcance, prueba.nullifier);
    }

    function tamano(uint8 nivel) external view returns (uint256) {
        (bool bien, bytes memory r) = address(SEMAFORO).staticcall(
            abi.encodeWithSignature("getMerkleTreeSize(uint256)", grupos[nivel])
        );
        return bien ? abi.decode(r, (uint256)) : 0;
    }
}
