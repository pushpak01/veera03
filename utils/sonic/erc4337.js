// utils/sonic/erc4337.js - FIXED VERSION (USES ENTRYPOINT HASH)
import { ethers } from "ethers";

/* ================================================================
   ENVIRONMENT CONFIGURATION
================================================================ */
const ENTRY_POINT = process.env.NEXT_PUBLIC_SONIC_ENTRY_POINT_ADDRESS;
const FACTORY = process.env.NEXT_PUBLIC_SONIC_ACCOUNT_FACTORY_ADDRESS;
const PAYMASTER = process.env.NEXT_PUBLIC_SONIC_PAYMASTER_ADDRESS;
const REGISTRY = process.env.NEXT_PUBLIC_NICKNAME_REGISTRY_ADDRESS;
const RPC_URL = process.env.SONIC_RPC_URL || "https://rpc.testnet.soniclabs.com";
const CHAIN_ID = parseInt(process.env.NEXT_PUBLIC_SONIC_CHAIN_ID || "14601");

// ✅ SONIC GAS CONSTANTS - UPDATED TO REALISTIC VALUES
const SONIC_MIN_BASE_FEE_GWEI = 55;
const SONIC_PRIORITY_FEE_WEI = 1;
const SONIC_MIN_TOTAL_WEI = ethers.parseUnits(SONIC_MIN_BASE_FEE_GWEI.toString(), "gwei") + BigInt(SONIC_PRIORITY_FEE_WEI);

console.log("🚀 Sonic ERC4337 Config:");
console.log("   EntryPoint:", ENTRY_POINT);
console.log("   Sonic Gas:", ethers.formatUnits(SONIC_MIN_TOTAL_WEI, 'gwei'), "gwei");

/* ================================================================
   PROVIDER & CONSTANTS
================================================================ */
export const sonicProvider = new ethers.JsonRpcProvider(RPC_URL);

// ✅ Factory ABI
const FACTORY_ABI = [
  "function createAccountWithUsername(address owner, string memory username) returns (address)",
  "function getAddressByUsername(address owner, string memory username) view returns (address)",
  "function canCreateWithUsername(address owner, string memory username) view returns (bool, string memory)",
  "function entryPoint() view returns (address)",
  "function nicknameRegistry() view returns (address)"
];

// ✅ Nickname Registry ABI
const REGISTRY_ABI = [
  "function isNicknameAvailable(string memory nickname) view returns (bool)",
  "function getNicknameOwner(string memory nickname) view returns (address)",
  "function getAddressNickname(address wallet) view returns (string memory)",
  "function isValidNickname(string memory nickname) pure returns (bool)",
  "function hasNickname(address wallet) view returns (bool)"
];

// ✅ SONIC ENTRYPOINT ABI v0.8.28 (Complete)
const ENTRY_POINT_ABI = [
  "function getNonce(address sender, uint192 key) view returns (uint256)",
  "function getUserOpHash(tuple(address sender, uint256 nonce, bytes initCode, bytes callData, bytes32 accountGasLimits, uint256 preVerificationGas, bytes32 gasFees, bytes paymasterAndData, bytes signature) userOp) view returns (bytes32)",
  "function handleOps(tuple(address sender, uint256 nonce, bytes initCode, bytes callData, bytes32 accountGasLimits, uint256 preVerificationGas, bytes32 gasFees, bytes paymasterAndData, bytes signature)[] ops, address beneficiary) external",
  "function depositTo(address account) external payable",
  "function getDepositInfo(address account) external view returns (tuple(uint112 deposit, bool staked, uint112 stake, uint32 unstakeDelaySec, uint48 withdrawTime) info)"
];

// ✅ Wallet ABI
const WALLET_ABI = [
  "function execute(address dest, uint256 value, bytes calldata func) external",
  "function setProfile(string memory nickname, string memory bio, string memory storjUrl, uint256 pictureId) external",
  "function setNickname(string memory nickname) external",
  "function owner() view returns (address)",
  "function entryPoint() view returns (address)",
  "function nicknameRegistry() view returns (address)"
];

