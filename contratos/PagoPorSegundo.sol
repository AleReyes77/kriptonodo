// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ISemaphore} from "@semaphore-protocol/contracts/interfaces/ISemaphore.sol";
import {Reputacion} from "./Reputacion.sol";

/// @title Pago por segundo de uso
/// @notice Quien usa aparta un tope y su pestaña firma un latido cada pocos segundos: "llevo N segundos".
/// Al cerrar la pestaña no hay más latidos, y sin latido no hay cobro. El proveedor cobra con el último
/// y lo que sobra del tope vuelve en la misma operación.
contract PagoPorSegundo is EIP712 {
    using SafeERC20 for IERC20;

    struct Servicio {
        address proveedor;
        address operador;
        uint128 tarifaHora;
        uint16 descuento;
        uint8 nivel;
        bool activo;
        string nombre;
        string detalle;
    }

    struct Sesion {
        uint256 servicio;
        address usuario;
        address llave;
        uint128 tarifaHora;
        uint128 tope;
        uint64 inicio;
        uint64 cierrePedido;
        uint64 segundos;
        bool cerrada;
    }

    bytes32 private constant LATIDO = keccak256("Latido(uint256 sesion,uint64 segundos)");
    uint256 public constant VENTANA = 1 hours;
    uint16 public constant DESCUENTO_MAXIMO = 9_000;

    IERC20 public immutable DOLAR;
    Reputacion public immutable REPUTACION;

    uint256 public totalServicios;
    uint256 public totalSesiones;
    mapping(uint256 => Servicio) private _servicios;
    mapping(uint256 => Sesion) private _sesiones;

    event ServicioPublicado(uint256 indexed id, address indexed proveedor, string nombre, uint256 tarifaHora);
    event ServicioCambiado(uint256 indexed id, bool activo, uint256 tarifaHora, uint256 descuento);
    event SesionAbierta(uint256 indexed id, uint256 indexed servicio, address indexed usuario, uint256 tope);
    event CierrePedido(uint256 indexed id, uint64 segundos, uint256 hasta);
    event SesionCerrada(uint256 indexed id, uint64 segundos, uint256 cobrado, uint256 devuelto);

    error DatosInvalidos();
    error NoTeCorresponde();
    error SesionYaCerrada();
    error LatidoInvalido();
    error TodaviaNo();

    constructor(IERC20 dolar, Reputacion reputacion) EIP712("Pago por segundo KriptoNodo", "1") {
        DOLAR = dolar;
        REPUTACION = reputacion;
    }

    /// @param operador Quien lleva el conteo y puede cerrar sesiones por el proveedor.
    /// @param descuento Rebaja en puntos básicos para quien demuestre reputación (2000 = 20 %).
    /// @param nivel Qué reputación da la rebaja: 0, cumplir a tiempo; 1, desarrollo activo.
    function publicar(
        address operador,
        string calldata nombre,
        string calldata detalle,
        uint128 tarifaHora,
        uint16 descuento,
        uint8 nivel
    ) external returns (uint256 id) {
        if (
            tarifaHora == 0 ||
            descuento > DESCUENTO_MAXIMO ||
            nivel > REPUTACION.CONSTRUCTOR() ||
            bytes(nombre).length == 0 ||
            bytes(nombre).length > 80 ||
            bytes(detalle).length > 600
        ) revert DatosInvalidos();
        id = ++totalServicios;
        _servicios[id] = Servicio(msg.sender, operador, tarifaHora, descuento, nivel, true, nombre, detalle);
        emit ServicioPublicado(id, msg.sender, nombre, tarifaHora);
    }

    /// @notice Solo afecta a sesiones nuevas: las abiertas conservan su tarifa.
    function cambiar(uint256 id, bool activo, uint128 tarifaHora, uint16 descuento) external {
        Servicio storage s = _servicios[id];
        if (msg.sender != s.proveedor) revert NoTeCorresponde();
        if (tarifaHora == 0 || descuento > DESCUENTO_MAXIMO) revert DatosInvalidos();
        s.activo = activo;
        s.tarifaHora = tarifaHora;
        s.descuento = descuento;
        emit ServicioCambiado(id, activo, tarifaHora, descuento);
    }

    /// @param llave Llave temporal que solo sirve para firmar los latidos de esta sesión.
    function abrir(uint256 servicio, uint128 tope, address llave) external returns (uint256 id) {
        return _abrir(servicio, tope, llave, _servicios[servicio].tarifaHora);
    }

    /// @notice Igual que abrir, con la tarifa rebajada para quien demuestra la reputación que pide el servicio.
    function abrirConReputacion(
        uint256 servicio,
        uint128 tope,
        address llave,
        ISemaphore.SemaphoreProof calldata prueba
    ) external returns (uint256 id) {
        Servicio storage s = _servicios[servicio];
        uint256 rebajada = (uint256(s.tarifaHora) * (10_000 - s.descuento)) / 10_000;
        id = _abrir(servicio, tope, llave, uint128(rebajada));
        REPUTACION.comprobar(s.nivel, alcanceDeHoy(servicio), msg.sender, prueba);
    }

    /// @notice Una identidad puede pedir la rebaja una vez al día en cada servicio.
    function alcanceDeHoy(uint256 servicio) public view returns (uint256) {
        return uint256(keccak256(abi.encode(address(this), servicio, block.timestamp / 1 days))) >> 8;
    }

    /// @notice El proveedor cobra con el último latido y devuelve lo que sobra.
    function cerrar(uint256 id, uint64 segundos, bytes calldata firma) external {
        Sesion storage s = _abierta(id);
        Servicio storage v = _servicios[s.servicio];
        if (msg.sender != v.proveedor && msg.sender != v.operador) revert NoTeCorresponde();
        // Sin ningún latido también se puede cerrar: se cobra cero.
        if (segundos != 0) _exigirLatido(id, s, segundos, firma);
        if (segundos < s.segundos) segundos = s.segundos;
        _cerrar(id, s, segundos);
    }

    /// @notice Salida de quien usa, por si el proveedor desaparece. Declara cuánto usó y, si en una hora
    /// nadie presenta un latido mayor, la sesión se cierra con ese número.
    function pedirCierre(uint256 id, uint64 segundos) external {
        Sesion storage s = _abierta(id);
        if (msg.sender != s.usuario) revert NoTeCorresponde();
        if (segundos > block.timestamp - s.inicio) revert LatidoInvalido();
        if (segundos > s.segundos) s.segundos = segundos;
        if (s.cierrePedido == 0) s.cierrePedido = uint64(block.timestamp + VENTANA);
        emit CierrePedido(id, s.segundos, s.cierrePedido);
    }

    function terminarCierre(uint256 id) external {
        Sesion storage s = _abierta(id);
        if (s.cierrePedido == 0 || block.timestamp < s.cierrePedido) revert TodaviaNo();
        _cerrar(id, s, s.segundos);
    }

    function costo(uint256 tarifaHora, uint256 segundos, uint256 tope) public pure returns (uint256) {
        uint256 c = (tarifaHora * segundos) / 3600;
        return c < tope ? c : tope;
    }

    function verServicio(uint256 id) external view returns (Servicio memory) {
        return _servicios[id];
    }

    function verSesion(uint256 id) external view returns (Sesion memory) {
        return _sesiones[id];
    }

    function _abrir(uint256 servicio, uint128 tope, address llave, uint128 tarifa) private returns (uint256 id) {
        Servicio storage v = _servicios[servicio];
        if (!v.activo || tope == 0 || llave == address(0) || v.proveedor == msg.sender) revert DatosInvalidos();
        id = ++totalSesiones;
        Sesion storage s = _sesiones[id];
        s.servicio = servicio;
        s.usuario = msg.sender;
        s.llave = llave;
        s.tarifaHora = tarifa;
        s.tope = tope;
        s.inicio = uint64(block.timestamp);
        emit SesionAbierta(id, servicio, msg.sender, tope);
        DOLAR.safeTransferFrom(msg.sender, address(this), tope);
    }

    function _abierta(uint256 id) private view returns (Sesion storage s) {
        s = _sesiones[id];
        if (s.usuario == address(0)) revert DatosInvalidos();
        if (s.cerrada) revert SesionYaCerrada();
    }

    function _exigirLatido(uint256 id, Sesion storage s, uint64 segundos, bytes calldata firma) private view {
        // Nadie puede haber usado más tiempo del que ha pasado.
        if (segundos > block.timestamp - s.inicio) revert LatidoInvalido();
        bytes32 h = _hashTypedDataV4(keccak256(abi.encode(LATIDO, id, segundos)));
        if (ECDSA.recover(h, firma) != s.llave) revert LatidoInvalido();
    }

    function _cerrar(uint256 id, Sesion storage s, uint64 segundos) private {
        s.cerrada = true;
        s.segundos = segundos;
        address proveedor = _servicios[s.servicio].proveedor;
        uint256 cobro = costo(s.tarifaHora, segundos, s.tope);
        uint256 vuelto = s.tope - cobro;
        emit SesionCerrada(id, segundos, cobro, vuelto);
        if (cobro != 0) {
            REPUTACION.anotar(s.usuario, proveedor, Reputacion.Clase.Pago, true);
            DOLAR.safeTransfer(proveedor, cobro);
        }
        if (vuelto != 0) DOLAR.safeTransfer(s.usuario, vuelto);
    }
}
