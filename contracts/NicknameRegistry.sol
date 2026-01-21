// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * @title NicknameRegistry - Atomic nickname registration
 */
contract NicknameRegistry {
    // Storage
    mapping(string => address) public nicknameToOwner;
    mapping(address => string) private _ownerToNickname;

    // Factory management
    address public factory;

    // Events
    event NicknameRegistered(string indexed nickname, address indexed owner);
    event NicknameUpdated(string indexed oldNickname, string indexed newNickname, address owner);
    event FactoryUpdated(address indexed oldFactory, address indexed newFactory);

    // Modifiers
    modifier onlyFactory() {
        require(msg.sender == factory, "Only factory");
        _;
    }

    modifier onlyNicknameOwner(string memory nickname) {
        require(nicknameToOwner[nickname] == msg.sender, "Not nickname owner");
        _;
    }

    constructor(address factory_) {
        factory = factory_;
    }

    // ============ REGISTRATION FUNCTIONS ============

    /**
     * @dev Register nickname during wallet creation (factory only)
     * @return success Returns true if registration successful
     */
    function registerDuringCreation(address wallet, string memory nickname)
        external
        onlyFactory
        returns (bool)
    {
        return _registerNickname(wallet, nickname);
    }

    /**
     * @dev Update nickname for existing wallet
     */
    function updateNickname(address wallet, string memory newNickname)
        external
        returns (bool)
    {
        require(msg.sender == wallet, "Only wallet itself");
        return _registerNickname(wallet, newNickname);
    }

    /**
     * @dev Internal: Register/update nickname
     */
    function _registerNickname(address wallet, string memory nickname)
        internal
        returns (bool)
    {
        // Validate nickname
        require(_isValidNickname(nickname), "Invalid nickname");

        // Check availability
        address currentOwner = nicknameToOwner[nickname];
        require(currentOwner == address(0) || currentOwner == wallet, "Nickname taken");

        // Get old nickname
        string memory oldNickname = _ownerToNickname[wallet];

        // Update mappings
        if (bytes(oldNickname).length > 0) {
            delete nicknameToOwner[oldNickname];
        }

        nicknameToOwner[nickname] = wallet;
        _ownerToNickname[wallet] = nickname;

        // Emit events
        if (bytes(oldNickname).length > 0) {
            emit NicknameUpdated(oldNickname, nickname, wallet);
        } else {
            emit NicknameRegistered(nickname, wallet);
        }

        return true;
    }

    // ============ VIEW FUNCTIONS ============

    /**
     * @dev Check if nickname is available
     */
    function isNicknameAvailable(string memory nickname) external view returns (bool) {
        return nicknameToOwner[nickname] == address(0);
    }

    /**
     * @dev Get owner of nickname
     */
    function getNicknameOwner(string memory nickname) external view returns (address) {
        return nicknameToOwner[nickname];
    }

    /**
     * @dev Get nickname of address
     */
    function getAddressNickname(address wallet) external view returns (string memory) {
        return _ownerToNickname[wallet];
    }

    /**
     * @dev Check if address owns nickname
     */
    function hasNickname(address wallet) external view returns (bool) {
        return bytes(_ownerToNickname[wallet]).length > 0;
    }

    // ============ VALIDATION ============

    /**
     * @dev Validate nickname format
     */
    function _isValidNickname(string memory nickname) internal pure returns (bool) {
        bytes memory b = bytes(nickname);
        if (b.length < 3 || b.length > 20) return false;

        for (uint256 i = 0; i < b.length; i++) {
            bytes1 char = b[i];
            if (!(
                (char >= 0x30 && char <= 0x39) || // 0-9
                (char >= 0x41 && char <= 0x5A) || // A-Z
                (char >= 0x61 && char <= 0x7A) || // a-z
                char == 0x5F || // _
                char == 0x2D || // -
                char == 0x2E    // .
            )) {
                return false;
            }
        }
        return true;
    }

    /**
     * @dev Public validation function
     */
    function isValidNickname(string memory nickname) external pure returns (bool) {
        return _isValidNickname(nickname);
    }

    // ============ ADMIN FUNCTIONS ============

    /**
     * @dev Update factory address
     */
    function updateFactory(address newFactory) external onlyFactory {
        require(newFactory != address(0), "Invalid factory");
        emit FactoryUpdated(factory, newFactory);
        factory = newFactory;
    }

    /**
     * @dev Emergency free nickname (factory only)
     */
    function emergencyFreeNickname(string memory nickname) external onlyFactory {
        address owner = nicknameToOwner[nickname];
        if (owner != address(0)) {
            delete nicknameToOwner[nickname];
            delete _ownerToNickname[owner];
        }
    }
}