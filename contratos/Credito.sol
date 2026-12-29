// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ISemaphore} from "@semaphore-protocol/contracts/interfaces/ISemaphore.sol";
import {Reputacion} from "./Reputacion.sol";

/// @title Crédito por reputación
/// @notice Préstamos entre personas. Quien presta deposita el dinero y pone las condiciones; quien pide
/// demuestra que cumple, con una prueba de conocimiento cero, en lugar de entregar documentos.
///
/// La primera vez que alguien pide, su reputación queda atada a la cuenta que usó y a ninguna otra. Quien no
/// paga se queda sin crédito aunque cambie de cuenta, y nadie llega a saber quién es.
contract Credito {
    using SafeERC20 for IERC20;

    enum Estado {
        Activo,
        Pagado,
        Vencido,
        Saldado
    }

    struct Oferta {
        address presta;
        uint128 monto;
        uint128 cargo;
        uint128 garantia;
        uint32 plazo;
        uint16 disponibles;
        uint8 nivel;
        string nota;
    }

    struct Prestamo {
        uint256 oferta;
        address presta;
        address debe;
        uint128 monto;
        uint128 total;
        uint128 garantia;
        uint128 pagado;
        uint64 vence;
        Estado estado;
    }

    uint256 public constant CUPOS_MAXIMOS = 100;
    uint256 public constant PLAZO_MINIMO = 1 days;
    uint256 public constant PLAZO_MAXIMO = 180 days;
    /// @notice El cargo no puede pasar del 20 % de lo prestado.
    uint256 public constant CARGO_MAXIMO = 2_000;
    /// @notice Lo más que alguien puede quedar debiendo sin garantía que lo cubra.
    uint256 public constant TOPE_AL_DESCUBIERTO = 200e6;
    /// @notice Días de gracia antes de que un atraso cuente como promesa rota.
    uint256 public constant GRACIA = 1 days;

    IERC20 public immutable DOLAR;
    Reputacion public immutable REPUTACION;

    uint256 public totalOfertas;
    uint256 public totalPrestamos;
    mapping(uint256 => Oferta) private _ofertas;
    mapping(uint256 => Prestamo) private _prestamos;
    /// @notice Cuenta a la que quedó atada cada reputación. El anulador no dice de quién es.
    mapping(uint256 anulador => address) public cuentaDe;
    /// @notice Préstamo que una cuenta tiene sin pagar, o 0. Con uno pendiente no se puede pedir otro.
    mapping(address => uint256) public pendienteDe;
    /// @notice Dinero que no se pudo enviar (por ejemplo, a una cuenta bloqueada por el emisor).
    mapping(address => uint256) public porRetirar;

    event OfertaPublicada(uint256 indexed id, address indexed presta, uint256 monto, uint256 cupos, uint8 nivel);
    event OfertaRetirada(uint256 indexed id, address indexed presta, uint256 devuelto);
    event PrestamoEntregado(uint256 indexed id, uint256 indexed oferta, address indexed debe, address presta, uint256 monto);
    event Abono(uint256 indexed id, address indexed debe, address indexed presta, uint256 monto);
    event PrestamoPagado(uint256 indexed id, address indexed debe, address indexed presta, bool aTiempo);
    event PrestamoVencido(uint256 indexed id, address indexed debe, address indexed presta, uint256 cubierto, uint256 falta);

    error DatosInvalidos();
    error NoTeCorresponde();
    error EstadoIncorrecto();
    error TodaviaNo();
    error SinCupos();
    error DebesOtroPrestamo(uint256 prestamo);
    error ReputacionDeOtraCuenta();

    constructor(IERC20 dolar, Reputacion reputacion) {
        DOLAR = dolar;
        REPUTACION = reputacion;
    }

    // ——— Quien presta ———

    /// @param cargo Lo que se paga además de lo prestado. Es fijo: no crece con el atraso.
    /// @param garantia Lo que deja quien pide. Vuelve al pagar, o cubre la deuda si no paga.
    /// @param cupos Cuántas personas pueden tomarlo. Se deposita todo al publicar.
    function publicar(
        uint128 monto,
        uint128 cargo,
        uint128 garantia,
        uint32 plazo,
        uint16 cupos,
        uint8 nivel,
        string calldata nota
    ) external returns (uint256 id) {
        if (
            monto == 0 ||
            monto > 1e15 ||
            uint256(cargo) * 10_000 > uint256(monto) * CARGO_MAXIMO ||
            garantia > monto + cargo ||
            uint256(monto) + cargo > uint256(garantia) + TOPE_AL_DESCUBIERTO ||
            plazo < PLAZO_MINIMO ||
            plazo > PLAZO_MAXIMO ||
            cupos == 0 ||
            cupos > CUPOS_MAXIMOS ||
            nivel > REPUTACION.CONSTRUCTOR() ||
            bytes(nota).length > 160
        ) revert DatosInvalidos();
        id = ++totalOfertas;
        _ofertas[id] = Oferta(msg.sender, monto, cargo, garantia, plazo, cupos, nivel, nota);
        emit OfertaPublicada(id, msg.sender, monto, cupos, nivel);
        DOLAR.safeTransferFrom(msg.sender, address(this), uint256(monto) * cupos);
    }

    /// @notice Devuelve lo que nadie ha tomado. Los préstamos ya entregados siguen su curso.
    function retirar(uint256 oferta) external {
        Oferta storage o = _ofertas[oferta];
        if (msg.sender != o.presta) revert NoTeCorresponde();
        if (o.disponibles == 0) revert SinCupos();
        uint256 devuelve = uint256(o.monto) * o.disponibles;
        o.disponibles = 0;
        emit OfertaRetirada(oferta, msg.sender, devuelve);
        DOLAR.safeTransfer(msg.sender, devuelve);
    }

    /// @notice Pasado el plazo y la gracia, cualquiera puede dejar constancia de que no se pagó. La garantía
    /// va a quien prestó, y lo que falte queda como deuda pública.
    function vencer(uint256 id) external {
        Prestamo storage p = _prestamos[id];
        if (p.debe == address(0) || p.estado != Estado.Activo) revert EstadoIncorrecto();
        if (block.timestamp <= p.vence + GRACIA) revert TodaviaNo();
        uint128 falta = p.total - p.pagado;
        uint128 cubre = p.garantia < falta ? p.garantia : falta;
        uint128 sobra = p.garantia - cubre;
        p.garantia = 0;
        p.pagado += cubre;
        falta -= cubre;
        p.estado = falta == 0 ? Estado.Saldado : Estado.Vencido;
        if (falta == 0) pendienteDe[p.debe] = 0;
        emit PrestamoVencido(id, p.debe, p.presta, cubre, falta);
        REPUTACION.anotar(p.debe, p.presta, Reputacion.Clase.Prestamo, false);
        _enviar(p.presta, cubre);
        _enviar(p.debe, sobra);
    }

    // ——— Quien pide ———

    /// @notice Entrega el dinero a quien demuestra, en ese mismo momento, que sigue en el grupo.
    /// @param montoVisto Lo que mostraba la pantalla, por si la oferta no es la que se cree.
    function pedir(
        uint256 oferta,
        uint128 montoVisto,
        ISemaphore.SemaphoreProof calldata prueba
    ) external returns (uint256 id) {
        Oferta storage o = _ofertas[oferta];
        if (o.presta == address(0) || o.presta == msg.sender || o.monto != montoVisto) revert DatosInvalidos();
        if (o.disponibles == 0) revert SinCupos();
        if (pendienteDe[msg.sender] != 0) revert DebesOtroPrestamo(pendienteDe[msg.sender]);
        address atada = cuentaDe[prueba.nullifier];
        if (atada == address(0)) cuentaDe[prueba.nullifier] = msg.sender;
        else if (atada != msg.sender) revert ReputacionDeOtraCuenta();
        REPUTACION.verificar(o.nivel, alcance(), msg.sender, prueba);
        --o.disponibles;
        id = ++totalPrestamos;
        pendienteDe[msg.sender] = id;
        _prestamos[id] = Prestamo({
            oferta: oferta,
            presta: o.presta,
            debe: msg.sender,
            monto: o.monto,
            total: o.monto + o.cargo,
            garantia: o.garantia,
            pagado: 0,
            vence: uint64(block.timestamp + o.plazo),
            estado: Estado.Activo
        });
        emit PrestamoEntregado(id, oferta, msg.sender, o.presta, o.monto);
        if (o.garantia != 0) DOLAR.safeTransferFrom(msg.sender, address(this), o.garantia);
        DOLAR.safeTransfer(msg.sender, o.monto);
    }

    /// @notice Siempre es el mismo, para que una reputación dé siempre el mismo anulador en este contrato.
    function alcance() public view returns (uint256) {
        return uint256(keccak256(abi.encode(address(this)))) >> 8;
    }

    /// @notice Abona a la deuda. Puede pagarla cualquiera, también después de vencida: al terminar se puede
    /// volver a pedir, aunque el incumplimiento queda en el historial.
    function pagar(uint256 id, uint128 monto) external {
        Prestamo storage p = _prestamos[id];
        if (p.debe == address(0) || (p.estado != Estado.Activo && p.estado != Estado.Vencido)) revert EstadoIncorrecto();
        uint128 falta = p.total - p.pagado;
        if (monto == 0) revert DatosInvalidos();
        if (monto > falta) monto = falta;
        p.pagado += monto;
        emit Abono(id, p.debe, p.presta, monto);
        uint128 devuelve;
        if (monto == falta) {
            bool aTiempo = p.estado == Estado.Activo && block.timestamp <= p.vence + GRACIA;
            p.estado = p.estado == Estado.Activo ? Estado.Pagado : Estado.Saldado;
            devuelve = p.garantia;
            p.garantia = 0;
            pendienteDe[p.debe] = 0;
            if (aTiempo) REPUTACION.anotar(p.debe, p.presta, Reputacion.Clase.Prestamo, true);
            emit PrestamoPagado(id, p.debe, p.presta, aTiempo);
        }
        DOLAR.safeTransferFrom(msg.sender, address(this), monto);
        _enviar(p.presta, monto);
        _enviar(p.debe, devuelve);
    }

    function retirarPendiente() external {
        uint256 monto = porRetirar[msg.sender];
        if (monto == 0) revert DatosInvalidos();
        porRetirar[msg.sender] = 0;
        DOLAR.safeTransfer(msg.sender, monto);
    }

    function verOferta(uint256 id) external view returns (Oferta memory) {
        return _ofertas[id];
    }

    function verPrestamo(uint256 id) external view returns (Prestamo memory) {
        return _prestamos[id];
    }

    /// Un envío que falla no puede impedir que se cierre la deuda de otra persona.
    function _enviar(address a, uint256 monto) private {
        if (monto == 0) return;
        if (!DOLAR.trySafeTransfer(a, monto)) porRetirar[a] += monto;
    }
}