/* ================================================================
   UTILITY FUNCTIONS
================================================================ */
export function normalizeAddress(addr) {
  if (!addr || !ethers.isAddress(addr)) return addr;
  return ethers.getAddress(addr);
}

const NORMALIZED_ENTRY_POINT = normalizeAddress(ENTRY_POINT);
const NORMALIZED_FACTORY = normalizeAddress(FACTORY);
const NORMALIZED_PAYMASTER = normalizeAddress(PAYMASTER);
const NORMALIZED_REGISTRY = normalizeAddress(REGISTRY);

/* ================================================================
   CORE FUNCTIONS
================================================================ */

/**
 * Check nickname availability
 */
export async function checkNicknameAvailability(nickname) {
  console.log(`🔍 Checking nickname: "${nickname}"`);

  if (!NORMALIZED_REGISTRY) {
    return { available: false, reason: "Nickname registry not configured" };
  }

  try {
    const registry = new ethers.Contract(NORMALIZED_REGISTRY, REGISTRY_ABI, sonicProvider);

    const isValid = await registry.isValidNickname(nickname);
    if (!isValid) {
      return { available: false, reason: "Invalid nickname format" };
    }

    const isAvailable = await registry.isNicknameAvailable(nickname);
    return {
      available: isAvailable,
      reason: isAvailable ? "Available" : "Nickname already taken"
    };
  } catch (error) {
    console.error("Error checking nickname:", error);
    return { available: false, reason: error.message };
  }
}

/**
 * Get account info from factory
 */
export async function getAccountInfo(owner, username) {
  console.log(`\n🔍 Getting account info for ${username}...`);

  if (!NORMALIZED_FACTORY) {
    throw new Error("Factory not configured");
  }

  const factory = new ethers.Contract(NORMALIZED_FACTORY, FACTORY_ABI, sonicProvider);

  try {
    console.log(`   Checking canCreateWithUsername...`);
    const [canCreate, reason] = await factory.canCreateWithUsername(owner, username);
    console.log(`   Result: ${canCreate}, Reason: ${reason}`);

    if (!canCreate) {
      throw new Error(`Cannot create account: ${reason}`);
    }

    console.log(`   Getting predicted address...`);
    const address = await factory.getAddressByUsername(owner, username);
    const normalizedAddress = normalizeAddress(address);
    console.log(`   Predicted address: ${normalizedAddress}`);

    console.log(`   Checking if wallet exists...`);
    const code = await sonicProvider.getCode(normalizedAddress);
    const exists = code !== '0x';
    console.log(`   Wallet exists: ${exists}`);

    let initCode = "0x";
    if (!exists) {
      console.log("   Building initCode for deployment...");
      const createCalldata = factory.interface.encodeFunctionData(
        "createAccountWithUsername",
        [owner, username]
      );
      initCode = ethers.concat([
        ethers.getBytes(NORMALIZED_FACTORY),
        ethers.getBytes(createCalldata)
      ]);
    }

    return {
      address: normalizedAddress,
      initCode,
      exists,
      factory: NORMALIZED_FACTORY,
      registry: NORMALIZED_REGISTRY
    };

  } catch (error) {
    console.error("❌ Error getting account info:", error.message);
    throw error;
  }
}

/**
 * Get nonce from EntryPoint
 */
export async function getNonce(senderAddress, key = 0) {
  try {
    const entryPoint = new ethers.Contract(NORMALIZED_ENTRY_POINT, ENTRY_POINT_ABI, sonicProvider);
    const nonce = await entryPoint.getNonce(senderAddress, key);
    return nonce;
  } catch (error) {
    console.log("⚠️ Could not get nonce, using 0");
    return 0n;
  }
}

/**
 * Build UserOperation for Sonic v0.8.0 (Packed format)
 */
