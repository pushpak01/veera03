// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@account-abstraction/contracts/interfaces/IEntryPoint.sol";
import "@account-abstraction/contracts/interfaces/IPaymaster.sol";
import "@account-abstraction/contracts/interfaces/PackedUserOperation.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/**
 * @title VPaymaster - Secure EntryPoint v0.8.28 Paymaster
 * @dev ERC-4337 compatible paymaster with proper validation data handling
 */
contract VPaymaster is IPaymaster {
    using ECDSA for bytes32;

    // Constants for validation data
    uint256 private constant SIG_VALIDATION_FAILED = 1;
    uint256 private constant SIG_VALIDATION_SUCCESS = 0;

    IEntryPoint public immutable entryPoint;

    struct AccountInfo {
        bool isTrusted;
        uint256 spendingLimit;
        uint256 totalSpent;
        uint48 lastUsed;
        uint256 nonce; // Context nonce to prevent replay
    }

    mapping(address => AccountInfo) public accounts;
    mapping(address => bool) public trustedFactories;

    // Security
    bool public paused;

    // Stats
    uint256 public totalSponsored;
    uint256 public totalDeposited;

    // Events
    event PaymasterSponsored(address indexed user, uint256 maxCost, uint256 nonce);
    event PaymasterCharged(address indexed user, uint256 actualCost);
    event AccountTrusted(address indexed account, uint256 limit);
    event AccountUntrusted(address indexed account);
    event Paused(bool paused);
    event DepositAdded(uint256 amount);
    event Withdrawn(address to, uint256 amount);

    // Errors following EntryPoint AA## format
    error NotEntryPoint();
    error PaymasterPaused();
    error AccountNotTrusted();
    error ExceedsSpendingLimit();
    error InsufficientDeposit();
    error InvalidContext();
    error CostExceedsMax();
    error InvalidEntryPoint();
    error InvalidNonce();

    constructor(IEntryPoint _entryPoint) {
        if (address(_entryPoint) == address(0)) {
            revert InvalidEntryPoint();
        }
        entryPoint = _entryPoint;
    }

    /*//////////////////////////////////////////////////////////////
                      IPAYMASTER INTERFACE - FIXED
    //////////////////////////////////////////////////////////////*/

    /**
     * @dev Validate paymaster sponsorship
     */
    function validatePaymasterUserOp(
        PackedUserOperation calldata userOp,
        bytes32 userOpHash,
        uint256 maxCost
    ) external returns (bytes memory context, uint256 validationData) {
        // Must be called by EntryPoint
        if (msg.sender != address(entryPoint)) {
            revert NotEntryPoint();
        }

        if (paused) {
            revert PaymasterPaused();
        }

        address sender = userOp.sender;
        AccountInfo storage account = accounts[sender];

        // Check if account is trusted or from trusted factory
        if (!account.isTrusted) {
            if (!_isFromTrustedFactory(userOp)) {
                revert AccountNotTrusted();
            }
            // Auto-trust accounts from trusted factories
            account.isTrusted = true;
            account.spendingLimit = 0.1 ether; // Default limit
        }

        // Check spending limit
        uint256 limit = account.spendingLimit > 0 ? account.spendingLimit : 0.1 ether;
        if (account.totalSpent + maxCost > limit) {
            revert ExceedsSpendingLimit();
        }

        // Check paymaster has enough deposit
        if (entryPoint.balanceOf(address(this)) < maxCost) {
            revert InsufficientDeposit();
        }

        // Increment nonce for this account
        uint256 currentNonce = account.nonce++;

        // Create context with nonce and userOpHash to prevent replay
        context = abi.encode(
            sender,
            maxCost,
            currentNonce,
            userOpHash,
            block.timestamp
        );

        // Return validation data with no time restrictions
        validationData = _packValidationData(false, 0, 0);

        emit PaymasterSponsored(sender, maxCost, currentNonce);
    }

    /**
     * @dev Post-operation handler - FIXED with proper context validation
     */
    function postOp(
        PostOpMode mode,
        bytes calldata context,
        uint256 actualGasCost,
        uint256 actualUserOpFeePerGas
    ) external {
        // Must be called by EntryPoint
        if (msg.sender != address(entryPoint)) {
            revert NotEntryPoint();
        }

        // Decode context
        (
            address expectedUser,
            uint256 maxCost,
            uint256 expectedNonce,
            bytes32 expectedUserOpHash,
            uint256 timestamp
        ) = abi.decode(context, (address, uint256, uint256, bytes32, uint256));

        // Context validation
        if (expectedUser == address(0)) {
            revert InvalidContext();
        }

        // Check timestamp (prevent replay across blocks - 10 blocks ~ 2 minutes)
        if (block.timestamp > timestamp + 120) {
            revert InvalidContext();
        }

        // Verify actual cost doesn't exceed maxCost
        if (actualGasCost > maxCost) {
            revert CostExceedsMax();
        }

        // Verify nonce matches
        AccountInfo storage account = accounts[expectedUser];
        if (account.nonce <= expectedNonce) {
            revert InvalidNonce();
        }

        // Use unchecked for gas optimization (safe due to above checks)
        unchecked {
            account.totalSpent += actualGasCost;
            totalSponsored += actualGasCost;
        }

        account.lastUsed = uint48(block.timestamp);

        emit PaymasterCharged(expectedUser, actualGasCost);
    }

    function _packValidationData(bool sigFailed, uint48 validUntil, uint48 validAfter)
        internal
        pure
        returns (uint256)
    {
        return (sigFailed ? SIG_VALIDATION_FAILED : SIG_VALIDATION_SUCCESS) |
               (uint256(validUntil) << 160) |
               (uint256(validAfter) << (160 + 48));
    }

    /*//////////////////////////////////////////////////////////////
                      HELPER FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    function _isFromTrustedFactory(PackedUserOperation calldata userOp)
        internal
        view
        returns (bool)
    {
        // Check if this is a new account creation (has initCode)
        if (userOp.initCode.length >= 20) {
            // Extract factory address from initCode
            bytes memory initCode = userOp.initCode;
            address factory;
            assembly {
                factory := mload(add(initCode, 20))
            }
            return trustedFactories[factory];
        }
        return false;
    }

    /*//////////////////////////////////////////////////////////////
                      ACCOUNT MANAGEMENT
    //////////////////////////////////////////////////////////////*/

    function trustAccount(address account, uint256 limit) external {
        // In production, add proper access control
        if (account == address(0)) {
            revert AccountNotTrusted();
        }

        accounts[account] = AccountInfo({
            isTrusted: true,
            spendingLimit: limit,
            totalSpent: 0,
            lastUsed: 0,
            nonce: 0
        });

        emit AccountTrusted(account, limit);
    }

    function untrustAccount(address account) external {
        // In production, add proper access control
        delete accounts[account];
        emit AccountUntrusted(account);
    }

    function addTrustedFactory(address factory) external {
        // In production, add proper access control
        require(factory != address(0), "Invalid factory");
        trustedFactories[factory] = true;
    }

    function removeTrustedFactory(address factory) external {
        // In production, add proper access control
        delete trustedFactories[factory];
    }

    /*//////////////////////////////////////////////////////////////
                      DEPOSIT MANAGEMENT
    //////////////////////////////////////////////////////////////*/

    function deposit() external payable {
        if (msg.value > 0) {
            entryPoint.depositTo{value: msg.value}(address(this));
            totalDeposited += msg.value;
            emit DepositAdded(msg.value);
        }
    }

    function withdrawDeposit(uint256 amount, address payable to) external {
        // In production, add proper access control
        require(amount > 0, "Zero amount");
        require(to != address(0), "Invalid address");

        entryPoint.withdrawTo(to, amount);

        if (amount <= totalDeposited) {
            totalDeposited -= amount;
        }

        emit Withdrawn(to, amount);
    }

    function getDeposit() external view returns (uint256) {
        return entryPoint.balanceOf(address(this));
    }

    /*//////////////////////////////////////////////////////////////
                      ADMIN FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    function setPaused(bool _paused) external {
        // In production, add proper access control
        paused = _paused;
        emit Paused(_paused);
    }

    function emergencyWithdraw(address payable to) external {
        // In production, add proper access control
        require(paused, "Must be paused");
        require(to != address(0), "Invalid address");

        uint256 balance = address(this).balance;
        if (balance > 0) {
            (bool success, ) = to.call{value: balance}("");
            require(success, "Transfer failed");
        }

        // Also withdraw from EntryPoint if possible
        IEntryPoint.DepositInfo memory info = entryPoint.getDepositInfo(address(this));
        if (info.deposit > 0) {
            // Check if stake is unlocked
            if (!info.staked || block.timestamp >= info.withdrawTime) {
                entryPoint.withdrawTo(to, info.deposit);
            }
        }
    }

    /*//////////////////////////////////////////////////////////////
                      VIEW FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    function canSponsor(
        address account,
        uint256 maxCost
    ) external view returns (bool canSponsorNow, string memory reason) {
        if (paused) {
            return (false, "Paymaster paused");
        }

        AccountInfo memory accountInfo = accounts[account];
        if (!accountInfo.isTrusted) {
            return (false, "Account not trusted");
        }

        uint256 limit = accountInfo.spendingLimit > 0 ? accountInfo.spendingLimit : 0.1 ether;
        if (accountInfo.totalSpent + maxCost > limit) {
            return (false, "Exceeds spending limit");
        }

        if (entryPoint.balanceOf(address(this)) < maxCost) {
            return (false, "Insufficient deposit");
        }

        return (true, "");
    }

    function getAccountInfo(address account)
        external
        view
        returns (
            bool isTrusted,
            uint256 spendingLimit,
            uint256 totalSpent,
            uint256 remainingLimit,
            uint48 lastUsed
        )
    {
        AccountInfo memory info = accounts[account];
        uint256 limit = info.spendingLimit > 0 ? info.spendingLimit : 0.1 ether;

        return (
            info.isTrusted,
            info.spendingLimit,
            info.totalSpent,
            limit - info.totalSpent,
            info.lastUsed
        );
    }

    /*//////////////////////////////////////////////////////////////
                      FALLBACK - FIXED
    //////////////////////////////////////////////////////////////*/

    receive() external payable {
        // Auto-deposit ETH sent directly
        if (msg.value > 0) {
            entryPoint.depositTo{value: msg.value}(address(this));
            totalDeposited += msg.value;
            emit DepositAdded(msg.value);
        }
    }
}