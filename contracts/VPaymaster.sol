// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@account-abstraction/contracts/interfaces/IEntryPoint.sol";
import "@account-abstraction/contracts/interfaces/IPaymaster.sol";
import "@account-abstraction/contracts/interfaces/IStakeManager.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title VPaymaster - Secure Gas sponsorship with Spending Limits
 */
contract VPaymaster is IPaymaster, Ownable {
    IEntryPoint public immutable entryPoint;

    // Trust management
    mapping(address => bool) public trustedFactories;
    mapping(address => bool) public trustedAccounts;

    // Spending limits (added security)
    mapping(address => uint256) public spendingLimits;
    mapping(address => uint256) public totalSpent;
    uint256 public defaultSpendingLimit = 0.1 ether;

    // Stats
    uint256 public totalSponsored;
    uint256 public totalDeposited;

    // Events
    event PaymasterSponsored(address indexed user, uint256 maxCost, address indexed paymaster);
    event FactoryTrusted(address indexed factory);
    event FactoryUntrusted(address indexed factory);
    event AccountTrusted(address indexed account);
    event AccountUntrusted(address indexed account);
    event SpendingLimitSet(address indexed account, uint256 limit);
    event DepositAdded(uint256 amount);
    event Withdrawn(address to, uint256 amount);
    event StakeAdded(uint256 amount, uint32 unstakeDelay);
    event StakeUnlocked();
    event StakeWithdrawn(address to);

    constructor(IEntryPoint _entryPoint, address initialOwner) Ownable(initialOwner) {
        entryPoint = _entryPoint;
    }

    // ============ PAYMASTER FUNCTIONS ============

    /**
     * @dev Validate paymaster userOp with spending limits
     */
    function validatePaymasterUserOp(
        PackedUserOperation calldata userOp,
        bytes32 userOpHash,
        uint256 maxCost
    ) external override returns (bytes memory context, uint256 validationData) {
        require(msg.sender == address(entryPoint), "Only EntryPoint");

        address sender = userOp.sender;

        // Check if account is trusted
        bool isTrusted = trustedAccounts[sender] || _isFromTrustedFactory(userOp);
        require(isTrusted, "Account not trusted");

        // Check spending limit
        uint256 limit = spendingLimits[sender] > 0 ? spendingLimits[sender] : defaultSpendingLimit;
        require(totalSpent[sender] + maxCost <= limit, "Exceeds spending limit");

        // Update tracking
        totalSpent[sender] += maxCost;
        totalSponsored += maxCost;

        validationData = 0;
        context = abi.encode(sender, maxCost);

        emit PaymasterSponsored(sender, maxCost, address(this));

        return (context, validationData);
    }

    /**
     * @dev Post-operation handler
     */
    function postOp(
        PostOpMode mode,
        bytes calldata context,
        uint256 actualGasCost,
        uint256 actualUserOpFeePerGas
    ) external override {
        require(msg.sender == address(entryPoint), "Only EntryPoint");

        // Decode context
        (address user, uint256 maxCost) = abi.decode(context, (address, uint256));

        // Verify actual cost doesn't exceed max
        require(actualGasCost <= maxCost, "Gas cost exceeds maximum");

        // Optional refund or penalty logic can be added here
    }

    /**
     * @dev Check if userOp is from trusted factory
     */
    function _isFromTrustedFactory(PackedUserOperation calldata userOp)
        internal
        view
        returns (bool)
    {
        if (userOp.initCode.length == 0) return false;

        // Extract factory address from initCode
        address factory;
        bytes memory initCode = userOp.initCode;

        // initCode format: factory address (20 bytes) + calldata
        assembly {
            factory := shr(96, mload(add(initCode, 32)))
        }

        return trustedFactories[factory];
    }

    // ============ TRUST MANAGEMENT ============

    function trustFactory(address factory) external onlyOwner {
        trustedFactories[factory] = true;
        emit FactoryTrusted(factory);
    }

    function untrustFactory(address factory) external onlyOwner {
        trustedFactories[factory] = false;
        emit FactoryUntrusted(factory);
    }

    function trustAccount(address account) external onlyOwner {
        trustedAccounts[account] = true;
        emit AccountTrusted(account);
    }

    function untrustAccount(address account) external onlyOwner {
        trustedAccounts[account] = false;
        emit AccountUntrusted(account);
    }

    function setSpendingLimit(address account, uint256 limit) external onlyOwner {
        spendingLimits[account] = limit;
        emit SpendingLimitSet(account, limit);
    }

    function setDefaultSpendingLimit(uint256 limit) external onlyOwner {
        defaultSpendingLimit = limit;
    }

    function resetSpending(address account) external onlyOwner {
        totalSpent[account] = 0;
    }

    function isAccountTrusted(address account) external view returns (bool) {
        return trustedAccounts[account];
    }

    function isFactoryTrusted(address factory) external view returns (bool) {
        return trustedFactories[factory];
    }

    function getRemainingSpending(address account) external view returns (uint256) {
        uint256 limit = spendingLimits[account] > 0 ? spendingLimits[account] : defaultSpendingLimit;
        return limit - totalSpent[account];
    }

    // ============ DEPOSIT & STAKE MANAGEMENT ============

    /**
     * @dev Deposit ETH to EntryPoint for gas
     */
    function depositToEntryPoint() external payable onlyOwner {
        entryPoint.depositTo{value: msg.value}(address(this));
        totalDeposited += msg.value;
        emit DepositAdded(msg.value);
    }

    /**
     * @dev Withdraw from EntryPoint
     */
    function withdrawFromEntryPoint(uint256 amount) external onlyOwner {
        entryPoint.withdrawTo(payable(owner()), amount);
        totalDeposited -= amount;
        emit Withdrawn(owner(), amount);
    }

    /**
     * @dev Add stake to EntryPoint
     */
    function addStake(uint32 unstakeDelay) external payable onlyOwner {
        entryPoint.addStake{value: msg.value}(unstakeDelay);
        emit StakeAdded(msg.value, unstakeDelay);
    }

    /**
     * @dev Get deposit info from EntryPoint
     */
    function getEntryPointDepositInfo() external view returns (
        uint256 depositAmount,
        bool isStaked,
        uint256 stakeAmount,
        uint32 unstakeDelaySec
    ) {
        IStakeManager.DepositInfo memory info = entryPoint.getDepositInfo(address(this));
        depositAmount = info.deposit;
        isStaked = info.staked;
        stakeAmount = info.stake;
        unstakeDelaySec = info.unstakeDelaySec;
    }

    /**
     * @dev Unlock stake
     */
    function unlockStake() external onlyOwner {
        entryPoint.unlockStake();
        emit StakeUnlocked();
    }

    /**
     * @dev Withdraw stake
     */
    function withdrawStake(address payable withdrawAddress) external onlyOwner {
        entryPoint.withdrawStake(withdrawAddress);
        emit StakeWithdrawn(withdrawAddress);
    }

    // ============ EMERGENCY & UTILITY ============

    /**
     * @dev Emergency withdraw contract balance
     */
    function emergencyWithdraw() external onlyOwner {
        uint256 balance = address(this).balance;
        payable(owner()).transfer(balance);
        emit Withdrawn(owner(), balance);
    }

    /**
     * @dev Get contract balance
     */
    function getBalance() external view returns (uint256) {
        return address(this).balance;
    }

    /**
     * @dev Get EntryPoint address
     */
    function getEntryPoint() external view returns (address) {
        return address(entryPoint);
    }

    /**
     * @dev Get stats
     */
    function getStats() external view returns (
        uint256 deposited,
        uint256 sponsored,
        uint256 contractBalance
    ) {
        deposited = totalDeposited;
        sponsored = totalSponsored;
        contractBalance = address(this).balance;
    }

    /**
     * @dev Receive ETH
     */
    receive() external payable {}
}