export async function buildUserOp({ sender, initCode, callData, nonce }) {
  console.log("\n🔧 Building UserOperation for Sonic v0.8.0...");

  const normalizedSender = normalizeAddress(sender);

  // ✅ SONIC GAS: 55 Gwei + 1 wei
  const maxPriorityFeePerGas = BigInt(SONIC_PRIORITY_FEE_WEI);
  const maxFeePerGas = SONIC_MIN_TOTAL_WEI;

  console.log(`✅ Sonic Gas Set:`);
  console.log(`   maxFeePerGas: ${ethers.formatUnits(maxFeePerGas, 'gwei')} gwei`);
  console.log(`   maxPriorityFeePerGas: ${maxPriorityFeePerGas} wei`);

  // Gas limits
  const hasInitCode = initCode && initCode !== "0x";
  const gasLimits = hasInitCode ? {
    // For deployment (create account)
    callGasLimit: 300000n,        // 0.3M
    verificationGasLimit: 200000n,  // 0.2M
    preVerificationGas: 50000n      // 0.05M
  } : {
    // For regular operation (account already deployed)
    callGasLimit: 200000n,        // 0.2M
    verificationGasLimit: 100000n,  // 0.1M
    preVerificationGas: 30000n      // 0.03M
  };

  console.log(`✅ REALISTIC Gas Limits:`);
  console.log(`   callGasLimit: ${gasLimits.callGasLimit}`);
  console.log(`   verificationGasLimit: ${gasLimits.verificationGasLimit}`);
  console.log(`   preVerificationGas: ${gasLimits.preVerificationGas}`);

  // Paymaster data (without signature initially)
  const validUntil = Math.floor(Date.now() / 1000) + 3600;
  const validAfter = Math.floor(Date.now() / 1000);
  const validUntilHex = ethers.toBeHex(validUntil).slice(2).padStart(12, '0');
  const validAfterHex = ethers.toBeHex(validAfter).slice(2).padStart(12, '0');
  const paymasterAndData = ethers.concat([
    NORMALIZED_PAYMASTER,
    "0x" + validUntilHex,
    "0x" + validAfterHex,
    "0x" + "00".repeat(65) // placeholder for signature
  ]);

  // ✅ Sonic v0.8.0 uses PACKED format
  const userOp = {
    sender: normalizedSender,
    nonce: ethers.toBeHex(nonce),
    initCode: initCode || "0x",
    callData: callData || "0x",
    // Packed fields for v0.8.0
    accountGasLimits: ethers.solidityPacked(
      ["uint128", "uint128"],
      [gasLimits.verificationGasLimit, gasLimits.callGasLimit]  // verification first, then call
    ),
    preVerificationGas: ethers.toBeHex(gasLimits.preVerificationGas),
    gasFees: ethers.solidityPacked(
      ["uint128", "uint128"],
      [maxPriorityFeePerGas, maxFeePerGas]  // priority first, then max
    ),
    paymasterAndData,
    signature: "0x"
  };

  console.log('✅ Sonic v0.8.0 UserOp Built:');
  console.log('   accountGasLimits:', userOp.accountGasLimits);
  console.log('   gasFees:', userOp.gasFees);
  console.log('   Max cost estimate:', ethers.formatEther(
    BigInt(gasLimits.callGasLimit + gasLimits.verificationGasLimit + gasLimits.preVerificationGas) * maxFeePerGas
  ), 'ETH');

  return userOp;
}

/**
 * Calculate UserOp hash using EntryPoint's method (IMPORTANT: Use EntryPoint's hash!)
 */
export async function getUserOpHash(userOp) {
  console.log("\n🔢 Calculating UserOp hash...");

  try {
    const entryPoint = new ethers.Contract(NORMALIZED_ENTRY_POINT, ENTRY_POINT_ABI, sonicProvider);

    // ✅ CRITICAL: Use EntryPoint's getUserOpHash to ensure hash matches!
    console.log('📞 Calling EntryPoint.getUserOpHash...');
    const hash = await entryPoint.getUserOpHash(userOp);
    console.log(`✅ UserOp Hash (from EntryPoint): ${hash}`);
    return hash;

  } catch (error) {
    console.error("❌ EntryPoint.getUserOpHash failed:", error);
    console.log("⚠️ Falling back to manual calculation...");

    // Manual fallback calculation (try different packing orders)
    return calculateUserOpHashManually(userOp);
  }
}

