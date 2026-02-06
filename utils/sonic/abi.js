// utils/sonic/abi.js
export const ENTRY_POINT_ABI = [
  // ✅ UPDATED: EntryPoint v0.8.28
  "function handleOps(tuple(address sender, uint256 nonce, bytes initCode, bytes callData, bytes32 accountGasLimits, uint256 preVerificationGas, bytes32 gasFees, bytes paymasterAndData, bytes signature)[] ops, address beneficiary) external",
  "function handleAggregatedOps(tuple(tuple(address sender, uint256 nonce, bytes initCode, bytes callData, bytes32 accountGasLimits, uint256 preVerificationGas, bytes32 gasFees, bytes paymasterAndData, bytes signature)[] userOps, address aggregator, bytes signature)[] opsPerAggregator, address beneficiary) external",
  "function getUserOpHash(tuple(address sender, uint256 nonce, bytes initCode, bytes callData, bytes32 accountGasLimits, uint256 preVerificationGas, bytes32 gasFees, bytes paymasterAndData, bytes signature) userOp) view returns (bytes32)",
  "function getNonce(address sender, uint192 key) view returns (uint256)",
  "function balanceOf(address account) view returns (uint256)",
  "function depositTo(address account) external payable",
  "function withdrawTo(address payable withdrawAddress, uint256 amount) external"
];

export const FACTORY_ABI = [
  // ✅ UPDATED: ProfileAccountFactory
  "function createAccount(address owner, string calldata username) external returns (address)",
  "function createAccountWithGuardians(address owner, string calldata username, address[] calldata initialGuardians) external returns (address)",
  "function computeAddress(address owner, string memory username) view returns (address)",
  "function computeAddressWithGuardians(address owner, string memory username, address[] calldata guardians) view returns (address)",
  "function canCreateAccount(address owner, string calldata username) view returns (bool, string memory)",
  "function getDeploymentData(address owner, string calldata username) view returns (address predictedAddress, bytes memory initCode, bytes32 salt)",
  "function batchCreateAccounts(address[] calldata owners, string[] calldata usernames) external returns (address[])",
  "function isAccountDeployed(address) view returns (bool)",
  "function setPaused(bool) external",
  "error AA10_AccountExists()",
  "error AA11_NicknameTaken()",
  "error AA12_InvalidNickname()",
  "error AA13_DeploymentFailed()",
  "error AA14_FactoryPaused()",
  "error AA15_NotEntryPoint()"
];

export const NICKNAME_REGISTRY_ABI = [
  // ✅ UPDATED: NicknameRegistry
  "function atomicRegister(address owner, string calldata nickname) external returns (bool)",
  "function reserveNickname(address owner, string calldata nickname) external returns (bool)",
  "function isNicknameAvailable(string calldata nickname) view returns (bool)",
  "function getNicknameOwner(string calldata nickname) view returns (address)",
  "function validateNickname(string calldata nickname) pure returns (bool)",
  "function getNicknameData(string calldata nickname) view returns (address owner, bool isReserved, uint256 reservedUntil, address reservedBy)",
  "function authorizeFactory(address factory) external",
  "function revokeFactory(address factory) external",
  "error InvalidNickname()",
  "error NicknameTaken()",
  "error NotAuthorized()",
  "error ReservationExpired()",
  "error ReservationActive()"
];

export const SMART_ACCOUNT_ABI = [
  // ✅ UPDATED: UserProfile4337
  "function validateUserOp(tuple(address sender, uint256 nonce, bytes initCode, bytes callData, bytes32 accountGasLimits, uint256 preVerificationGas, bytes32 gasFees, bytes paymasterAndData, bytes signature) userOp, bytes32 userOpHash, uint256 missingAccountFunds) external returns (uint256 validationData)",
  "function execute(address target, uint256 value, bytes calldata data) external returns (bytes memory)",
  "function sessionExecute(address target, uint256 value, bytes calldata data) external returns (bytes memory)",
  "function executeBatch(address[] calldata targets, uint256[] calldata values, bytes[] calldata data, bool continueOnFailure) external returns (bool[], bytes[])",
  "function setProfile(string calldata nickname, string calldata bio, string calldata storjUrl, uint256 pictureId) external",
  "function owner() view returns (address)",
  "function entryPoint() view returns (address)",
  "function getDeposit() view returns (uint256)",
  "function hasProfile() view returns (bool)",
  "function getGuardians() view returns (address[])",
  "function getGuardianCount() view returns (uint256)",
  "function isValidNickname(string memory nickname) pure returns (bool)",

  // Session keys
  "function addSessionKey(address key, uint48 validUntil, bytes4 allowedSelector, address targetContract) external",
  "function removeSessionKey(address key) external",
  "function sessionKeys(address) view returns (uint48 validUntil, uint48 validAfter, bytes4 allowedSelector, address targetContract, bool isActive)",

  // Guardians
  "function addGuardian(address guardian) external",
  "function removeGuardian(address guardian) external",
  "function setGuardianThreshold(uint256 newThreshold) external",
  "function emergencyRecovery(address newOwner, bytes[] calldata signatures) external",
  "function guardians(uint256) view returns (address)",
  "function isGuardian(address) view returns (bool)",
  "function guardianThreshold() view returns (uint256)",

  // Paymaster
  "function approvePaymaster(address paymaster) external",
  "function revokePaymaster(address paymaster) external",
  "function approvedPaymasters(address) view returns (bool)",

  // Profile
  "function profile() view returns (tuple(string nickname, string bio, string storjUrl, uint256 pictureId, uint256 updatedAt))",

  // ERC-1271
  "function validateSignature(bytes32 hash, bytes memory signature) view returns (bytes4)",
  "function supportsInterface(bytes4 interfaceId) view returns (bool)",

  // Errors
  "error NotOwner()",
  "error NotEntryPoint()",
  "error InvalidSignature()",
  "error InvalidSessionKey()",
  "error SessionExpired()",
  "error SelectorNotAllowed()",
  "error TargetNotAllowed()",
  "error UnapprovedPaymaster()",
  "error TransferFailed()"
];

export const PAYMASTER_ABI = [
  // ✅ NEW: VPaymaster
  "function validatePaymasterUserOp(tuple(address sender, uint256 nonce, bytes initCode, bytes callData, bytes32 accountGasLimits, uint256 preVerificationGas, bytes32 gasFees, bytes paymasterAndData, bytes signature) userOp, bytes32 userOpHash, uint256 maxCost) external returns (bytes memory context, uint256 validationData)",
  "function postOp(uint8 mode, bytes calldata context, uint256 actualGasCost, uint256 actualUserOpFeePerGas) external",
  "function deposit() external payable",
  "function withdrawDeposit(uint256 amount, address payable to) external",
  "function getDeposit() view returns (uint256)",
  "function trustAccount(address account, uint256 limit) external",
  "function untrustAccount(address account) external",
  "function canSponsor(address account, uint256 maxCost) view returns (bool canSponsorNow, string memory reason)",
  "function getAccountInfo(address account) view returns (bool isTrusted, uint256 spendingLimit, uint256 totalSpent, uint256 remainingLimit, uint48 lastUsed)",
  "function trustedFactories(address) view returns (bool)",
  "function paused() view returns (bool)",
  "function totalSponsored() view returns (uint256)",
  "function totalDeposited() view returns (uint256)"
];