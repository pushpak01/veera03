// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@openzeppelin/contracts/utils/Create2.sol";
import "./UserProfile4337.sol";
import "./NicknameRegistry.sol";

/**
 * @title ProfileAccountFactory - Creates wallets ONLY if nickname is available
 */
contract ProfileAccountFactory {
    address public immutable entryPoint;
    address public immutable nicknameRegistry;

    event AccountCreated(address indexed account, address indexed owner, uint256 salt, string username);
    event AccountCreationFailed(address indexed owner, string username, string reason);

    constructor(address _entryPoint, address _nicknameRegistry) {
        entryPoint = _entryPoint;
        nicknameRegistry = _nicknameRegistry;
    }

    /**
     * @dev Create wallet ONLY if nickname is available
     * REVERTS if nickname is taken
     */
    function createAccountWithUsername(address owner, string memory username)
        external
        returns (address)
    {
        // 1. FIRST check nickname in registry
        NicknameRegistry registry = NicknameRegistry(nicknameRegistry);
        bool isAvailable = registry.isNicknameAvailable(username);
        require(isAvailable, "Nickname already taken");

        // 2. Validate nickname format
        _validateNickname(username);

        // 3. Generate salt
        uint256 salt = uint256(keccak256(abi.encodePacked("PROFILE", owner, username)));
        address predicted = getAddress(owner, salt);

        // 4. Check if wallet already exists
        require(predicted.code.length == 0, "Account already exists");

        // 5. Create wallet
        bytes memory deployment = abi.encodePacked(
            type(UserProfile4337).creationCode,
            abi.encode(entryPoint, owner, nicknameRegistry)
        );

        address wallet = Create2.deploy(0, bytes32(salt), deployment);

        // 6. Register nickname (will revert if taken by another tx)
        bool registered = registry.registerDuringCreation(wallet, username);
        require(registered, "Failed to register nickname");

        emit AccountCreated(wallet, owner, salt, username);
        return wallet;
    }

    /**
     * @dev Simple account creation (no nickname)
     */
    function createAccount(address owner, uint256 salt) public returns (address) {
        address addr = getAddress(owner, salt);

        if (addr.code.length > 0) {
            return addr; // Already exists
        }

        bytes memory deployment = abi.encodePacked(
            type(UserProfile4337).creationCode,
            abi.encode(entryPoint, owner, nicknameRegistry)
        );

        addr = Create2.deploy(0, bytes32(salt), deployment);
        return addr;
    }

    /**
     * @dev Validate nickname format
     */
    function _validateNickname(string memory nickname) internal pure {
        bytes memory b = bytes(nickname);
        require(b.length >= 3, "Nickname too short (min 3)");
        require(b.length <= 20, "Nickname too long (max 20)");

        for (uint256 i = 0; i < b.length; i++) {
            bytes1 char = b[i];
            require(
                (char >= 0x30 && char <= 0x39) || // 0-9
                (char >= 0x41 && char <= 0x5A) || // A-Z
                (char >= 0x61 && char <= 0x7A) || // a-z
                char == 0x5F || // _
                char == 0x2D || // -
                char == 0x2E,   // .
                "Invalid character in nickname"
            );
        }
    }

    /**
     * @dev Predict wallet address
     */
    function getAddress(address owner, uint256 salt) public view returns (address) {
        bytes memory deployment = abi.encodePacked(
            type(UserProfile4337).creationCode,
            abi.encode(entryPoint, owner, nicknameRegistry)
        );

        bytes32 hash = keccak256(
            abi.encodePacked(
                bytes1(0xff),
                address(this),
                bytes32(salt),
                keccak256(deployment)
            )
        );

        return address(uint160(uint256(hash)));
    }

    function getAddressByUsername(address owner, string memory username)
        public
        view
        returns (address)
    {
        uint256 salt = uint256(keccak256(abi.encodePacked("PROFILE", owner, username)));
        return getAddress(owner, salt);
    }

    /**
     * @dev Check if can create account with username
     */
    function canCreateWithUsername(address owner, string memory username)
        external
        view
        returns (bool, string memory)
    {
        // Check nickname availability
        NicknameRegistry registry = NicknameRegistry(nicknameRegistry);
        if (!registry.isNicknameAvailable(username)) {
            return (false, "Nickname already taken");
        }

        // Check nickname format
        bytes memory b = bytes(username);
        if (b.length < 3) return (false, "Nickname too short");
        if (b.length > 20) return (false, "Nickname too long");

        for (uint256 i = 0; i < b.length; i++) {
            bytes1 char = b[i];
            if (!(
                (char >= 0x30 && char <= 0x39) ||
                (char >= 0x41 && char <= 0x5A) ||
                (char >= 0x61 && char <= 0x7A) ||
                char == 0x5F || char == 0x2D || char == 0x2E
            )) {
                return (false, "Invalid character");
            }
        }

        // Check if wallet already exists
        address predicted = getAddressByUsername(owner, username);
        if (predicted.code.length > 0) {
            return (false, "Wallet already exists");
        }

        return (true, "Can create");
    }
}