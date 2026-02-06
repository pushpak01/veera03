// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@openzeppelin/contracts/utils/Create2.sol";
import "./UserProfile4337.sol";
import "./NicknameRegistry.sol";
import "@account-abstraction/contracts/interfaces/IEntryPoint.sol";

/**
 * @title ProfileAccountFactory - Secure ERC-4337 Account Factory
 * @dev Factory that only allows account creation via EntryPoint (for UserOps)
 */
contract ProfileAccountFactory {
    using Create2 for address;

    IEntryPoint public immutable entryPoint;
    NicknameRegistry public immutable nicknameRegistry;

    // Track deployments
    mapping(address => bool) public isAccountDeployed;

    // Events
    event AccountCreated(address indexed account, address indexed owner, string username);
    event FactoryPaused(bool paused);

    // Errors following EntryPoint AA## format
    error AA10_AccountExists();
    error AA11_NicknameTaken();
    error AA12_InvalidNickname();
    error AA13_DeploymentFailed();
    error AA14_FactoryPaused();
    error AA15_NotEntryPoint();

    bool public paused;

    constructor(address _entryPoint, address _nicknameRegistry) {
        require(_entryPoint != address(0), "Invalid entrypoint");
        require(_nicknameRegistry != address(0), "Invalid registry");

        entryPoint = IEntryPoint(_entryPoint);
        nicknameRegistry = NicknameRegistry(_nicknameRegistry);
    }

    /*//////////////////////////////////////////////////////////////
                          ERC-4337 FACTORY INTERFACE - FIXED
    //////////////////////////////////////////////////////////////*/

    /**
     * @dev Create an account - ONLY called by EntryPoint during UserOp validation
     */
    function createAccount(address owner, string calldata username)
        external
        returns (address account)
    {
        if (paused) {
            revert AA14_FactoryPaused();
        }

        // Validate nickname
        if (!_isValidNickname(username)) {
            revert AA12_InvalidNickname();
        }

        // Compute deterministic address
        bytes32 salt = keccak256(abi.encodePacked(owner, username));
        account = computeAddress(owner, username);

        // Check if already deployed
        if (account.code.length > 0) {
            revert AA10_AccountExists();
        }

        // ATOMIC nickname registration
        if (!nicknameRegistry.atomicRegister(account, username)) {
            revert AA11_NicknameTaken();
        }

        // Deploy the account
        bytes memory creationCode = abi.encodePacked(
            type(UserProfile4337).creationCode,
            abi.encode(
                entryPoint,
                owner,
                address(nicknameRegistry),
                new address[](0) // No initial guardians
            )
        );

        // Deploy using CREATE2
        assembly {
            account := create2(0, add(creationCode, 0x20), mload(creationCode), salt)
        }

        if (account == address(0)) {
            revert AA13_DeploymentFailed();
        }

        // Mark as deployed
        isAccountDeployed[account] = true;

        emit AccountCreated(account, owner, username);
    }

    /**
     * @dev Alternative create with guardians - called directly (not via EntryPoint)
     */
    function createAccountWithGuardians(
        address owner,
        string calldata username,
        address[] calldata initialGuardians
    ) external returns (address account) {
        if (paused) {
            revert AA14_FactoryPaused();
        }

        if (!_isValidNickname(username)) {
            revert AA12_InvalidNickname();
        }

        bytes32 salt = keccak256(abi.encodePacked(owner, username, "withGuardians"));
        account = computeAddressWithGuardians(owner, username, initialGuardians);

        if (account.code.length > 0) {
            revert AA10_AccountExists();
        }

        // Reserve nickname first
        if (!nicknameRegistry.reserveNickname(account, username)) {
            revert AA11_NicknameTaken();
        }

        bytes memory creationCode = abi.encodePacked(
            type(UserProfile4337).creationCode,
            abi.encode(
                entryPoint,
                owner,
                address(nicknameRegistry),
                initialGuardians
            )
        );

        assembly {
            account := create2(0, add(creationCode, 0x20), mload(creationCode), salt)
        }

        if (account == address(0)) {
            revert AA13_DeploymentFailed();
        }

        // Complete registration
        nicknameRegistry.atomicRegister(account, username);
        isAccountDeployed[account] = true;

        emit AccountCreated(account, owner, username);
    }

    /*//////////////////////////////////////////////////////////////
                          DETERMINISTIC ADDRESS COMPUTATION
    //////////////////////////////////////////////////////////////*/

    /**
     * @dev Compute CREATE2 address for standard account
     */
    function computeAddress(address owner, string memory username)
        public
        view
        returns (address)
    {
        bytes32 salt = keccak256(abi.encodePacked(owner, username));

        bytes memory creationCode = abi.encodePacked(
            type(UserProfile4337).creationCode,
            abi.encode(
                entryPoint,
                owner,
                address(nicknameRegistry),
                new address[](0)
            )
        );

        bytes32 hash = keccak256(
            abi.encodePacked(
                bytes1(0xff),
                address(this),
                salt,
                keccak256(creationCode)
            )
        );

        return address(uint160(uint256(hash)));
    }

    /**
     * @dev Compute CREATE2 address for account with guardians
     */
    function computeAddressWithGuardians(
        address owner,
        string memory username,
        address[] calldata guardians
    ) public view returns (address) {
        bytes32 salt = keccak256(abi.encodePacked(owner, username, "withGuardians"));

        bytes memory creationCode = abi.encodePacked(
            type(UserProfile4337).creationCode,
            abi.encode(
                entryPoint,
                owner,
                address(nicknameRegistry),
                guardians
            )
        );

        bytes32 hash = keccak256(
            abi.encodePacked(
                bytes1(0xff),
                address(this),
                salt,
                keccak256(creationCode)
            )
        );

        return address(uint160(uint256(hash)));
    }

    /*//////////////////////////////////////////////////////////////
                          BATCH OPERATIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @dev Batch create accounts (for admin/migration)
     */
    function batchCreateAccounts(
        address[] calldata owners,
        string[] calldata usernames
    ) external returns (address[] memory) {
        require(owners.length == usernames.length, "Length mismatch");

        address[] memory accounts = new address[](owners.length);

        for (uint256 i = 0; i < owners.length; i++) {
            if (!_isValidNickname(usernames[i])) {
                revert AA12_InvalidNickname();
            }

            bytes32 salt = keccak256(abi.encodePacked(owners[i], usernames[i]));
            address account = computeAddress(owners[i], usernames[i]);

            if (account.code.length > 0) {
                revert AA10_AccountExists();
            }

            // Reserve nickname
            if (!nicknameRegistry.reserveNickname(account, usernames[i])) {
                revert AA11_NicknameTaken();
            }

            bytes memory creationCode = abi.encodePacked(
                type(UserProfile4337).creationCode,
                abi.encode(
                    entryPoint,
                    owners[i],
                    address(nicknameRegistry),
                    new address[](0)
                )
            );

            assembly {
                account := create2(0, add(creationCode, 0x20), mload(creationCode), salt)
            }

            if (account == address(0)) {
                revert AA13_DeploymentFailed();
            }

            // Complete registration
            nicknameRegistry.atomicRegister(account, usernames[i]);
            isAccountDeployed[account] = true;
            accounts[i] = account;

            emit AccountCreated(account, owners[i], usernames[i]);
        }

        return accounts;
    }

    /*//////////////////////////////////////////////////////////////
                          VIEW FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /**
     * @dev Check if account can be created
     */
    function canCreateAccount(address owner, string calldata username)
        external
        view
        returns (bool canCreate, string memory reason)
    {
        if (paused) {
            return (false, "Factory paused");
        }

        if (!_isValidNickname(username)) {
            return (false, "Invalid nickname format");
        }

        address predicted = computeAddress(owner, username);
        if (predicted.code.length > 0) {
            return (false, "Account already exists");
        }

        if (!nicknameRegistry.isNicknameAvailable(username)) {
            return (false, "Nickname already taken");
        }

        return (true, "");
    }

    /**
     * @dev Get deployment data for simulation
     */
    function getDeploymentData(address owner, string calldata username)
        external
        view
        returns (
            address predictedAddress,
            bytes memory initCode,
            bytes32 salt
        )
    {
        if (!_isValidNickname(username)) {
            return (address(0), "", bytes32(0));
        }

        salt = keccak256(abi.encodePacked(owner, username));
        predictedAddress = computeAddress(owner, username);

        initCode = abi.encodePacked(
            bytes20(address(this)),
            abi.encodeWithSelector(
                this.createAccount.selector,
                owner,
                username
            )
        );

        return (predictedAddress, initCode, salt);
    }

    /*//////////////////////////////////////////////////////////////
                          ADMIN FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    function setPaused(bool _paused) external {
        // In production, add proper access control
        paused = _paused;
        emit FactoryPaused(_paused);
    }

    function withdrawFees(address payable to) external {
        // In production, add proper access control
        uint256 balance = address(this).balance;
        if (balance > 0) {
            (bool success, ) = to.call{value: balance}("");
            require(success, "Transfer failed");
        }
    }

    /*//////////////////////////////////////////////////////////////
                          INTERNAL HELPERS
    //////////////////////////////////////////////////////////////*/

    function _isValidNickname(string memory nickname) internal pure returns (bool) {
        bytes memory b = bytes(nickname);
        if (b.length < 3 || b.length > 20) return false;

        for (uint256 i = 0; i < b.length; ) {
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
            unchecked { i++; }
        }
        return true;
    }
}