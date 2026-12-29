// SPDX-License-Identifier: AGPL-3.0-or-later
pragma solidity ^0.8.28;

/// @title Sello de sitios
/// @notice Registro público de qué direcciones web y qué versión del código son las originales.
/// Una CuentaKriptoNodo consulta este registro en cada firma: si la firma nació en otra dirección,
/// o con un código que no es el publicado, se rechaza dentro del contrato.
contract SelloDeSitios {
    struct Sitio {
        address dueno;
        bool detenido;
        uint64 version;
        uint64 publicado;
        uint64 anteriorHasta;
        bytes32 raiz;
        bytes32 raizAnterior;
        string nombre;
        string cid;
    }

    enum Resultado {
        Original,
        OrigenDesconocido,
        CodigoDesconocido,
        Detenido
    }

    uint256 public constant GRACIA_MAXIMA = 30 days;

    uint256 public total;
    mapping(uint256 id => Sitio) private _sitios;
    mapping(uint256 id => string[]) private _origenes;
    mapping(uint256 id => mapping(bytes32 origen => bool)) public origenPermitido;

    event SitioRegistrado(uint256 indexed id, address indexed dueno, string nombre);
    event VersionPublicada(uint256 indexed id, uint64 version, bytes32 raiz, string cid);
    event OrigenCambiado(uint256 indexed id, string origen, bool permitido);
    event SitioDetenido(uint256 indexed id, bool detenido);

    error NoEsTuSitio();
    error RaizVacia();
    error GraciaExcesiva();

    modifier soloDueno(uint256 id) {
        if (_sitios[id].dueno != msg.sender) revert NoEsTuSitio();
        _;
    }

    /// @param raiz Huella (SHA-256) del manifiesto con la huella de cada archivo del sitio.
    /// @param cid Dirección del sitio en IPFS. Puede ir vacía si todavía no se ha subido.
    function registrar(
        string calldata nombre,
        bytes32 raiz,
        string calldata cid,
        string[] calldata origenes
    ) external returns (uint256 id) {
        if (raiz == bytes32(0)) revert RaizVacia();
        id = ++total;
        Sitio storage s = _sitios[id];
        s.dueno = msg.sender;
        s.nombre = nombre;
        s.raiz = raiz;
        s.cid = cid;
        s.version = 1;
        s.publicado = uint64(block.timestamp);
        emit SitioRegistrado(id, msg.sender, nombre);
        emit VersionPublicada(id, 1, raiz, cid);
        for (uint256 i; i < origenes.length; ++i) _permitir(id, origenes[i]);
    }

    /// @param gracia Segundos durante los que la versión anterior sigue valiendo, para no cortar a
    /// quien tiene la página abierta. Con 0 deja de valer en el acto (código comprometido).
    function publicar(uint256 id, bytes32 raiz, string calldata cid, uint256 gracia) external soloDueno(id) {
        if (raiz == bytes32(0)) revert RaizVacia();
        if (gracia > GRACIA_MAXIMA) revert GraciaExcesiva();
        Sitio storage s = _sitios[id];
        s.raizAnterior = s.raiz;
        s.anteriorHasta = uint64(block.timestamp + gracia);
        s.raiz = raiz;
        s.cid = cid;
        s.publicado = uint64(block.timestamp);
        emit VersionPublicada(id, ++s.version, raiz, cid);
    }

    function permitirOrigen(uint256 id, string calldata origen) external soloDueno(id) {
        _permitir(id, origen);
    }

    function quitarOrigen(uint256 id, string calldata origen) external soloDueno(id) {
        bytes32 h = keccak256(bytes(origen));
        if (!origenPermitido[id][h]) return;
        origenPermitido[id][h] = false;
        string[] storage lista = _origenes[id];
        for (uint256 i; i < lista.length; ++i) {
            if (keccak256(bytes(lista[i])) == h) {
                lista[i] = lista[lista.length - 1];
                lista.pop();
                break;
            }
        }
        emit OrigenCambiado(id, origen, false);
    }

    /// @notice Freno de emergencia: ninguna firma del sitio vale mientras esté detenido.
    function detener(uint256 id, bool detenido) external soloDueno(id) {
        _sitios[id].detenido = detenido;
        emit SitioDetenido(id, detenido);
    }

    function revisar(uint256 id, bytes32 origen, bytes32 raiz) external view returns (Resultado) {
        Sitio storage s = _sitios[id];
        if (s.detenido) return Resultado.Detenido;
        if (!origenPermitido[id][origen]) return Resultado.OrigenDesconocido;
        if (raiz == s.raiz) return Resultado.Original;
        if (raiz != bytes32(0) && raiz == s.raizAnterior && block.timestamp < s.anteriorHasta) {
            return Resultado.Original;
        }
        return Resultado.CodigoDesconocido;
    }

    function ver(uint256 id) external view returns (Sitio memory sitio, string[] memory origenes) {
        return (_sitios[id], _origenes[id]);
    }

    function _permitir(uint256 id, string calldata origen) private {
        bytes32 h = keccak256(bytes(origen));
        if (origenPermitido[id][h]) return;
        origenPermitido[id][h] = true;
        _origenes[id].push(origen);
        emit OrigenCambiado(id, origen, true);
    }
}
