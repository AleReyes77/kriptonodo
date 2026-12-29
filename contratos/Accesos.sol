// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.28;

import {ISemaphore} from "@semaphore-protocol/contracts/interfaces/ISemaphore.sol";
import {Reputacion} from "./Reputacion.sol";

/// @title Accesos por reputación
/// @notice Contenido y herramientas que se abren demostrando reputación, sin tarjeta ni documentos. Quien
/// entra recibe un pase con fecha de vencimiento, y quien publica nunca sabe cuál miembro del grupo fue.
contract Accesos {
    struct Recurso {
        address publica;
        uint32 dura;
        uint8 nivel;
        bool activo;
        /// Huella SHA-256 de lo que se entrega: quien lo recibe puede comprobar que no lo cambiaron.
        bytes32 contenido;
        string nombre;
        string detalle;
    }

    uint256 public constant DURACION_MINIMA = 1 hours;
    uint256 public constant DURACION_MAXIMA = 365 days;

    Reputacion public immutable REPUTACION;

    uint256 public total;
    mapping(uint256 => Recurso) private _recursos;
    mapping(uint256 id => mapping(address => uint256)) public hasta;

    event RecursoPublicado(uint256 indexed id, address indexed publica, string nombre, uint8 nivel);
    event RecursoCambiado(uint256 indexed id, bool activo, bytes32 contenido);
    event PaseEntregado(uint256 indexed id, address indexed quien, uint256 hasta);

    error DatosInvalidos();
    error NoTeCorresponde();
    error RecursoEnPausa();

    constructor(Reputacion reputacion) {
        REPUTACION = reputacion;
    }

    function publicar(
        uint8 nivel,
        uint32 dura,
        bytes32 contenido,
        string calldata nombre,
        string calldata detalle
    ) external returns (uint256 id) {
        if (
            nivel > REPUTACION.CONSTRUCTOR() ||
            dura < DURACION_MINIMA ||
            dura > DURACION_MAXIMA ||
            contenido == 0 ||
            bytes(nombre).length == 0 ||
            bytes(nombre).length > 80 ||
            bytes(detalle).length > 400
        ) revert DatosInvalidos();
        id = ++total;
        _recursos[id] = Recurso(msg.sender, dura, nivel, true, contenido, nombre, detalle);
        emit RecursoPublicado(id, msg.sender, nombre, nivel);
    }

    /// @notice Quien publicó puede actualizar el contenido o dejar de dar pases. Los ya dados siguen valiendo.
    function cambiar(uint256 id, bool activo, bytes32 contenido) external {
        Recurso storage r = _recursos[id];
        if (msg.sender != r.publica) revert NoTeCorresponde();
        if (contenido == 0) revert DatosInvalidos();
        r.activo = activo;
        r.contenido = contenido;
        emit RecursoCambiado(id, activo, contenido);
    }

    function entrar(uint256 id, ISemaphore.SemaphoreProof calldata prueba) external {
        Recurso storage r = _recursos[id];
        if (!r.activo) revert RecursoEnPausa();
        uint256 fin = block.timestamp + r.dura;
        hasta[id][msg.sender] = fin;
        emit PaseEntregado(id, msg.sender, fin);
        REPUTACION.comprobar(r.nivel, alcanceDe(id), msg.sender, prueba);
    }

    /// @notice Cambia con cada periodo: una reputación saca un pase por periodo, no uno por cada amigo.
    function alcanceDe(uint256 id) public view returns (uint256) {
        uint256 dura = _recursos[id].dura;
        if (dura == 0) revert DatosInvalidos();
        return uint256(keccak256(abi.encode(address(this), id, block.timestamp / dura))) >> 8;
    }

    function puede(uint256 id, address quien) external view returns (bool) {
        return hasta[id][quien] > block.timestamp || (quien != address(0) && _recursos[id].publica == quien);
    }

    function ver(uint256 id) external view returns (Recurso memory) {
        return _recursos[id];
    }
}
