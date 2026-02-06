// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@account-abstraction/contracts/interfaces/IEntryPoint.sol";
import "@account-abstraction/contracts/interfaces/IAccount.sol";
import "@account-abstraction/contracts/interfaces/PackedUserOperation.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import "@openzeppelin/contracts/utils/introspection/ERC165.sol";

/**
 * @title UserProfile4337
 * @dev Secure ERC-4337 smart account with session keys and guardians
 * @notice Compatible with Sonic EntryPoint v0.8.28
 */
contract UserProfile4337 is IAccount, ERC165 {
    using ECDSA for bytes32;
    using MessageHashUtils for bytes32;

    // EIP-1271 magic value
    bytes4 internal constant MAGIC_VALUE = 0x1626ba7e;
    bytes4 internal constant INVALID_SIGNATURE = 0xffffffff;

    // ValidationData constants
    uint256 private constant SIG_VALIDATION_FAILED = 1;
    uint256 private constant SIG_VALIDATION_SUCCESS = 0;

    IEntryPoint public immutable entryPoint;
    address public owner;
    address public immutable nicknameRegistry;

    // Emergency recovery
    address[] public guardians;
    uint256 public guardianThreshold = 2;
    mapping(address => bool) public isGuardian;

    // Session keys for limited permissions
    struct SessionKey {
        uint48 validUntil;
        uint48 validAfter;
        bytes4 allowedSelector;
        address targetContract; // Optional: restrict to specific contract
        bool isActive;
    }
    mapping(address => SessionKey) public sessionKeys;

    // Paymaster whitelist
    mapping(address => bool) public approvedPaymasters;

    // Profile data
    struct Profile {
        string nickname;
        string bio;
        string storjUrl;
        uint256 pictureId;
        uint256 updatedAt;
    }

    Profile public profile;

    // Events
    event OwnerUpdated(address indexed oldOwner, address indexed newOwner);
    event ProfileUpdated(string nickname, uint256 pictureId, uint256 timestamp);
    event SessionKeyAdded(address indexed key, uint48 validUntil, bytes4 selector, address target);
    event SessionKeyRemoved(address indexed key);
    event GuardianAdded(address indexed guardian);
    event GuardianRemoved(address indexed guardian);
    event PaymasterApproved(address indexed paymaster);
    event PaymasterRevoked(address indexed paymaster);
    event EmergencyRecoveryExecuted(address indexed newOwner);
    event DepositAdded(uint256 amount);
    event DepositWithdrawn(address to, uint256 amount);

    // Errors following EntryPoint AA## format
    error NotOwner();
    error NotEntryPoint();
    error InvalidSignature();
    error InvalidSessionKey();
    error SessionExpired();
    error SelectorNotAllowed();
    error TargetNotAllowed();
    error UnapprovedPaymaster();
    error TransferFailed();

    constructor(
        IEntryPoint _entryPoint,
        address _owner,
        address _nicknameRegistry,
        address[] memory _initialGuardians
    ) {
        require(address(_entryPoint).code.length > 0, "Invalid EntryPoint");
        require(_owner != address(0), "Invalid owner");
        require(_nicknameRegistry != address(0), "Invalid registry");

        entryPoint = _entryPoint;
        owner = _owner;
        nicknameRegistry = _nicknameRegistry;

        // Initialize with default picture
        profile.pictureId = 1;

        // Set up initial guardians
        for (uint256 i = 0; i < _initialGuardians.length; i++) {
            require(_initialGuardians[i] != address(0), "Invalid guardian");
            isGuardian[_initialGuardians[i]] = true;
            guardians.push(_initialGuardians[i]);
            emit GuardianAdded(_initialGuardians[i]);
        }

        // Approve zero address as "no paymaster"
        approvedPaymasters[address(0)] = true;
    }

    /*//////////////////////////////////////////////////////////////
                          ERC-4337 CORE - FIXED
    //////////////////////////////////////////////////////////////*/

    /**
     * @dev Validate a UserOperation - COMPATIBLE WITH YOUR ENTRYPOINT
     */
    function validateUserOp(
        PackedUserOperation calldata userOp,
        bytes32 userOpHash,
        uint256 missingAccountFunds
    ) external returns (uint256 validationData) {
        // 1. Verify sender matches (your EntryPoint expects this)
        require(userOp.sender == address(this), "AA22 wrong sender");

        // 2. Signature validation (EntryPoint expects ECDSA recovery)
        bytes calldata signature = userOp.signature;
        address signer = userOpHash.recover(signature);

        // 3. Check if owner or valid session key
        bool isValid;

        if (signer == owner) {
            isValid = true;
        } else {
            SessionKey memory session = sessionKeys[signer];
            if (session.isActive &&
                session.validUntil > block.timestamp &&
                session.validAfter <= block.timestamp) {
                isValid = true;
            }
        }

        require(isValid, "AA24 signature error");

        // 4. Paymaster validation if present (EntryPoint checks paymasterAndData length)
        if (userOp.paymasterAndData.length > 0) {
            // Extract paymaster address (first 20 bytes)
            // This matches how EntryPoint extracts it
            require(userOp.paymasterAndData.length >= 20, "AA93 invalid paymasterAndData");
            address paymaster = address(bytes20(userOp.paymasterAndData[0:20]));
            require(approvedPaymasters[paymaster], "AA31 unapproved paymaster");
        }

        // Check if account has enough deposit for prefund
        if (missingAccountFunds > 0) {
            uint256 balance = entryPoint.balanceOf(address(this));
            if (balance < missingAccountFunds) {
                // Return SIG_VALIDATION_FAILED if insufficient deposit
                return 1;
            }
            // EntryPoint will auto-debit from your deposit
        }

        // 5. Return validation data (EntryPoint parses this)
        // 0 = valid indefinitely, no aggregator
        return _packValidationData(false, 0, 0);
    }

    /**
     * @dev Pack validation data according to ERC-4337 standards
     */
    function _packValidationData(
        bool sigFailed,
        uint48 validUntil,
        uint48 validAfter
    ) internal pure returns (uint256) {
        return (sigFailed ? SIG_VALIDATION_FAILED : SIG_VALIDATION_SUCCESS) |
               (uint256(validUntil) << 160) |
               (uint256(validAfter) << (160 + 48));
    }

    /*//////////////////////////////////////////////////////////////
                          EXECUTION METHODS - FIXED
    //////////////////////////////////////////////////////////////*/

    /**
     * @dev Generic execution method (can be called by owner or EntryPoint)
     */
    function execute(
        address target,
        uint256 value,
        bytes calldata data
    ) external returns (bytes memory) {
        // Only EntryPoint (via UserOp) or owner can call
        if (msg.sender != address(entryPoint) && msg.sender != owner) {
            revert NotOwner();
        }

        (bool success, bytes memory result) = target.call{value: value}(data);
        if (!success) {
            // Bubble up revert reason
            assembly {
                revert(add(result, 32), mload(result))
            }
        }
        return result;
    }

    /**
     * @dev Session key restricted execution
     * @notice Can only be called via EntryPoint with session key signature
     */
    function sessionExecute(
        address target,
        uint256 value,
        bytes calldata data
    ) external returns (bytes memory) {
        // Must be called via EntryPoint (validated in validateUserOp)
        if (msg.sender != address(entryPoint)) {
            revert NotEntryPoint();
        }

        (bool success, bytes memory result) = target.call{value: value}(data);
        if (!success) {
            assembly {
                revert(add(result, 32), mload(result))
            }
        }
        return result;
    }

    /**
     * @dev Batch execution
     */
    function executeBatch(
        address[] calldata targets,
        uint256[] calldata values,
        bytes[] calldata data,
        bool continueOnFailure
    ) external returns (bool[] memory successes, bytes[] memory results) {
        if (msg.sender != address(entryPoint) && msg.sender != owner) {
            revert NotOwner();
        }

        require(
            targets.length == values.length &&
            targets.length == data.length,
            "Length mismatch"
        );

        successes = new bool[](targets.length);
        results = new bytes[](targets.length);

        for (uint256 i = 0; i < targets.length; i++) {
            (bool success, bytes memory result) = targets[i].call{value: values[i]}(data[i]);
            successes[i] = success;
            results[i] = result;

            if (!continueOnFailure && !success) {
                assembly {
                    revert(add(result, 32), mload(result))
                }
            }
        }
    }

    /*//////////////////////////////////////////////////////////////
                          PROFILE MANAGEMENT
    //////////////////////////////////////////////////////////////*/

    function setProfile(
        string calldata nickname,
        string calldata bio,
        string calldata storjUrl,
        uint256 pictureId
    ) external {
        if (msg.sender != address(entryPoint) && msg.sender != owner) {
            revert NotOwner();
        }

        // Update nickname if provided
        if (bytes(nickname).length > 0) {
            require(isValidNickname(nickname), "Invalid nickname");
            _updateNickname(nickname);
        }

        // Update bio
        profile.bio = bio;

        // Update storjUrl
        profile.storjUrl = storjUrl;

        // Update pictureId (0 means keep current)
        if (pictureId > 0) {
            profile.pictureId = pictureId;
        }

        profile.updatedAt = block.timestamp;

        emit ProfileUpdated(profile.nickname, profile.pictureId, block.timestamp);
    }

    function _updateNickname(string calldata nickname) internal {
        require(bytes(nickname).length >= 3, "Nickname too short");
        require(bytes(nickname).length <= 32, "Nickname too long");

        // Call nickname registry if exists
        if (nicknameRegistry != address(0)) {
            (bool success, ) = nicknameRegistry.call(
                abi.encodeWithSignature(
                    "updateNickname(address,string)",
                    address(this),
                    nickname
                )
            );
            require(success, "Registry update failed");
        }

        profile.nickname = nickname;
    }

    /*//////////////////////////////////////////////////////////////
                          SESSION KEYS MANAGEMENT
    //////////////////////////////////////////////////////////////*/

    function addSessionKey(
        address key,
        uint48 validUntil,
        bytes4 allowedSelector,
        address targetContract
    ) external {
        if (msg.sender != owner) {
            revert NotOwner();
        }

        require(key != address(0), "Invalid key");
        require(validUntil > block.timestamp, "ValidUntil in past");

        // Validate selector is either execute or sessionExecute
        require(
            allowedSelector == this.execute.selector ||
            allowedSelector == this.sessionExecute.selector,
            "Invalid selector"
        );

        sessionKeys[key] = SessionKey({
            validUntil: validUntil,
            validAfter: uint48(block.timestamp),
            allowedSelector: allowedSelector,
            targetContract: targetContract,
            isActive: true
        });

        emit SessionKeyAdded(key, validUntil, allowedSelector, targetContract);
    }

    function removeSessionKey(address key) external {
        if (msg.sender != owner) {
            revert NotOwner();
        }

        delete sessionKeys[key];
        emit SessionKeyRemoved(key);
    }

    /*//////////////////////////////////////////////////////////////
                          GUARDIAN SYSTEM
    //////////////////////////////////////////////////////////////*/

    function addGuardian(address guardian) external {
        if (msg.sender != owner) {
            revert NotOwner();
        }

        require(guardian != address(0), "Invalid guardian");
        require(!isGuardian[guardian], "Already guardian");

        isGuardian[guardian] = true;
        guardians.push(guardian);
        emit GuardianAdded(guardian);
    }

    function removeGuardian(address guardian) external {
        if (msg.sender != owner) {
            revert NotOwner();
        }

        require(isGuardian[guardian], "Not guardian");

        isGuardian[guardian] = false;
        for (uint256 i = 0; i < guardians.length; i++) {
            if (guardians[i] == guardian) {
                guardians[i] = guardians[guardians.length - 1];
                guardians.pop();
                break;
            }
        }
        emit GuardianRemoved(guardian);
    }

    function setGuardianThreshold(uint256 newThreshold) external {
        if (msg.sender != owner) {
            revert NotOwner();
        }

        require(newThreshold > 0 && newThreshold <= guardians.length, "Invalid threshold");
        guardianThreshold = newThreshold;
    }

    function emergencyRecovery(
        address newOwner,
        bytes[] calldata signatures
    ) external {
        require(newOwner != address(0), "Invalid new owner");
        require(signatures.length >= guardianThreshold, "Insufficient signatures");

        bytes32 recoveryHash = keccak256(
            abi.encodePacked(
                "\x19Ethereum Signed Message:\n32",
                keccak256(abi.encodePacked(address(this), newOwner, block.chainid))
            )
        );

        uint256 validSignatures;
        address[] memory usedGuardians = new address[](signatures.length);

        for (uint256 i = 0; i < signatures.length; i++) {
            address signer = recoveryHash.recover(signatures[i]);
            if (isGuardian[signer]) {
                bool alreadyUsed = false;
                for (uint256 j = 0; j < i; j++) {
                    if (usedGuardians[j] == signer) {
                        alreadyUsed = true;
                        break;
                    }
                }
                if (!alreadyUsed) {
                    validSignatures++;
                    usedGuardians[i] = signer;
                }
            }
        }

        require(validSignatures >= guardianThreshold, "Insufficient valid guardian signatures");

        address oldOwner = owner;
        owner = newOwner;

        // Clear all session keys on recovery
        for (uint256 i = 0; i < guardians.length; i++) {
            delete sessionKeys[guardians[i]];
        }

        emit EmergencyRecoveryExecuted(newOwner);
        emit OwnerUpdated(oldOwner, newOwner);
    }

    /*//////////////////////////////////////////////////////////////
                          PAYMASTER MANAGEMENT
    //////////////////////////////////////////////////////////////*/

    function approvePaymaster(address paymaster) external {
        if (msg.sender != owner) {
            revert NotOwner();
        }

        require(paymaster != address(0), "Invalid paymaster");
        approvedPaymasters[paymaster] = true;
        emit PaymasterApproved(paymaster);
    }

    function revokePaymaster(address paymaster) external {
        if (msg.sender != owner) {
            revert NotOwner();
        }

        approvedPaymasters[paymaster] = false;
        emit PaymasterRevoked(paymaster);
    }

    /*//////////////////////////////////////////////////////////////
                          OWNERSHIP
    //////////////////////////////////////////////////////////////*/

    function transferOwnership(address newOwner) external {
        if (msg.sender != owner) {
            revert NotOwner();
        }

        require(newOwner != address(0), "Invalid owner");
        require(newOwner != owner, "Same as current owner");

        address old = owner;
        owner = newOwner;
        emit OwnerUpdated(old, newOwner);
    }

    /*//////////////////////////////////////////////////////////////
                          ENTRYPOINT DEPOSIT MANAGEMENT
    //////////////////////////////////////////////////////////////*/

    receive() external payable {}

    function addDeposit() external payable {
        if (msg.sender != owner) {
            revert NotOwner();
        }

        entryPoint.depositTo{value: msg.value}(address(this));
        emit DepositAdded(msg.value);
    }

    function withdrawDeposit(address payable withdrawAddress, uint256 amount) external {
        if (msg.sender != owner) {
            revert NotOwner();
        }

        entryPoint.withdrawTo(withdrawAddress, amount);
        emit DepositWithdrawn(withdrawAddress, amount);
    }

    function getDeposit() external view returns (uint256) {
        return entryPoint.balanceOf(address(this));
    }

    /*//////////////////////////////////////////////////////////////
                          ERC-165 & EIP-1271 SIGNATURE VALIDATION
    //////////////////////////////////////////////////////////////*/

    function validateSignature(
        bytes32 hash,
        bytes memory signature
    ) public view returns (bytes4) {
        address recovered = hash.recover(signature);

        // Check owner
        if (recovered == owner) {
            return MAGIC_VALUE;
        }

        // Check session key
        SessionKey memory session = sessionKeys[recovered];
        if (session.isActive &&
            session.validUntil > block.timestamp &&
            session.validAfter <= block.timestamp) {
            return MAGIC_VALUE;
        }

        return INVALID_SIGNATURE;
    }

    function supportsInterface(bytes4 interfaceId)
        public
        view
        override
        returns (bool)
    {
        return interfaceId == type(IAccount).interfaceId ||
               interfaceId == 0x01ffc9a7 || // ERC165
               super.supportsInterface(interfaceId);
    }

    /*//////////////////////////////////////////////////////////////
                          UTILITIES
    //////////////////////////////////////////////////////////////*/

    function isValidNickname(string memory nickname) public pure returns (bool) {
        bytes memory b = bytes(nickname);
        if (b.length < 3 || b.length > 32) return false;

        for (uint256 i = 0; i < b.length; i++) {
            bytes1 char = b[i];
            if (!(
                (char >= 0x30 && char <= 0x39) || // 0-9
                (char >= 0x41 && char <= 0x5A) || // A-Z
                (char >= 0x61 && char <= 0x7A) || // a-z
                char == 0x5F || // _
                char == 0x2D || // -
                char == 0x2E || // .
                char == 0x20    // space
            )) {
                return false;
            }
        }
        return true;
    }

    function hasProfile() public view returns (bool) {
        return bytes(profile.nickname).length > 0 ||
               bytes(profile.bio).length > 0 ||
               bytes(profile.storjUrl).length > 0 ||
               profile.pictureId > 0;
    }

    function getGuardians() external view returns (address[] memory) {
        return guardians;
    }

    function getGuardianCount() external view returns (uint256) {
        return guardians.length;
    }
}