/**
 * Manual UserOp hash calculation (fallback)
 */
function calculateUserOpHashManually(userOp) {
  console.log('⚠️ WARNING: Using manual hash calculation - may not match EntryPoint!');

  try {
    // PackedUserOperation encoding for v0.8.0
    const packedUserOp = ethers.AbiCoder.defaultAbiCoder().encode(
      [
        "address",  // sender
        "uint256",  // nonce
        "bytes",    // initCode
        "bytes",    // callData
        "bytes32",  // accountGasLimits
        "uint256",  // preVerificationGas
        "bytes32",  // gasFees
        "bytes",    // paymasterAndData
        "bytes"     // signature
      ],
      [
        userOp.sender,
        userOp.nonce,
        userOp.initCode,
        userOp.callData,
        userOp.accountGasLimits,
        userOp.preVerificationGas,
        userOp.gasFees,
        userOp.paymasterAndData,
        "0x" // signature excluded from hash
      ]
    );

    const userOpHash = ethers.keccak256(packedUserOp);

    // Hash with EntryPoint address and chainId
    const chainId = CHAIN_ID;
    const finalHash = ethers.keccak256(
      ethers.AbiCoder.defaultAbiCoder().encode(
        ["bytes32", "address", "uint256"],
        [userOpHash, NORMALIZED_ENTRY_POINT, chainId]
      )
    );

    console.log(`✅ UserOp Hash (manual): ${finalHash}`);
    console.log('⚠️ Note: Manual hash may differ from EntryPoint calculation!');
    return finalHash;

  } catch (error) {
    console.error("❌ Manual hash calculation failed:", error);
    throw new Error("Failed to calculate UserOp hash");
  }
}

/**
 * Sign UserOp hash with Ethereum prefix (matches Solidity)
 */
export async function signUserOpHash(userOpHash, signer) {
    console.log(`\n✍️ Signing UserOp hash with Ethereum prefix...`);
    console.log(`   Hash to sign: ${userOpHash}`);

    try {
        // In Solidity we hash with: keccak256("\x19Ethereum Signed Message:\n32" + userOpHash)
        // Ethers.js signMessage() already does this prefixing automatically

        console.log(`   Signer address: ${await signer.getAddress()}`);
        const signature = await signer.signMessage(ethers.getBytes(userOpHash));

        console.log(`✅ ECDSA signature created: ${signature.slice(0, 30)}...`);
        console.log(`   Signature length: ${(signature.length - 2) / 2} bytes`);

        // Verify the signature
        const recoveredAddress = ethers.verifyMessage(
            ethers.getBytes(userOpHash),
            signature
        );
        console.log(`   Recovered address: ${recoveredAddress}`);
        console.log(`   Matches signer: ${recoveredAddress.toLowerCase() === (await signer.getAddress()).toLowerCase() ? '✅ YES' : '❌ NO'}`);

        return signature;

    } catch (error) {
        console.error("❌ Failed to sign UserOp hash:", error);
        throw new Error(`Signing failed: ${error.message}`);
    }
}

/**
 * Add paymaster signature to UserOperation
 */
