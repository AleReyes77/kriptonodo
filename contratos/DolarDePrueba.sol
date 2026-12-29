// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";

/// @title Dólar de prueba
/// @notice Ocupa el lugar de USDC en las redes de prueba. No vale nada y cualquiera puede pedirlo.
contract DolarDePrueba is ERC20, ERC20Permit {
    uint256 public constant RACION = 1_000e6;
    uint256 public constant ESPERA = 1 hours;

    mapping(address => uint256) public proximaRacion;

    error TodaviaNo(uint256 disponibleDesde);

    constructor() ERC20(unicode"Dólar de prueba", "USDp") ERC20Permit(unicode"Dólar de prueba") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    /// @notice Entrega una ración a `quien`, una vez por hora.
    function pedir(address quien) external {
        if (block.timestamp < proximaRacion[quien]) revert TodaviaNo(proximaRacion[quien]);
        proximaRacion[quien] = block.timestamp + ESPERA;
        _mint(quien, RACION);
    }
}
