// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ISemaphore} from "@semaphore-protocol/contracts/interfaces/ISemaphore.sol";
import {Reputacion} from "./Reputacion.sol";

/// @title Tandas (cuchubales)
/// @notice Ahorro rotativo: todos aportan cada ronda y en cada ronda uno se lleva todo. Nadie guarda el
/// dinero, ni quien organiza. Hay dos formas:
///
///  - De confianza: quien recibe se lleva la olla completa. Si alguien falla, responde su garantía.
///  - Blindada: a quien recibe se le retiene lo que todavía debe aportar. Nadie puede cobrar e irse, y
///    quien cumple recupera siempre todo lo suyo aunque los demás desaparezcan.
contract Tandas {
    using SafeERC20 for IERC20;

    enum Estado {
        Juntando,
        Girando,
        Terminada,
        Deshecha
    }

    struct Tanda {
        address organiza;
        uint128 aporte;
        uint32 periodo;
        uint8 lugares;
        uint8 garantias;
        bool blindada;
        bool conReputacion;
        Estado estado;
        uint8 ronda;
        uint8 pagaron;
        uint64 cierre;
        uint128 fondo;
        string nombre;
    }

    struct Miembro {
        address quien;
        uint128 garantia;
        uint128 retenido;
        uint128 falta;
        uint128 recibido;
        uint8 aportes;
        uint8 pagadaHasta;
        bool recibio;
        bool retirado;
    }

    uint256 public constant MAX_LUGARES = 24;
    uint256 public constant PERIODO_MINIMO = 1 minutes;
    uint256 public constant PERIODO_MAXIMO = 92 days;

    IERC20 public immutable DOLAR;
    Reputacion public immutable REPUTACION;

    uint256 public total;
    mapping(uint256 => Tanda) private _tandas;
    mapping(uint256 => Miembro[]) private _miembros;
    mapping(uint256 => mapping(address => uint256)) private _lugar;
    /// @notice Dinero que no se pudo enviar (por ejemplo, a una cuenta bloqueada por el emisor).
    mapping(address => uint256) public porRetirar;

    event TandaCreada(uint256 indexed id, address indexed organiza, string nombre);
    event Entro(uint256 indexed id, address indexed quien, uint256 lugar);
    event Salio(uint256 indexed id, address indexed quien);
    event Empezo(uint256 indexed id);
    event Aporto(uint256 indexed id, address indexed quien, uint256 ronda);
    event Fallo(uint256 indexed id, address indexed quien, uint256 ronda, bool cubierto);
    event Recibio(uint256 indexed id, address indexed quien, uint256 ronda, uint256 entregado, uint256 retenido);
    event Compensado(uint256 indexed id, address indexed quien, uint256 monto);
    event Termino(uint256 indexed id);

    error DatosInvalidos();
    error EstadoIncorrecto();
    error YaEstas();
    error NoEstas();
    error YaAportaste();
    error TodaviaNo();
    error PideReputacion();

    constructor(IERC20 dolar, Reputacion reputacion) {
        DOLAR = dolar;
        REPUTACION = reputacion;
    }

    /// @param garantias Aportes que cada quien deja en garantía al entrar. Se devuelven al final.
    function crear(
        string calldata nombre,
        uint128 aporte,
        uint8 lugares,
        uint32 periodo,
        uint8 garantias,
        bool blindada,
        bool conReputacion
    ) external returns (uint256 id) {
        if (
            bytes(nombre).length == 0 ||
            bytes(nombre).length > 80 ||
            aporte == 0 ||
            aporte > 1e15 ||
            lugares < 2 ||
            lugares > MAX_LUGARES ||
            periodo < PERIODO_MINIMO ||
            periodo > PERIODO_MAXIMO ||
            garantias >= lugares
        ) revert DatosInvalidos();
        id = ++total;
        Tanda storage t = _tandas[id];
        t.organiza = msg.sender;
        t.nombre = nombre;
        t.aporte = aporte;
        t.lugares = lugares;
        t.periodo = periodo;
        t.garantias = garantias;
        t.blindada = blindada;
        t.conReputacion = conReputacion;
        emit TandaCreada(id, msg.sender, nombre);
    }

    function entrar(uint256 id) external {
        if (_tandas[id].conReputacion) revert PideReputacion();
        _entrar(id);
    }

    /// @notice Para tandas que piden reputación. Una misma persona no puede ocupar dos lugares, aunque
    /// use dos cuentas: la prueba solo sirve una vez por tanda.
    function entrarConReputacion(uint256 id, ISemaphore.SemaphoreProof calldata prueba) external {
        REPUTACION.comprobar(0, alcanceDe(id), msg.sender, prueba);
        _entrar(id);
    }

    function alcanceDe(uint256 id) public view returns (uint256) {
        return uint256(keccak256(abi.encode(address(this), id))) >> 8;
    }

    /// @notice Mientras no empiece, cualquiera puede salirse con su garantía completa.
    function salir(uint256 id) external {
        Tanda storage t = _tandas[id];
        if (t.estado != Estado.Juntando) revert EstadoIncorrecto();
        uint256 i = _indice(id, msg.sender);
        Miembro[] storage ms = _miembros[id];
        uint256 devuelve = ms[i].garantia;
        for (uint256 j = i; j + 1 < ms.length; ++j) {
            ms[j] = ms[j + 1];
            _lugar[id][ms[j].quien] = j + 1;
        }
        ms.pop();
        delete _lugar[id][msg.sender];
        emit Salio(id, msg.sender);
        _enviar(msg.sender, devuelve);
    }

    /// @notice Paga la ronda actual. Cuando ya nadie debe, la olla se entrega en el acto.
    function aportar(uint256 id) external {
        Tanda storage t = _tandas[id];
        if (t.estado != Estado.Girando || block.timestamp > t.cierre) revert EstadoIncorrecto();
        Miembro storage m = _miembros[id][_indice(id, msg.sender)];
        if (m.retirado) revert EstadoIncorrecto();
        if (m.pagadaHasta > t.ronda) revert YaAportaste();
        m.pagadaHasta = t.ronda + 1;
        ++m.aportes;
        ++t.pagaron;
        emit Aporto(id, msg.sender, t.ronda);
        REPUTACION.anotar(msg.sender, t.organiza, Reputacion.Clase.Pago, true);
        DOLAR.safeTransferFrom(msg.sender, address(this), t.aporte);
        if (!_alguienDebe(id, t)) _cerrarRonda(id, t);
    }

    /// @notice Pasada la fecha, cualquiera puede cerrar la ronda: quien no pagó responde con su garantía.
    function cerrarRonda(uint256 id) external {
        Tanda storage t = _tandas[id];
        if (t.estado != Estado.Girando) revert EstadoIncorrecto();
        if (block.timestamp <= t.cierre) revert TodaviaNo();
        _cerrarRonda(id, t);
    }

    function retirarPendiente() external {
        uint256 monto = porRetirar[msg.sender];
        if (monto == 0) revert DatosInvalidos();
        porRetirar[msg.sender] = 0;
        DOLAR.safeTransfer(msg.sender, monto);
    }

    function ver(uint256 id) external view returns (Tanda memory tanda, Miembro[] memory miembros) {
        return (_tandas[id], _miembros[id]);
    }

    function _entrar(uint256 id) private {
        Tanda storage t = _tandas[id];
        if (t.organiza == address(0) || t.estado != Estado.Juntando) revert EstadoIncorrecto();
        if (_lugar[id][msg.sender] != 0) revert YaEstas();
        uint128 garantia = t.aporte * t.garantias;
        Miembro storage m = _miembros[id].push();
        m.quien = msg.sender;
        m.garantia = garantia;
        uint256 n = _miembros[id].length;
        _lugar[id][msg.sender] = n;
        emit Entro(id, msg.sender, n);
        if (garantia != 0) DOLAR.safeTransferFrom(msg.sender, address(this), garantia);
        if (n == t.lugares) {
            t.estado = Estado.Girando;
            t.cierre = uint64(block.timestamp + t.periodo);
            emit Empezo(id);
        }
    }

    function _cerrarRonda(uint256 id, Tanda storage t) private {
        Miembro[] storage ms = _miembros[id];
        uint128 c = t.aporte;
        uint8 ronda = t.ronda;
        uint128 olla;

        for (uint256 i; i < ms.length; ++i) {
            Miembro storage m = ms[i];
            if (m.pagadaHasta > ronda) {
                olla += c;
            } else if (m.retenido >= c) {
                // Lo retenido al recibir era justamente para esto: no es una falla.
                m.retenido -= c;
                olla += c;
                ++m.aportes;
            } else if (m.retenido + m.garantia >= c) {
                m.garantia -= c - m.retenido;
                m.retenido = 0;
                olla += c;
                ++m.aportes;
                emit Fallo(id, m.quien, ronda, true);
                REPUTACION.anotar(m.quien, t.organiza, Reputacion.Clase.Pago, false);
            } else if (!m.retirado) {
                m.retirado = true;
                emit Fallo(id, m.quien, ronda, false);
                REPUTACION.anotar(m.quien, t.organiza, Reputacion.Clase.Pago, false);
            }
        }

        Miembro storage turno = ms[ronda];
        uint128 completa = c * t.lugares;
        if (turno.retirado) {
            // Quien se fue antes de recibir pierde el turno: su olla repara lo que faltó en otras.
            t.fondo += olla;
        } else {
            turno.recibio = true;
            turno.falta = completa - olla;
            _entregar(id, t, turno, olla);
        }
        _compensar(id, t, ms, false);

        t.pagaron = 0;
        if (ronda + 1 == t.lugares) {
            _terminar(id, t, ms);
        } else {
            t.ronda = ronda + 1;
            uint64 siguiente = t.cierre + t.periodo;
            uint64 minimo = uint64(block.timestamp) + t.periodo;
            // Si nadie cerró a tiempo, la ronda nueva no puede nacer vencida.
            t.cierre = siguiente > minimo || block.timestamp <= t.cierre ? siguiente : minimo;
        }
    }

    function _entregar(uint256 id, Tanda storage t, Miembro storage m, uint128 monto) private {
        uint128 retiene;
        if (t.blindada) {
            uint128 debe = t.aporte * (t.lugares - 1 - t.ronda);
            uint128 cubre = m.garantia + m.retenido;
            if (cubre < debe) retiene = debe - cubre < monto ? debe - cubre : monto;
        }
        m.retenido += retiene;
        uint128 entrega = monto - retiene;
        m.recibido += entrega;
        emit Recibio(id, m.quien, t.ronda, entrega, retiene);
        _enviar(m.quien, entrega);
    }

    /// @dev Reparte el fondo entre quienes recibieron una olla incompleta, en orden de turno.
    function _compensar(uint256 id, Tanda storage t, Miembro[] storage ms, bool aRetirados) private {
        for (uint256 i; i < ms.length && t.fondo != 0; ++i) {
            Miembro storage m = ms[i];
            if (m.falta == 0 || m.retirado != aRetirados) continue;
            uint128 monto = m.falta < t.fondo ? m.falta : t.fondo;
            m.falta -= monto;
            t.fondo -= monto;
            emit Compensado(id, m.quien, monto);
            _entregar(id, t, m, monto);
        }
    }

    function _terminar(uint256 id, Tanda storage t, Miembro[] storage ms) private {
        t.estado = Estado.Terminada;
        // Primero quedaron completos los que cumplieron (en _compensar). Con lo que sobre se devuelve lo
        // aportado a quien se fue antes de cobrar, y al final lo que faltara a quien falló después.
        for (uint256 i; i < ms.length && t.fondo != 0; ++i) {
            Miembro storage m = ms[i];
            if (!m.retirado || m.recibio) continue;
            uint128 puso = t.aporte * m.aportes;
            uint128 monto = puso < t.fondo ? puso : t.fondo;
            t.fondo -= monto;
            m.recibido += monto;
            _enviar(m.quien, monto);
        }
        _compensar(id, t, ms, true);
        for (uint256 i; i < ms.length; ++i) {
            Miembro storage m = ms[i];
            uint128 vuelve = m.garantia + m.retenido;
            m.garantia = 0;
            m.retenido = 0;
            _enviar(m.quien, vuelve);
        }
        emit Termino(id);
    }

    /// @dev A quien ya se le retuvo lo de esta ronda no hay que esperarlo.
    function _alguienDebe(uint256 id, Tanda storage t) private view returns (bool) {
        Miembro[] storage ms = _miembros[id];
        for (uint256 i; i < ms.length; ++i) {
            if (!ms[i].retirado && ms[i].pagadaHasta <= t.ronda && ms[i].retenido < t.aporte) return true;
        }
        return false;
    }

    function _indice(uint256 id, address quien) private view returns (uint256) {
        uint256 l = _lugar[id][quien];
        if (l == 0) revert NoEstas();
        return l - 1;
    }

    /// @dev Si un envío falla, se guarda para que lo retire después: uno solo no puede trabar a todos.
    function _enviar(address quien, uint256 monto) private {
        if (monto == 0) return;
        if (!DOLAR.trySafeTransfer(quien, monto)) porRetirar[quien] += monto;
    }
}