export async function addPaymasterSignature(userOp, userOpHash, paymasterSigner) {
  console.log(`\n💰 Adding paymaster signature...`);
  console.log(`   UserOp hash: ${userOpHash}`);

  try {
    // Sign the hash with paymaster
    console.log(`   Paymaster signer: ${await paymasterSigner.getAddress()}`);
    const paymasterSig = await signUserOpHash(userOpHash, paymasterSigner);

    // Extract timestamps from existing paymasterAndData
    const currentPaymasterAndData = userOp.paymasterAndData;
    if (!currentPaymasterAndData || currentPaymasterAndData.length < 138) {
      throw new Error("Invalid paymasterAndData format");
    }

    // Keep first 44 bytes (paymaster + validUntil + validAfter)
    const prefix = currentPaymasterAndData.slice(0, 90); // 0x + 20 bytes + 12 + 12 = 45 bytes * 2 = 90 chars

    // Replace signature part with actual signature
    const sigHex = paymasterSig.startsWith('0x') ? paymasterSig.slice(2) : paymasterSig;

    // Ensure signature is 65 bytes (130 hex chars)
    if (sigHex.length !== 130) {
      throw new Error(`Invalid signature length: ${sigHex.length} chars, expected 130`);
    }

    const newPaymasterAndData = prefix + sigHex;

    console.log(`✅ Paymaster signature added`);
    console.log(`   New paymasterAndData length: ${(newPaymasterAndData.length - 2) / 2} bytes`);

    return {
      ...userOp,
      paymasterAndData: newPaymasterAndData
    };

  } catch (error) {
    console.error("❌ Failed to add paymaster signature:", error);
    throw error;
  }
}

/**
 * Build call data for profile creation
 */
export function encodeProfileCreation(nickname, bio = "", storjUrl = "", pictureId = 1) {
  try {
    const walletInterface = new ethers.Interface(WALLET_ABI);
    return walletInterface.encodeFunctionData("setProfile", [
      nickname,
      bio,
      storjUrl,
      pictureId
    ]);
  } catch (error) {
    console.error("❌ Failed to encode profile creation:", error);
    throw error;
  }
}

/**
 * Get user's nickname from registry
 */
export async function getUserNickname(walletAddress) {
  if (!NORMALIZED_REGISTRY) return "";

  try {
    const registry = new ethers.Contract(NORMALIZED_REGISTRY, REGISTRY_ABI, sonicProvider);
    const nickname = await registry.getAddressNickname(walletAddress);
    return nickname;
  } catch (error) {
    console.log("⚠️ Could not get nickname:", error.message);
    return "";
  }
}

/**
 * Check if nickname is owned by user
 */
export async function isNicknameOwnedByUser(nickname, walletAddress) {
  if (!NORMALIZED_REGISTRY) return false;

  try {
    const registry = new ethers.Contract(NORMALIZED_REGISTRY, REGISTRY_ABI, sonicProvider);
    const owner = await registry.getNicknameOwner(nickname);
    return owner.toLowerCase() === walletAddress.toLowerCase();
  } catch (error) {
    console.log("⚠️ Could not check nickname ownership:", error.message);
    return false;
  }
}

/**
 * Send UserOperation to bundler
 */
export async function sendUserOperation(userOp, bundlerUrl = null) {
  console.log("\n📤 Sending UserOperation to bundler...");

  const bundlerRpc = bundlerUrl || process.env.SONIC_BUNDLER_URL || "http://localhost:4337/";
  const bundler = new ethers.JsonRpcProvider(bundlerRpc);

  try {
    // Verify bundler connection
    const chainId = await bundler.send("eth_chainId", []);
    console.log("   ✅ Bundler connected, chainId:", parseInt(chainId));

    // Prepare UserOperation for bundler
    const userOpForBundler = {
      sender: userOp.sender,
      nonce: userOp.nonce,
      initCode: userOp.initCode,
      callData: userOp.callData,
      accountGasLimits: userOp.accountGasLimits,
      preVerificationGas: userOp.preVerificationGas,
      gasFees: userOp.gasFees,
      paymasterAndData: userOp.paymasterAndData,
      signature: userOp.signature,
      // Include unpacked fields for compatibility
      callGasLimit: ethers.toBeHex(ethers.dataSlice(userOp.accountGasLimits, 16)),
      verificationGasLimit: ethers.toBeHex(ethers.dataSlice(userOp.accountGasLimits, 0, 16)),
      maxFeePerGas: ethers.toBeHex(ethers.dataSlice(userOp.gasFees, 16)),
      maxPriorityFeePerGas: ethers.toBeHex(ethers.dataSlice(userOp.gasFees, 0, 16))
    };

    console.log("   Sending to EntryPoint:", NORMALIZED_ENTRY_POINT);
    console.log("   Gas limits:", {
      callGasLimit: userOpForBundler.callGasLimit,
      verificationGasLimit: userOpForBundler.verificationGasLimit,
      preVerificationGas: userOpForBundler.preVerificationGas
    });

    // Send to bundler
    console.log("   📨 Calling eth_sendUserOperation...");
    const userOpHash = await bundler.send("eth_sendUserOperation", [
      userOpForBundler,
      NORMALIZED_ENTRY_POINT
    ]);

    console.log("\n✅ UserOperation submitted!");
    console.log("   UserOp Hash:", userOpHash);

    return userOpHash;

  } catch (error) {
    console.error("❌ Failed to send UserOperation:");
    console.error("   Error:", error.message);

    if (error.error) {
      console.error("   RPC Error:", error.error.message);
      if (error.error.data) {
        console.error("   Error data:", JSON.stringify(error.error.data, null, 2));
      }
    }

    if (error.payload) {
      console.error("   Payload method:", error.payload.method);
    }

    throw error;
  }
}

