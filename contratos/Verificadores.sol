// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.28;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";

/// @title Verificadores
/// @notice Los que miran el mundo de afuera (GitHub, una API, un archivo) y firman lo que vieron.
/// La lista y el mínimo de firmas quedan fijos al publicar el contrato: nadie los puede cambiar.
contract Verificadores is EIP712 {
    bytes32 private constant CONSTANCIA =
        keccak256("Constancia(bytes32 asunto,bytes32 evidencia,address beneficiario,uint256 vence)");

    uint256 public immutable MINIMO;
    address[] private _lista;
    mapping(address => bool) public esVerificador;

    error ConstanciaVencida();
    error FaltanFirmas();
    error FirmaAjena(address quien);
    error ListaInvalida();

    constructor(address[] memory elegidos, uint256 minimo) EIP712("Verificadores KriptoNodo", "1") {
        if (minimo == 0 || minimo > elegidos.length) revert ListaInvalida();
        for (uint256 i; i < elegidos.length; ++i) {
            if (elegidos[i] == address(0) || esVerificador[elegidos[i]]) revert ListaInvalida();
            esVerificador[elegidos[i]] = true;
        }
        _lista = elegidos;
        MINIMO = minimo;
    }

    /// @notice Revierte si no hay firmas suficientes. Deben venir ordenadas por dirección, de menor
    /// a mayor, para que nadie cuente dos veces.
    function exigir(
        bytes32 asunto,
        string calldata evidencia,
        address beneficiario,
        uint256 vence,
        bytes[] calldata firmas
    ) external view {
        if (block.timestamp > vence) revert ConstanciaVencida();
        if (firmas.length < MINIMO) revert FaltanFirmas();
        bytes32 h = _hashTypedDataV4(
            keccak256(abi.encode(CONSTANCIA, asunto, keccak256(bytes(evidencia)), beneficiario, vence))
        );
        address anterior;
        for (uint256 i; i < firmas.length; ++i) {
            address quien = ECDSA.recover(h, firmas[i]);
            if (!esVerificador[quien] || quien <= anterior) revert FirmaAjena(quien);
            anterior = quien;
        }
    }

    function lista() external view returns (address[] memory) {
        return _lista;
    }
}
