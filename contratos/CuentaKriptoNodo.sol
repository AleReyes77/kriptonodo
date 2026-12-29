// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.28;

import {IERC1271} from "@openzeppelin/contracts/interfaces/IERC1271.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {WebAuthn} from "@openzeppelin/contracts/utils/cryptography/WebAuthn.sol";
import {SelloDeSitios} from "./SelloDeSitios.sol";

/// @title Cuenta KriptoNodo
/// @notice Una cuenta que se maneja con la llave del dispositivo (huella, rostro o PIN) en lugar de
/// una frase secreta. El navegador escribe dentro de lo firmado la dirección web donde ocurrió la
/// firma; esta cuenta la lee y solo obedece si esa dirección y ese código están en SelloDeSitios.
contract CuentaKriptoNodo is IERC1271, EIP712 {
    struct Llamada {
        address destino;
        uint256 valor;
        bytes datos;
    }

    struct Firma {
        bytes32 qx;
        bytes32 qy;
        bytes32 raiz;
        WebAuthn.WebAuthnAuth auth;
    }

    enum Motivo {
        Valida,
        OrigenDesconocido,
        CodigoDesconocido,
        SitioDetenido,
        LlaveDesconocida,
        FormatoInvalido,
        FirmaInvalida
    }

    bytes32 private constant ORDEN = keccak256("Orden(bytes32 llamadas,uint256 nonce,uint256 plazo)");
    bytes32 private constant MENSAJE = keccak256("Mensaje(bytes32 contenido)");

    // clientDataJSON empieza siempre igual, según el orden fijo que define WebAuthn:
    // {"type":"webauthn.get","challenge":"<43 letras>","origin":"<origen>",...
    uint256 private constant INICIO_TIPO = 1;
    uint256 private constant INICIO_RETO = 23;
    uint256 private constant INICIO_ORIGEN = 91;

    SelloDeSitios public immutable SELLO;

    uint256 public nonce;
    mapping(bytes32 llave => bool) private _agregadas;
    mapping(bytes32 llave => bool) private _quitadas;
    uint256 public llavesActivas;
    bool private _iniciada;

    event OrdenCumplida(uint256 indexed nonce);
    event LlaveAgregada(bytes32 qx, bytes32 qy);
    event LlaveQuitada(bytes32 qx, bytes32 qy);

    error FirmaRechazada(Motivo motivo);
    error OrdenVencida();
    error SoloLaCuenta();
    error UltimaLlave();
    error YaIniciada();

    constructor(SelloDeSitios sello) EIP712("Cuenta KriptoNodo", "1") {
        SELLO = sello;
        _iniciada = true;
    }

    receive() external payable {}

    function iniciar() external {
        if (_iniciada) revert YaIniciada();
        _iniciada = true;
        llavesActivas = 1;
    }

    /// @notice Cumple una lista de llamadas, todas o ninguna. Cualquiera puede enviarla y pagar la red.
    function ejecutar(Llamada[] calldata llamadas, uint256 plazo, bytes calldata firma) external {
        if (block.timestamp > plazo) revert OrdenVencida();
        uint256 n = nonce++;
        Motivo motivo = _revisar(_huellaOrden(llamadas, n, plazo), abi.decode(firma, (Firma)));
        if (motivo != Motivo.Valida) revert FirmaRechazada(motivo);
        for (uint256 i; i < llamadas.length; ++i) {
            (bool bien, bytes memory vuelta) = llamadas[i].destino.call{value: llamadas[i].valor}(llamadas[i].datos);
            if (!bien) {
                assembly ("memory-safe") {
                    revert(add(vuelta, 0x20), mload(vuelta))
                }
            }
        }
        emit OrdenCumplida(n);
    }

    function agregarLlave(bytes32 qx, bytes32 qy) external {
        if (msg.sender != address(this)) revert SoloLaCuenta();
        if (esLlave(qx, qy)) return;
        bytes32 h = keccak256(abi.encode(qx, qy));
        _agregadas[h] = true;
        _quitadas[h] = false;
        ++llavesActivas;
        emit LlaveAgregada(qx, qy);
    }

    function quitarLlave(bytes32 qx, bytes32 qy) external {
        if (msg.sender != address(this)) revert SoloLaCuenta();
        if (!esLlave(qx, qy)) return;
        if (llavesActivas == 1) revert UltimaLlave();
        bytes32 h = keccak256(abi.encode(qx, qy));
        _agregadas[h] = false;
        _quitadas[h] = true;
        --llavesActivas;
        emit LlaveQuitada(qx, qy);
    }

    function esLlave(bytes32 qx, bytes32 qy) public view returns (bool) {
        bytes32 h = keccak256(abi.encode(qx, qy));
        if (_agregadas[h]) return true;
        (bytes32 ox, bytes32 oy, ) = original();
        return ox == qx && oy == qy && !_quitadas[h];
    }

    /// @notice Llave con la que nació la cuenta y sitio al que pertenece.
    function original() public view returns (bytes32 qx, bytes32 qy, uint256 sitio) {
        return abi.decode(Clones.fetchCloneArgs(address(this)), (bytes32, bytes32, uint256));
    }

    function isValidSignature(bytes32 contenido, bytes calldata firma) external view returns (bytes4) {
        return
            revisarFirma(contenido, firma) == Motivo.Valida ? IERC1271.isValidSignature.selector : bytes4(0xffffffff);
    }

    /// @notice Lo mismo que isValidSignature, pero dice por qué se rechaza.
    function revisarFirma(bytes32 contenido, bytes calldata firma) public view returns (Motivo) {
        return _revisar(_hashTypedDataV4(keccak256(abi.encode(MENSAJE, contenido))), abi.decode(firma, (Firma)));
    }

    function huellaOrden(Llamada[] calldata llamadas, uint256 n, uint256 plazo) external view returns (bytes32) {
        return _huellaOrden(llamadas, n, plazo);
    }

    function _huellaOrden(Llamada[] calldata llamadas, uint256 n, uint256 plazo) private view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(ORDEN, keccak256(abi.encode(llamadas)), n, plazo)));
    }

    function _revisar(bytes32 huella, Firma memory f) private view returns (Motivo) {
        if (!esLlave(f.qx, f.qy)) return Motivo.LlaveDesconocida;
        if (f.auth.typeIndex != INICIO_TIPO || f.auth.challengeIndex != INICIO_RETO) return Motivo.FormatoInvalido;

        (bool legible, bytes32 origen) = _leerOrigen(bytes(f.auth.clientDataJSON));
        if (!legible) return Motivo.FormatoInvalido;

        (, , uint256 sitio) = original();
        SelloDeSitios.Resultado r = SELLO.revisar(sitio, origen, f.raiz);
        if (r == SelloDeSitios.Resultado.Detenido) return Motivo.SitioDetenido;
        if (r == SelloDeSitios.Resultado.OrigenDesconocido) return Motivo.OrigenDesconocido;
        if (r == SelloDeSitios.Resultado.CodigoDesconocido) return Motivo.CodigoDesconocido;

        // La raíz del código va dentro del reto: no se puede cambiar después de firmar.
        bytes memory reto = abi.encodePacked(keccak256(abi.encodePacked(huella, f.raiz)));
        return WebAuthn.verify(reto, f.auth, f.qx, f.qy, false) ? Motivo.Valida : Motivo.FirmaInvalida;
    }

    /// @dev Lee el origen de su posición fija y rechaza firmas hechas dentro de un marco ajeno.
    function _leerOrigen(bytes memory json) private pure returns (bool, bytes32) {
        if (json.length <= INICIO_ORIGEN || json[0] != "{") return (false, 0);
        bytes memory marca = '","origin":"';
        for (uint256 i; i < marca.length; ++i) {
            if (json[INICIO_ORIGEN - marca.length + i] != marca[i]) return (false, 0);
        }
        uint256 fin = INICIO_ORIGEN;
        while (fin < json.length && json[fin] != '"') ++fin;
        if (fin == json.length) return (false, 0);

        bytes memory ajeno = '","crossOrigin":true';
        if (json.length >= fin + ajeno.length) {
            bool igual = true;
            for (uint256 i; i < ajeno.length && igual; ++i) igual = json[fin + i] == ajeno[i];
            if (igual) return (false, 0);
        }

        bytes32 h;
        uint256 largo = fin - INICIO_ORIGEN;
        assembly ("memory-safe") {
            h := keccak256(add(add(json, 0x20), INICIO_ORIGEN), largo)
        }
        return (true, h);
    }
}

/// @title Fábrica de cuentas
/// @notice La dirección de una cuenta depende solo de su llave y su sitio: se conoce antes de crearla.
contract FabricaDeCuentas {
    address public immutable MODELO;

    event CuentaCreada(address indexed cuenta, uint256 indexed sitio, bytes32 qx, bytes32 qy);

    constructor(SelloDeSitios sello) {
        MODELO = address(new CuentaKriptoNodo(sello));
    }

    function crear(bytes32 qx, bytes32 qy, uint256 sitio) external returns (address cuenta) {
        cuenta = direccion(qx, qy, sitio);
        if (cuenta.code.length != 0) return cuenta;
        Clones.cloneDeterministicWithImmutableArgs(MODELO, abi.encode(qx, qy, sitio), bytes32(0));
        CuentaKriptoNodo(payable(cuenta)).iniciar();
        emit CuentaCreada(cuenta, sitio, qx, qy);
    }

    function direccion(bytes32 qx, bytes32 qy, uint256 sitio) public view returns (address) {
        return Clones.predictDeterministicAddressWithImmutableArgs(MODELO, abi.encode(qx, qy, sitio), bytes32(0));
    }
}