/**
 * Get UserOperation receipt
 */
export async function getUserOperationReceipt(userOpHash, bundlerUrl = null) {
  const bundlerRpc = bundlerUrl || process.env.SONIC_BUNDLER_URL || "http://localhost:4337/";
  const bundler = new ethers.JsonRpcProvider(bundlerRpc);

  try {
    const receipt = await bundler.send("eth_getUserOperationReceipt", [userOpHash]);
    return receipt;
  } catch (error) {
    console.log("⚠️ Could not get receipt:", error.message);
    return null;
  }
}

/* ================================================================
   MAIN PROFILE CREATION FUNCTION
================================================================ */

/**
 * Complete gasless profile creation flow
 */
export async function createGaslessProfile(ownerSigner, paymasterSigner, username, nickname, bio = "", storjUrl = "", pictureId = 1) {
  console.log('\n' + '='.repeat(60));
  console.log('🚀 Gasless Profile Creation for Sonic v0.8.0 - SECURE');
  console.log('='.repeat(60));

  console.log(`Creating profile with:`);
  console.log(`   Username: ${username}`);
  console.log(`   Nickname: ${nickname}`);
  console.log(`   Bio: ${bio || '(empty)'}`);
  console.log(`   Storj URL: ${storjUrl || '(empty)'}`);
  console.log(`   Picture ID: ${pictureId}`);

  console.log('\n1. ✅ Validating inputs...');

  // Validate inputs
  if (!username || !nickname) {
    throw new Error('Username and nickname are required');
  }

  console.log('\n2. 🔐 Creating owner wallet securely...');
  const ownerAddress = await ownerSigner.getAddress();
  console.log(`   Owner address: ${ownerAddress}`);

  console.log('\n3. 🔍 Checking nickname availability...');
  const nicknameCheck = await checkNicknameAvailability(nickname);
  if (!nicknameCheck.available) {
    throw new Error(`Nickname "${nickname}" not available: ${nicknameCheck.reason}`);
  }
  console.log(`   ✅ Nickname available`);

  console.log('\n4. 🔍 Getting smart account info...');
  const accountInfo = await getAccountInfo(ownerAddress, username);
  console.log(`   Smart account address: ${accountInfo.address}`);
  console.log(`   Needs deployment: ${accountInfo.initCode !== '0x' ? '✅ YES' : '❌ NO'}`);

  console.log('\n5. 🔢 Getting nonce...');
  const nonce = await getNonce(accountInfo.address);
  console.log(`   Nonce: ${nonce}`);

  console.log('\n6. 📝 Building call data...');
  const callData = encodeProfileCreation(nickname, bio, storjUrl, pictureId);
  console.log(`   Call data length: ${(callData.length - 2) / 2} bytes`);

  console.log('\n7. 🏗️ Building UserOperation...');
  const userOp = await buildUserOp({
    sender: accountInfo.address,
    initCode: accountInfo.initCode,
    callData,
    nonce
  });

  console.log('\n8. 🔢 Calculating UserOp hash...');
  const userOpHash = await getUserOpHash(userOp);
  console.log(`   UserOp Hash: ${userOpHash}`);

  console.log('\n9. ✍️ Adding user ECDSA signature...');
  const userSignature = await signUserOpHash(userOpHash, ownerSigner);
  const signedUserOp = {
    ...userOp,
    signature: userSignature
  };
  console.log(`   ✅ User signature added`);

  console.log('\n10. 💰 Adding paymaster signature...');
  const finalUserOp = await addPaymasterSignature(signedUserOp, userOpHash, paymasterSigner);
  console.log(`   ✅ Paymaster signature added`);

  console.log('\n11. 📤 Sending to bundler...');
  const submittedHash = await sendUserOperation(finalUserOp);

  console.log('\n' + '='.repeat(60));
  console.log('🎉 PROFILE CREATION INITIATED SUCCESSFULLY!');
  console.log('='.repeat(60));
  console.log(`Smart Account: ${accountInfo.address}`);
  console.log(`UserOp Hash: ${submittedHash}`);
  console.log(`Owner: ${ownerAddress}`);
  console.log(`Username: ${username}`);
  console.log(`Nickname: ${nickname}`);
  console.log('\n⏳ Waiting for transaction confirmation...');

  // Wait for receipt
  let receipt = null;
  let attempts = 0;
  const maxAttempts = 30; // 30 seconds max

  while (!receipt && attempts < maxAttempts) {
    await new Promise(resolve => setTimeout(resolve, 1000));
    receipt = await getUserOperationReceipt(submittedHash);
    attempts++;

    if (attempts % 5 === 0) {
      console.log(`   Still waiting... (${attempts}s)`);
    }
  }

  if (receipt) {
    console.log('\n✅ PROFILE CREATION CONFIRMED!');
    console.log(`   Transaction Hash: ${receipt.transactionHash}`);
    console.log(`   Block Number: ${receipt.blockNumber}`);
    console.log(`   Success: ${receipt.success ? '✅ YES' : '❌ NO'}`);

    if (!receipt.success && receipt.revertReason) {
      console.log(`   Revert Reason: ${receipt.revertReason}`);
    }
  } else {
    console.log('\n⚠️ Could not get receipt within timeout');
    console.log(`   UserOp Hash: ${submittedHash}`);
    console.log(`   Check status later using this hash`);
  }

  return {
    smartAccount: accountInfo.address,
    userOpHash: submittedHash,
    receipt,
    username,
    nickname
  };
}

