// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {Reputacion} from "./Reputacion.sol";

/// @title Vales sin señal
/// @notice Promesas de pago firmadas sin internet. Pasan de un teléfono a otro por QR, Bluetooth o
/// texto, y se cobran cuando cualquiera de los dos recupera la conexión.
/// @dev Sin red nadie puede impedir que alguien firme más de lo que tiene. Lo que hace el contrato es
/// quitarle el sentido: el dinero sale de una bolsa apartada, retirarla tarda más que la vida de un
/// vale, y firmar de más deja una deuda visible y una promesa rota en la reputación.
contract ValesSinSenal is EIP712 {
    using SafeERC20 for IERC20;

    struct Vale {
        address de;
        address para;
        uint256 monto;
        uint256 numero;
        uint64 emitido;
        uint64 vence;
        string nota;
    }

    struct Retiro {
        uint128 monto;
        uint64 desde;
    }

    bytes32 private constant VALE =
        keccak256(
            "Vale(address de,address para,uint256 monto,uint256 numero,uint64 emitido,uint64 vence,string nota)"
        );
    uint256 public constant VIDA_MAXIMA = 3 days;
    uint256 public constant ESPERA_RETIRO = 3 days;
    /// @notice Tolerancia para relojes desajustados de teléfonos sin conexión.
    uint256 public constant DESFASE = 10 minutes;

    IERC20 public immutable DOLAR;
    Reputacion public immutable REPUTACION;

    mapping(address => uint256) public bolsa;
    mapping(address => Retiro) public retiro;
    mapping(address de => mapping(uint256 numero => bool)) public usado;
    mapping(address de => mapping(address para => uint256)) public deuda;
    mapping(address de => uint256) public deudaTotal;

    event BolsaCargada(address indexed quien, uint256 monto);
    event RetiroPedido(address indexed quien, uint256 monto, uint256 desde);
    event RetiroHecho(address indexed quien, uint256 monto);
    event ValeCobrado(address indexed de, address indexed para, uint256 numero, uint256 monto, string nota);
    event ValeSinFondos(address indexed de, address indexed para, uint256 numero, uint256 falto);
    event ValeAnulado(address indexed de, uint256 numero);
    event DeudaPagada(address indexed de, address indexed para, uint256 monto);

    error ValeInvalido();
    error ValeVencido();
    error ValeUsado();
    error FirmaInvalida();
    error SinFondos(uint256 hay);
    error NoTeCorresponde();
    error TodaviaNo();

    constructor(IERC20 dolar, Reputacion reputacion) EIP712("Vales KriptoNodo", "1") {
        DOLAR = dolar;
        REPUTACION = reputacion;
    }

    function cargar(uint256 monto) external {
        bolsa[msg.sender] += monto;
        emit BolsaCargada(msg.sender, monto);
        DOLAR.safeTransferFrom(msg.sender, address(this), monto);
    }

    function pedirRetiro(uint128 monto) external {
        uint256 desde = block.timestamp + ESPERA_RETIRO;
        retiro[msg.sender] = Retiro(monto, uint64(desde));
        emit RetiroPedido(msg.sender, monto, desde);
    }

    function retirar() external {
        Retiro memory r = retiro[msg.sender];
        if (r.desde == 0 || block.timestamp < r.desde) revert TodaviaNo();
        delete retiro[msg.sender];
        // Si entretanto se cobraron vales, sale lo que quede.
        uint256 monto = r.monto < bolsa[msg.sender] ? r.monto : bolsa[msg.sender];
        bolsa[msg.sender] -= monto;
        emit RetiroHecho(msg.sender, monto);
        DOLAR.safeTransfer(msg.sender, monto);
    }

    /// @notice Cobra un vale completo. Lo puede enviar cualquiera; el dinero llega siempre a `para`.
    function cobrar(Vale calldata v, bytes calldata firma) external {
        _validar(v, firma);
        if (bolsa[v.de] < v.monto) revert SinFondos(bolsa[v.de]);
        usado[v.de][v.numero] = true;
        bolsa[v.de] -= v.monto;
        emit ValeCobrado(v.de, v.para, v.numero, v.monto, v.nota);
        REPUTACION.anotar(v.de, v.para, Reputacion.Clase.Pago, true);
        DOLAR.safeTransfer(v.para, v.monto);
    }

    /// @notice Si la bolsa no alcanza, quien recibe puede cobrar lo que haya. El resto queda como deuda
    /// pública y cuenta como promesa rota. Solo lo decide quien recibe.
    function cobrarLoQueHaya(Vale calldata v, bytes calldata firma) external {
        if (msg.sender != v.para) revert NoTeCorresponde();
        _validar(v, firma);
        uint256 hay = bolsa[v.de];
        if (hay >= v.monto) revert ValeInvalido();
        usado[v.de][v.numero] = true;
        bolsa[v.de] = 0;
        uint256 falta = v.monto - hay;
        deuda[v.de][v.para] += falta;
        deudaTotal[v.de] += falta;
        if (hay != 0) emit ValeCobrado(v.de, v.para, v.numero, hay, v.nota);
        emit ValeSinFondos(v.de, v.para, v.numero, falta);
        REPUTACION.anotar(v.de, v.para, Reputacion.Clase.Pago, false);
        if (hay != 0) DOLAR.safeTransfer(v.para, hay);
    }

    /// @notice Quien recibió un vale puede romperlo. Quien lo firmó, no.
    function anular(Vale calldata v, bytes calldata firma) external {
        if (msg.sender != v.para) revert NoTeCorresponde();
        _validar(v, firma);
        usado[v.de][v.numero] = true;
        emit ValeAnulado(v.de, v.numero);
    }

    function pagarDeuda(address para, uint256 monto) external {
        uint256 debe = deuda[msg.sender][para];
        if (monto > debe) monto = debe;
        deuda[msg.sender][para] = debe - monto;
        deudaTotal[msg.sender] -= monto;
        emit DeudaPagada(msg.sender, para, monto);
        DOLAR.safeTransferFrom(msg.sender, para, monto);
    }

    function huella(Vale calldata v) public view returns (bytes32) {
        return
            _hashTypedDataV4(
                keccak256(
                    abi.encode(
                        VALE,
                        v.de,
                        v.para,
                        v.monto,
                        v.numero,
                        v.emitido,
                        v.vence,
                        keccak256(bytes(v.nota))
                    )
                )
            );
    }

    function _validar(Vale calldata v, bytes calldata firma) private view {
        if (
            v.monto == 0 ||
            v.para == address(0) ||
            v.para == v.de ||
            v.vence < v.emitido ||
            v.vence - v.emitido > VIDA_MAXIMA ||
            v.emitido > block.timestamp + DESFASE ||
            bytes(v.nota).length > 80
        ) revert ValeInvalido();
        if (block.timestamp > v.vence) revert ValeVencido();
        if (usado[v.de][v.numero]) revert ValeUsado();
        if (!SignatureChecker.isValidSignatureNow(v.de, huella(v), firma)) revert FirmaInvalida();
    }
}
