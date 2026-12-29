// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Reputacion} from "./Reputacion.sol";
import {Verificadores} from "./Verificadores.sol";

/// @title Tratos con entregas verificadas
/// @notice El cliente deposita todo al inicio. Cada tramo se libera cuando ocurre algo
/// comprobable: un Pull Request, una API que responde, un archivo cifrado entregado o el visto bueno
/// del cliente. Los verificadores solo pueden soltar el dinero hacia el trabajador acordado.
contract Tratos {
    using SafeERC20 for IERC20;

    enum Condicion {
        VistoBueno,
        PullRequest,
        Api,
        Archivo
    }

    enum EstadoTramo {
        Amarrado,
        Pagado,
        Devuelto
    }

    enum EstadoTrato {
        Propuesto,
        Activo,
        Terminado,
        Cancelado
    }

    struct Tramo {
        uint128 monto;
        Condicion condicion;
        EstadoTramo estado;
        string detalle;
        bytes32 archivo;
        bytes32 candado;
        bytes32 llave;
    }

    struct TramoNuevo {
        uint128 monto;
        Condicion condicion;
        string detalle;
    }

    struct Trato {
        address cliente;
        address trabajador;
        uint64 creado;
        uint64 plazo;
        EstadoTrato estado;
        uint8 pendientes;
        string titulo;
    }

    uint256 public constant MAX_TRAMOS = 12;
    uint256 public constant PLAZO_MAXIMO = 730 days;
    /// @notice Margen tras el plazo para que llegue la verificación de algo entregado a última hora.
    uint256 public constant MARGEN = 1 hours;

    IERC20 public immutable DOLAR;
    Reputacion public immutable REPUTACION;
    Verificadores public immutable VERIFICADORES;

    uint256 public total;
    mapping(uint256 id => Trato) private _tratos;
    mapping(uint256 id => Tramo[]) private _tramos;

    event TratoPropuesto(uint256 indexed id, address indexed cliente, address indexed trabajador, uint256 monto);
    event TratoAceptado(uint256 indexed id);
    event TratoCancelado(uint256 indexed id);
    event ArchivoDepositado(uint256 indexed id, uint256 indexed tramo, bytes32 archivo, bytes32 candado);
    event TramoPagado(uint256 indexed id, uint256 indexed tramo, uint256 monto, string evidencia);
    event LlaveEntregada(uint256 indexed id, uint256 indexed tramo, bytes32 llave);
    event TramoDevuelto(uint256 indexed id, uint256 indexed tramo, uint256 monto);

    error DatosInvalidos();
    error NoTeCorresponde();
    error EstadoIncorrecto();
    error TodaviaEnPlazo();
    error LlaveIncorrecta();

    constructor(IERC20 dolar, Reputacion reputacion, Verificadores verificadores) {
        DOLAR = dolar;
        REPUTACION = reputacion;
        VERIFICADORES = verificadores;
    }

    function proponer(
        address trabajador,
        string calldata titulo,
        uint64 plazo,
        TramoNuevo[] calldata tramos
    ) external returns (uint256 id) {
        uint256 n = tramos.length;
        if (
            trabajador == address(0) ||
            trabajador == msg.sender ||
            n == 0 ||
            n > MAX_TRAMOS ||
            bytes(titulo).length == 0 ||
            bytes(titulo).length > 120 ||
            plazo <= block.timestamp ||
            plazo > block.timestamp + PLAZO_MAXIMO
        ) revert DatosInvalidos();

        id = ++total;
        _tratos[id] = Trato({
            cliente: msg.sender,
            trabajador: trabajador,
            creado: uint64(block.timestamp),
            plazo: plazo,
            estado: EstadoTrato.Propuesto,
            pendientes: uint8(n),
            titulo: titulo
        });

        uint256 suma;
        for (uint256 i; i < n; ++i) {
            if (tramos[i].monto == 0 || bytes(tramos[i].detalle).length > 600) revert DatosInvalidos();
            suma += tramos[i].monto;
            Tramo storage t = _tramos[id].push();
            t.monto = tramos[i].monto;
            t.condicion = tramos[i].condicion;
            t.detalle = tramos[i].detalle;
        }
        emit TratoPropuesto(id, msg.sender, trabajador, suma);
        DOLAR.safeTransferFrom(msg.sender, address(this), suma);
    }

    function aceptar(uint256 id) external {
        Trato storage t = _tratos[id];
        if (msg.sender != t.trabajador) revert NoTeCorresponde();
        if (t.estado != EstadoTrato.Propuesto || block.timestamp > t.plazo) revert EstadoIncorrecto();
        t.estado = EstadoTrato.Activo;
        emit TratoAceptado(id);
    }

    /// @notice Antes de aceptarse lo puede deshacer cualquiera de los dos. Después, solo el trabajador
    /// puede renunciar a lo que falta; el cliente no puede arrepentirse a mitad del trabajo.
    function cancelar(uint256 id) external {
        Trato storage t = _tratos[id];
        bool propuesto = t.estado == EstadoTrato.Propuesto;
        if (!propuesto && t.estado != EstadoTrato.Activo) revert EstadoIncorrecto();
        if (msg.sender != t.trabajador && !(propuesto && msg.sender == t.cliente)) revert NoTeCorresponde();
        t.estado = EstadoTrato.Cancelado;
        emit TratoCancelado(id);
        _devolverPendientes(id, t);
    }

    /// @notice El cliente da por bueno un tramo, sea cual sea su condición.
    function aprobar(uint256 id, uint256 tramo) external {
        if (msg.sender != _tratos[id].cliente) revert NoTeCorresponde();
        _pagar(id, tramo, "visto bueno del cliente", false);
    }

    /// @notice Suelta un tramo con la constancia de los verificadores. La puede enviar cualquiera.
    function soltar(
        uint256 id,
        uint256 tramo,
        string calldata evidencia,
        uint256 vence,
        bytes[] calldata firmas
    ) external {
        Tramo storage p = _tramo(id, tramo);
        if (p.condicion != Condicion.PullRequest && p.condicion != Condicion.Api) revert EstadoIncorrecto();
        VERIFICADORES.exigir(asuntoDe(id, tramo), evidencia, _tratos[id].trabajador, vence, firmas);
        _pagar(id, tramo, evidencia, p.condicion == Condicion.PullRequest);
    }

    /// @param archivo Huella SHA-256 del archivo ya cifrado.
    /// @param candado keccak256 de la llave que lo abre. La llave no se revela todavía.
    function depositarArchivo(uint256 id, uint256 tramo, bytes32 archivo, bytes32 candado) external {
        Trato storage t = _tratos[id];
        Tramo storage p = _tramo(id, tramo);
        if (msg.sender != t.trabajador) revert NoTeCorresponde();
        if (t.estado != EstadoTrato.Activo || p.condicion != Condicion.Archivo || p.estado != EstadoTramo.Amarrado) {
            revert EstadoIncorrecto();
        }
        if (archivo == 0 || candado == 0) revert DatosInvalidos();
        p.archivo = archivo;
        p.candado = candado;
        emit ArchivoDepositado(id, tramo, archivo, candado);
    }

    /// @notice Llave por dinero en un solo paso: el trabajador revela la llave y cobra, o no pasa nada.
    /// Los verificadores certifican que el cliente ya puede descargar el archivo cifrado.
    function entregarLlave(
        uint256 id,
        uint256 tramo,
        bytes32 llave,
        string calldata evidencia,
        uint256 vence,
        bytes[] calldata firmas
    ) external {
        Tramo storage p = _tramo(id, tramo);
        if (msg.sender != _tratos[id].trabajador) revert NoTeCorresponde();
        if (p.candado == 0 || keccak256(abi.encodePacked(llave)) != p.candado) revert LlaveIncorrecta();
        VERIFICADORES.exigir(asuntoDe(id, tramo), evidencia, msg.sender, vence, firmas);
        p.llave = llave;
        emit LlaveEntregada(id, tramo, llave);
        _pagar(id, tramo, evidencia, false);
    }

    /// @notice Pasado el plazo, el cliente recupera lo que no se entregó.
    function recuperar(uint256 id) external {
        Trato storage t = _tratos[id];
        if (msg.sender != t.cliente) revert NoTeCorresponde();
        if (t.estado != EstadoTrato.Activo) revert EstadoIncorrecto();
        if (block.timestamp <= t.plazo + MARGEN) revert TodaviaEnPlazo();
        t.estado = EstadoTrato.Terminado;
        REPUTACION.anotar(t.trabajador, t.cliente, Reputacion.Clase.Entrega, false);
        _devolverPendientes(id, t);
    }

    /// @notice Lo que firman los verificadores. Incluye la huella del archivo, así una constancia de un
    /// archivo no sirve para otro.
    function asuntoDe(uint256 id, uint256 tramo) public view returns (bytes32) {
        return keccak256(abi.encode(address(this), id, tramo, _tramos[id][tramo].archivo));
    }

    function ver(uint256 id) external view returns (Trato memory trato, Tramo[] memory tramos) {
        return (_tratos[id], _tramos[id]);
    }

    function _tramo(uint256 id, uint256 tramo) private view returns (Tramo storage) {
        if (tramo >= _tramos[id].length) revert DatosInvalidos();
        return _tramos[id][tramo];
    }

    function _pagar(uint256 id, uint256 tramo, string memory evidencia, bool esCodigo) private {
        Trato storage t = _tratos[id];
        Tramo storage p = _tramo(id, tramo);
        if (t.estado != EstadoTrato.Activo || p.estado != EstadoTramo.Amarrado) revert EstadoIncorrecto();
        p.estado = EstadoTramo.Pagado;
        if (--t.pendientes == 0) t.estado = EstadoTrato.Terminado;
        emit TramoPagado(id, tramo, p.monto, evidencia);
        REPUTACION.anotar(t.cliente, t.trabajador, Reputacion.Clase.Pago, true);
        REPUTACION.anotar(
            t.trabajador,
            t.cliente,
            esCodigo ? Reputacion.Clase.Codigo : Reputacion.Clase.Entrega,
            true
        );
        DOLAR.safeTransfer(t.trabajador, p.monto);
    }

    function _devolverPendientes(uint256 id, Trato storage t) private {
        uint256 suma;
        Tramo[] storage tramos = _tramos[id];
        for (uint256 i; i < tramos.length; ++i) {
            if (tramos[i].estado != EstadoTramo.Amarrado) continue;
            tramos[i].estado = EstadoTramo.Devuelto;
            suma += tramos[i].monto;
            emit TramoDevuelto(id, i, tramos[i].monto);
        }
        t.pendientes = 0;
        if (suma != 0) DOLAR.safeTransfer(t.cliente, suma);
    }
}