/* ================================================================
   EXPORT
================================================================ */
export const sonicERC4337 = {
  // Address helpers
  normalizeAddress,

  // Nickname functions
  checkNicknameAvailability,
  getUserNickname,
  isNicknameOwnedByUser,

  // Profile encoding
  encodeProfileCreation,

  // Account functions
  getAccountInfo,
  getNonce,

  // UserOperation functions
  buildUserOp,
  getUserOpHash,
  sendUserOperation,
  getUserOperationReceipt,

  // Signature functions
  signUserOpHash,
  addPaymasterSignature,

  // Main flow
  createGaslessProfile,

  // Utility functions
  getProvider: () => sonicProvider,
  getFactoryAddress: () => NORMALIZED_FACTORY,
  getEntryPointAddress: () => NORMALIZED_ENTRY_POINT,
  getPaymasterAddress: () => NORMALIZED_PAYMASTER,
  getRegistryAddress: () => NORMALIZED_REGISTRY,
  getChainId: () => CHAIN_ID,

  // Sonic gas constants
  getSonicGasRequirements: () => ({
    minBaseFeeGwei: SONIC_MIN_BASE_FEE_GWEI,
    priorityFeeWei: SONIC_PRIORITY_FEE_WEI,
    minTotalWei: SONIC_MIN_TOTAL_WEI,
    minTotalHex: ethers.toBeHex(SONIC_MIN_TOTAL_WEI),
    description: `Sonic minimum: ${SONIC_MIN_BASE_FEE_GWEI} Gwei base fee + ${SONIC_PRIORITY_FEE_WEI} wei priority fee`
  })
};