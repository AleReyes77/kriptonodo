// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Reputacion} from "./Reputacion.sol";
import {Verificadores} from "./Verificadores.sol";

/// @title Recompensas por código abierto
/// @notice Dinero puesto sobre un error concreto. Cobra quien envíe el primer Pull Request que lo
/// resuelva y quede fusionado. Cualquiera puede sumar a la recompensa de otro.
contract Recompensas {
    using SafeERC20 for IERC20;

    struct Recompensa {
        address creador;
        uint64 numero;
        uint64 vence;
        address ganador;
        uint256 fondo;
        string repositorio;
        string titulo;
    }

    uint256 public constant PLAZO_MAXIMO = 365 days;
    uint256 public constant MARGEN = 1 hours;

    IERC20 public immutable DOLAR;
    Reputacion public immutable REPUTACION;
    Verificadores public immutable VERIFICADORES;

    uint256 public total;
    mapping(uint256 => Recompensa) private _recompensas;
    mapping(uint256 => mapping(address => uint256)) public aporteDe;

    event RecompensaCreada(uint256 indexed id, address indexed creador, string repositorio, uint64 numero);
    event RecompensaSumada(uint256 indexed id, address indexed quien, uint256 monto);
    event RecompensaPagada(uint256 indexed id, address indexed ganador, uint256 monto, string evidencia);
    event AporteDevuelto(uint256 indexed id, address indexed quien, uint256 monto);

    error DatosInvalidos();
    error YaTermino();
    error TodaviaNo();

    constructor(IERC20 dolar, Reputacion reputacion, Verificadores verificadores) {
        DOLAR = dolar;
        REPUTACION = reputacion;
        VERIFICADORES = verificadores;
    }

    function crear(
        string calldata repositorio,
        uint64 numero,
        string calldata titulo,
        uint64 vence,
        uint256 monto
    ) external returns (uint256 id) {
        if (
            bytes(repositorio).length < 3 ||
            bytes(repositorio).length > 140 ||
            numero == 0 ||
            bytes(titulo).length == 0 ||
            bytes(titulo).length > 140 ||
            vence <= block.timestamp ||
            vence > block.timestamp + PLAZO_MAXIMO
        ) revert DatosInvalidos();
        id = ++total;
        _recompensas[id] = Recompensa(msg.sender, numero, vence, address(0), 0, repositorio, titulo);
        emit RecompensaCreada(id, msg.sender, repositorio, numero);
        _sumar(id, monto);
    }

    function sumar(uint256 id, uint256 monto) external {
        Recompensa storage r = _recompensas[id];
        if (r.creador == address(0)) revert DatosInvalidos();
        if (r.ganador != address(0) || block.timestamp > r.vence) revert YaTermino();
        _sumar(id, monto);
    }

    function pagar(
        uint256 id,
        address ganador,
        string calldata evidencia,
        uint256 vence,
        bytes[] calldata firmas
    ) external {
        Recompensa storage r = _recompensas[id];
        if (r.creador == address(0) || ganador == address(0)) revert DatosInvalidos();
        if (r.ganador != address(0) || r.fondo == 0 || block.timestamp > r.vence + MARGEN) revert YaTermino();
        VERIFICADORES.exigir(asuntoDe(id), evidencia, ganador, vence, firmas);
        r.ganador = ganador;
        emit RecompensaPagada(id, ganador, r.fondo, evidencia);
        REPUTACION.anotar(ganador, r.creador, Reputacion.Clase.Codigo, true);
        REPUTACION.anotar(r.creador, ganador, Reputacion.Clase.Pago, true);
        DOLAR.safeTransfer(ganador, r.fondo);
    }

    /// @notice Si vence sin solución, cada quien recupera lo que puso.
    function recuperar(uint256 id) external {
        Recompensa storage r = _recompensas[id];
        if (r.ganador != address(0)) revert YaTermino();
        if (block.timestamp <= r.vence + MARGEN) revert TodaviaNo();
        uint256 monto = aporteDe[id][msg.sender];
        if (monto == 0) revert DatosInvalidos();
        aporteDe[id][msg.sender] = 0;
        r.fondo -= monto;
        emit AporteDevuelto(id, msg.sender, monto);
        DOLAR.safeTransfer(msg.sender, monto);
    }

    function asuntoDe(uint256 id) public view returns (bytes32) {
        return keccak256(abi.encode(address(this), id));
    }

    function ver(uint256 id) external view returns (Recompensa memory) {
        return _recompensas[id];
    }

    function _sumar(uint256 id, uint256 monto) private {
        if (monto == 0) revert DatosInvalidos();
        _recompensas[id].fondo += monto;
        aporteDe[id][msg.sender] += monto;
        emit RecompensaSumada(id, msg.sender, monto);
        DOLAR.safeTransferFrom(msg.sender, address(this), monto);
    }
}
