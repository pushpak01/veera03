// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@account-abstraction/contracts/interfaces/IEntryPoint.sol";
import "@account-abstraction/contracts/interfaces/PackedUserOperation.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/**
 * @title UserProfile4337 - Secure Smart Wallet with ECDSA Signatures
 */
contract UserProfile4337 {
    // ============ LIBRARIES ============
    using ECDSA for bytes32;

    // ============ IMMUTABLES ============
    IEntryPoint private immutable _entryPoint;
    address public immutable nicknameRegistry;

    // ============ STATE ============
    address public owner;

    // ============ PROFILE DATA ============
    struct Profile {
        string nickname;
        string bio;
        string storjUrl;
        uint256 pictureId;
        uint256 updatedAt;
    }
    Profile public profile;

    // ============ EVENTS ============
    event ProfileUpdated(string nickname, uint256 pictureId, uint256 timestamp);
    event NicknameUpdated(string oldNickname, string newNickname);
    event OwnerUpdated(address indexed oldOwner, address indexed newOwner);
    event ValidatedUserOp(bytes32 userOpHash, address signer);

    // ============ MODIFIERS ============
    modifier onlyOwner() {
        require(msg.sender == owner, "Not owner");
        _;
    }

    modifier onlySelf() {
        require(msg.sender == address(this), "Not self");
        _;
    }

    modifier onlyEntryPoint() {
        require(msg.sender == address(_entryPoint), "Only EntryPoint");
        _;
    }

    // ============ CONSTRUCTOR ============
    constructor(IEntryPoint entryPoint_, address owner_, address registry_) {
        _entryPoint = entryPoint_;
        owner = owner_;
        nicknameRegistry = registry_;
    }

    // ============ 4337 CORE FUNCTIONS ============

    function validateUserOp(
        PackedUserOperation calldata userOp,
        bytes32 userOpHash,
        uint256 missingAccountFunds
    ) external onlyEntryPoint returns (uint256 validationData) {
        require(userOp.sender == address(this), "Not this account");

        // Verify nonce (prevent replay attacks)
        uint256 currentNonce = _entryPoint.getNonce(address(this), 0);
        require(userOp.nonce == currentNonce, "Invalid nonce");

        // IMPORTANT: In Solidity, we need to hash the message with Ethereum prefix
        // The message should be: "\x19Ethereum Signed Message:\n32" + userOpHash
        bytes32 ethSignedMessageHash = keccak256(
            abi.encodePacked("\x19Ethereum Signed Message:\n32", userOpHash)
        );

        // Recover signer from signature
        address signer = ethSignedMessageHash.recover(userOp.signature);

        require(signer == owner, "Invalid signature");

        emit ValidatedUserOp(userOpHash, signer);

        // Pay for gas if needed
        if (missingAccountFunds > 0) {
            (bool success,) = payable(msg.sender).call{value: missingAccountFunds}("");
            require(success, "Failed to pay missing funds");
        }

        return 0; // No validation window restrictions
    }

    function execute(address dest, uint256 value, bytes calldata func) external onlyOwner {
        _call(dest, value, func);
    }

    function executeBatch(
        address[] calldata dest,
        uint256[] calldata value,
        bytes[] calldata func
    ) external onlyOwner {
        require(dest.length == value.length && dest.length == func.length, "Length mismatch");
        for (uint256 i = 0; i < dest.length; i++) {
            _call(dest[i], value[i], func[i]);
        }
    }

    // ============ PROFILE FUNCTIONS ============

    function setProfile(
        string memory nickname,
        string memory bio,
        string memory storjUrl,
        uint256 pictureId
    ) external onlyOwner {
        // Update nickname via registry
        if (bytes(nickname).length > 0) {
            _updateNickname(nickname);
        }

        // Update other fields
        profile.bio = bio;
        profile.storjUrl = storjUrl;
        profile.pictureId = pictureId;
        profile.updatedAt = block.timestamp;

        emit ProfileUpdated(nickname, pictureId, block.timestamp);
    }

    function setNickname(string memory nickname) external onlyOwner {
        _updateNickname(nickname);
        profile.updatedAt = block.timestamp;
        emit ProfileUpdated(nickname, profile.pictureId, block.timestamp);
    }

    function setBio(string memory bio) external onlyOwner {
        profile.bio = bio;
        profile.updatedAt = block.timestamp;
        emit ProfileUpdated(profile.nickname, profile.pictureId, block.timestamp);
    }

    function setStorjUrl(string memory storjUrl) external onlyOwner {
        profile.storjUrl = storjUrl;
        profile.updatedAt = block.timestamp;
    }

    function setProfilePicture(uint256 pictureId) external onlyOwner {
        require(pictureId >= 1 && pictureId <= 5, "Invalid picture ID");
        profile.pictureId = pictureId;
        profile.updatedAt = block.timestamp;
        emit ProfileUpdated(profile.nickname, pictureId, block.timestamp);
    }

    /**
     * @dev Internal: Update nickname through registry
     */
    function _updateNickname(string memory nickname) internal {
        string memory oldNickname = profile.nickname;

        // Call registry to update
        bytes memory data = abi.encodeWithSignature(
            "updateNickname(address,string)",
            address(this),
            nickname
        );
        _call(nicknameRegistry, 0, data);

        // Update local storage
        profile.nickname = nickname;

        // Emit event
        if (bytes(oldNickname).length > 0) {
            emit NicknameUpdated(oldNickname, nickname);
        }
    }

    // ============ ADMIN FUNCTIONS ============

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "Invalid new owner");
        address oldOwner = owner;
        owner = newOwner;
        emit OwnerUpdated(oldOwner, newOwner);
    }

    // ============ INTERNAL ============

    function _call(address target, uint256 value, bytes memory data) internal {
        (bool success, bytes memory result) = target.call{value: value}(data);
        if (!success) {
            assembly {
                revert(add(result, 32), mload(result))
            }
        }
    }

    // ============ VIEW FUNCTIONS ============

    function entryPoint() public view returns (IEntryPoint) {
        return _entryPoint;
    }

    function hasProfile() public view returns (bool) {
        return bytes(profile.nickname).length > 0;
    }

    function isValidNickname(string memory nickname) public pure returns (bool) {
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

    // ============ UTILITY ============

    receive() external payable {}

    function withdraw(uint256 amount) external onlyOwner {
        payable(owner).transfer(amount);
    }

    function withdrawAll() external onlyOwner {
        payable(owner).transfer(address(this).balance);
    }
}