// utils/sonic/erc4337.js
import { ethers } from "ethers";
import {
  FACTORY_ABI,
  NICKNAME_REGISTRY_ABI,
  SMART_ACCOUNT_ABI,
  ENTRY_POINT_ABI,
  PAYMASTER_ABI
} from './abi.js';

// ============ CONFIGURATION ============
const ENTRY_POINT = process.env.NEXT_PUBLIC_SONIC_ENTRY_POINT_ADDRESS;
const FACTORY = process.env.NEXT_PUBLIC_SONIC_ACCOUNT_FACTORY_ADDRESS;
const NICKNAME_REGISTRY = process.env.NEXT_PUBLIC_NICKNAME_REGISTRY_ADDRESS;
const RPC_URL = process.env.NEXT_PUBLIC_SONIC_CHAIN_RPC;
const CHAIN_ID = 14601; // Sonic testnet

// ============ HELPER FUNCTIONS ============
function getBytesLength(data) {
  if (!data || data === "0x") return 0;
  return (data.length - 2) / 2;
}

// ============ PROVIDER & UTILITIES ============
export const sonicProvider = new ethers.JsonRpcProvider(RPC_URL);

export function normalizeAddress(address) {
  if (!address || !ethers.isAddress(address)) return address;
  return ethers.getAddress(address);
}

// ============ MISSING FUNCTIONS - ADDED ============

// ✅ Alias for encodeProfileCreation (without "Call")
export function encodeProfileCreation(params) {
  return encodeProfileCreationCall(params);
}

// ✅ Send UserOperation to bundler or EntryPoint
export async function sendUserOperation(signedUserOp, bundlerUrl = null, signer = null) {
  try {
    console.log("📤 Sending UserOperation...");

    // Option 1: Direct to EntryPoint (if no bundler URL)
    if (!bundlerUrl) {
      if (!signer) {
        throw new Error("Signer required for direct EntryPoint submission");
      }

      const entryPoint = new ethers.Contract(ENTRY_POINT, ENTRY_POINT_ABI, signer);
      const beneficiary = await signer.getAddress();
      const tx = await entryPoint.handleOps([signedUserOp], beneficiary);

      console.log("✅ UserOperation sent directly to EntryPoint:", tx.hash);
      return {
        success: true,
        hash: tx.hash,
        method: 'direct',
        transactionHash: tx.hash
      };
    }

    // Option 2: Send to bundler RPC
    const response = await fetch(bundlerUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'eth_sendUserOperation',
        params: [signedUserOp, ENTRY_POINT]
      })
    });

    const result = await response.json();

    if (result.error) {
      throw new Error(`Bundler error: ${JSON.stringify(result.error)}`);
    }

    console.log("✅ UserOperation sent to bundler:", result.result);
    return {
      success: true,
      userOpHash: result.result,
      method: 'bundler'
    };
  } catch (error) {
    console.error('❌ sendUserOperation failed:', error);
    throw error;
  }
}

// ✅ Add Paymaster Signature/Data
export async function addPaymasterSignature(userOp, paymasterData) {
  try {
    console.log("🔧 Adding paymaster data to UserOperation");

    if (!paymasterData || paymasterData === "0x") {
      return userOp;
    }

    // Ensure paymasterData is properly formatted
    const formattedPaymasterData = paymasterData.startsWith("0x")
      ? paymasterData
      : `0x${paymasterData}`;

    return {
      ...userOp,
      paymasterAndData: formattedPaymasterData
    };
  } catch (error) {
    console.error('❌ addPaymasterSignature failed:', error);
    throw error;
  }
}

// ✅ Get UserOperation Receipt
export async function getUserOperationReceipt(userOpHash, maxAttempts = 30, interval = 2000) {
  try {
    console.log(`🔍 Checking receipt for UserOp: ${userOpHash}`);

    const entryPoint = new ethers.Contract(ENTRY_POINT, ENTRY_POINT_ABI, sonicProvider);

    // Poll for events
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const filter = entryPoint.filters.UserOperationEvent(userOpHash);
      const events = await entryPoint.queryFilter(filter, -10); // Check last 10 blocks

      if (events.length > 0) {
        const event = events[0];
        console.log("✅ Found UserOperation receipt");
        return {
          success: true,
          found: true,
          event: {
            userOpHash: event.args.userOpHash,
            sender: event.args.sender,
            paymaster: event.args.paymaster,
            nonce: event.args.nonce.toString(),
            success: event.args.success,
            actualGasCost: event.args.actualGasCost.toString(),
            actualGasUsed: event.args.actualGasUsed.toString()
          },
          transactionHash: event.transactionHash,
          blockNumber: event.blockNumber,
          attempts: attempt + 1
        };
      }

      // Wait before next attempt
      if (attempt < maxAttempts - 1) {
        await new Promise(resolve => setTimeout(resolve, interval));
      }
    }

    console.log("⚠️ UserOperation receipt not found after polling");
    return {
      success: true,
      found: false,
      message: "Receipt not found after polling"
    };
  } catch (error) {
    console.error('❌ getUserOperationReceipt failed:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

// ✅ Estimate Gas for UserOperation
export async function estimateUserOperationGas(userOp) {
  try {
    console.log("🧮 Estimating gas for UserOperation");

    // Simple estimation based on operation type
    const hasInitCode = userOp.initCode && userOp.initCode !== "0x";
    const hasPaymaster = userOp.paymasterAndData && userOp.paymasterAndData !== "0x";

    const basePreVerificationGas = 50000n;
    const baseVerificationGas = hasInitCode ? 200000n : 150000n;
    const baseCallGas = 200000n;

    // Add extra for paymaster
    const paymasterVerificationGas = hasPaymaster ? 100000n : 0n;
    const paymasterPostOpGas = hasPaymaster ? 50000n : 0n;

    return {
      preVerificationGas: basePreVerificationGas,
      verificationGas: baseVerificationGas + paymasterVerificationGas,
      callGas: baseCallGas,
      paymasterVerificationGas,
      paymasterPostOpGas,
      total: basePreVerificationGas + baseVerificationGas + baseCallGas + paymasterVerificationGas + paymasterPostOpGas
    };
  } catch (error) {
    console.error('❌ estimateUserOperationGas failed:', error);
    throw error;
  }
}

// ✅ Build Complete UserOperation (all-in-one)
export async function buildCompleteUserOperation(params) {
  try {
    const { sender, callData, initCode = "0x", signer, paymaster = null } = params;

    console.log("🏗️ Building complete UserOperation...");

    if (!signer) {
      throw new Error("Signer required for building complete UserOperation");
    }

    // Get nonce
    const entryPoint = new ethers.Contract(ENTRY_POINT, ENTRY_POINT_ABI, sonicProvider);
    const nonce = await entryPoint.getNonce(sender, 0);

    console.log(`📝 Using nonce: ${nonce}`);

    // Build UserOperation
    const userOp = await buildUserOperation({
      sender,
      initCode,
      callData,
      nonce,
      paymaster
    });

    // Sign UserOperation
    const signedUserOp = await signUserOperation(userOp, signer);

    console.log("✅ Complete UserOperation built and signed");

    return signedUserOp;
  } catch (error) {
    console.error('❌ buildCompleteUserOperation failed:', error);
    throw error;
  }
}

// ============ CORE FUNCTIONS ============

export async function checkNicknameAvailability(nickname) {
  try {
    const registry = new ethers.Contract(NICKNAME_REGISTRY, NICKNAME_REGISTRY_ABI, sonicProvider);
    const isValid = await registry.validateNickname(nickname);
    if (!isValid) {
      return { available: false, reason: "Invalid nickname format" };
    }
    const isAvailable = await registry.isNicknameAvailable(nickname);
    return {
      available: isAvailable,
      reason: isAvailable ? "Nickname available" : "Nickname already taken"
    };
  } catch (error) {
    console.error("❌ Error checking nickname:", error);
    return { available: false, reason: error.message };
  }
}

export async function isNicknameOwnedByUser(nickname, walletAddress) {
  try {
    const NICKNAME_REGISTRY = process.env.NEXT_PUBLIC_NICKNAME_REGISTRY_ADDRESS;
    const registry = new ethers.Contract(NICKNAME_REGISTRY, REGISTRY_ABI, sonicProvider);

    const nicknameOwner = await registry.getNicknameOwner(nickname);
    return normalizeAddress(nicknameOwner) === normalizeAddress(walletAddress);
  } catch (error) {
    console.error("Error checking nickname ownership:", error);
    return false;
  }
}

export async function getSmartAccountInfo(ownerAddress, nickname) {
  try {
    const factory = new ethers.Contract(FACTORY, FACTORY_ABI, sonicProvider);
    const [canCreate, reason] = await factory.canCreateAccount(ownerAddress, nickname);
    if (!canCreate) throw new Error(`Cannot create account: ${reason}`);

    const predictedAddress = await factory.computeAddress(ownerAddress, nickname);
    const normalizedAddress = normalizeAddress(predictedAddress);
    const code = await sonicProvider.getCode(normalizedAddress);
    const exists = code !== "0x";

    let initCode = "0x";
    if (!exists) {
      const createCalldata = factory.interface.encodeFunctionData("createAccount", [ownerAddress, nickname]);
      initCode = ethers.concat([ethers.getBytes(FACTORY), ethers.getBytes(createCalldata)]);
    }

    const deploymentData = await factory.getDeploymentData(ownerAddress, nickname);

    return {
      address: normalizedAddress,
      exists,
      initCode,
      owner: ownerAddress,
      nickname,
      deploymentData: {
        predictedAddress: deploymentData.predictedAddress,
        initCode: deploymentData.initCode,
        salt: deploymentData.salt
      }
    };
  } catch (error) {
    console.error("❌ Error getting smart account info:", error);
    throw error;
  }
}

// In utils/sonic/erc4337.js - FIX buildUserOperation():

export async function buildUserOperation(params) {
  const { sender, initCode = "0x", callData, nonce = 0n, paymaster = null } = params;

  const hasInitCode = initCode && initCode !== "0x";

  // Gas values for Sonic
  const verificationGasLimit = hasInitCode ? 300000n : 200000n;
  const callGasLimit = 300000n;
  const preVerificationGas = 100000n;
  const maxPriorityFeePerGas = ethers.parseUnits("2", "gwei");
  const maxFeePerGas = ethers.parseUnits("60", "gwei");

  let paymasterAndData = "0x";
  if (paymaster && ethers.isAddress(paymaster)) {
    try {
      // SIMPLE PAYMASTER FORMAT THAT WORKS
      const paymasterBytes = ethers.getBytes(paymaster); // 20 bytes
      const gasLimitBytes = ethers.getBytes(ethers.zeroPadValue("0x", 64)); // 64 bytes zeros

      paymasterAndData = ethers.concat([
        paymasterBytes,
        gasLimitBytes,
        "0x"
      ]);

      console.log("   Paymaster data added (simple format)");
    } catch (error) {
      console.error("❌ Paymaster format error:", error);
      paymasterAndData = "0x";
    }
  }

  const userOp = {
    sender: normalizeAddress(sender),
    nonce: ethers.toBeHex(nonce),
    initCode: initCode,
    callData: callData,
    accountGasLimits: ethers.solidityPacked(["uint128", "uint128"], [verificationGasLimit, callGasLimit]),
    preVerificationGas: ethers.toBeHex(preVerificationGas),
    gasFees: ethers.solidityPacked(["uint128", "uint128"], [maxPriorityFeePerGas, maxFeePerGas]),
    paymasterAndData,
    signature: "0x"
  };

  console.log("✅ Built UserOperation with paymaster:", paymasterAndData !== "0x");
  return userOp;
}

export async function getUserOpHash(userOp) {
  try {
    const entryPoint = new ethers.Contract(ENTRY_POINT, ENTRY_POINT_ABI, sonicProvider);
    const hash = await entryPoint.getUserOpHash(userOp);
    console.log("✅ UserOp hash:", hash);
    return hash;
  } catch (error) {
    console.error("❌ Failed to get UserOp hash:", error);
    throw error;
  }
}

export async function signUserOperation(userOp, signer) {
  try {
    // ✅ FIXED: Use your getUserOpHash function, not undefined entryPoint
    const userOpHash = await getUserOpHash(userOp);
    const signature = await signer.signMessage(ethers.getBytes(userOpHash));

    console.log("✅ Signed UserOperation:", {
      signer: await signer.getAddress(),
      signatureLength: (signature.length - 2) / 2
    });

    return { ...userOp, signature };
  } catch (error) {
    console.error("❌ Failed to sign UserOperation:", error);
    throw error;
  }
}

export function encodeProfileCreationCall(params) {
  const { smartAccountAddress, nickname, bio = "", storjUrl = "", pictureId = 1 } = params;

  const accountInterface = new ethers.Interface(SMART_ACCOUNT_ABI);

  // ✅ FIXED: Only ONE setProfileCall declaration
  const setProfileCall = accountInterface.encodeFunctionData("setProfile", [
    nickname, bio, storjUrl, pictureId
  ]);

  // ✅ FIXED: Use smartAccountAddress from params, not userOp.sender
  const callData = accountInterface.encodeFunctionData("execute", [
    smartAccountAddress,
    0n,
    setProfileCall
  ]);

  console.log("✅ Encoded profile creation:", {
    nickname,
    callDataLength: getBytesLength(callData)
  });

  return callData;
}

export async function createProfile(params) {
  const { ownerSigner, nickname, bio = "", storjUrl = "", pictureId = 1, paymaster = null } = params;

  console.log("🚀 Starting profile creation...");
  console.log("Owner:", await ownerSigner.getAddress());
  console.log("Nickname:", nickname);

  try {
    const ownerAddress = await ownerSigner.getAddress();

    const nicknameCheck = await checkNicknameAvailability(nickname);
    if (!nicknameCheck.available) throw new Error(`Nickname check failed: ${nicknameCheck.reason}`);

    const accountInfo = await getSmartAccountInfo(ownerAddress, nickname);
    console.log("Smart account:", accountInfo.address);
    console.log("Needs deployment:", accountInfo.initCode !== "0x");

    const entryPoint = new ethers.Contract(ENTRY_POINT, ENTRY_POINT_ABI, sonicProvider);
    const nonce = await entryPoint.getNonce(accountInfo.address, 0);
    console.log("Nonce:", nonce.toString());

    const callData = encodeProfileCreationCall({
      smartAccountAddress: accountInfo.address,
      nickname,
      bio,
      storjUrl,
      pictureId
    });

    const userOp = await buildUserOperation({
      sender: accountInfo.address,
      initCode: accountInfo.initCode,
      callData,
      nonce,
      paymaster
    });

    const signedUserOp = await signUserOperation(userOp, ownerSigner);

    const entryPointWithSigner = entryPoint.connect(ownerSigner);
    const tx = await entryPointWithSigner.handleOps([signedUserOp], ownerAddress);

    console.log("✅ Transaction sent! Hash:", tx.hash);

    const receipt = await tx.wait();

    console.log("🎉 Profile created!");
    console.log("Smart Account:", accountInfo.address);
    console.log("Transaction:", receipt.hash);

    return {
      success: true,
      smartAccount: accountInfo.address,
      transactionHash: receipt.hash,
      blockNumber: receipt.blockNumber,
      needsDeployment: accountInfo.initCode !== "0x"
    };

  } catch (error) {
    console.error("❌ Profile creation failed:", error);
    throw error;
  }
}

export async function checkProfileExists(smartAccountAddress) {
  try {
    const account = new ethers.Contract(smartAccountAddress, SMART_ACCOUNT_ABI, sonicProvider);
    const hasProfile = await account.hasProfile();
    return { exists: hasProfile };
  } catch (error) {
    console.error("Error checking profile:", error);
    return { exists: false, error: error.message };
  }
}

export async function getSmartAccountOwner(smartAccountAddress) {
  try {
    const account = new ethers.Contract(smartAccountAddress, SMART_ACCOUNT_ABI, sonicProvider);
    const owner = await account.owner();
    return { success: true, owner };
  } catch (error) {
    return { success: false, error: error.message };
  }
}

export async function sendToBundler(userOp, bundlerUrl = null) {
  try {
    const url = bundlerUrl || process.env.NEXT_PUBLIC_SONIC_BUNDLER_URL || "http://localhost:4337";
    const ENTRY_POINT = process.env.NEXT_PUBLIC_SONIC_ENTRY_POINT_ADDRESS;

    console.log("📤 Sending to bundler:", url);

    const response = await fetch(`${url}/rpc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "eth_sendUserOperation",
        params: [userOp, ENTRY_POINT]
      })
    });

    const result = await response.json();

    if (result.error) {
      throw new Error(`Bundler error: ${JSON.stringify(result.error)}`);
    }

    return result.result;
  } catch (error) {
    console.error("❌ sendToBundler failed:", error);
    throw error;
  }
}

export async function getBundlerReceipt(userOpHash, bundlerUrl = null) {
  try {
    const url = bundlerUrl || process.env.NEXT_PUBLIC_SONIC_BUNDLER_URL || "http://localhost:4337";

    const response = await fetch(`${url}/rpc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "eth_getUserOperationReceipt",
        params: [userOpHash]
      })
    });

    const result = await response.json();
    return result.result;
  } catch (error) {
    console.error("❌ getBundlerReceipt failed:", error);
    return null;
  }
}

// ============ EXPORT ============
export const sonicERC4337 = {
  // Core functions
  checkNicknameAvailability,
  isNicknameOwnedByUser,
  getSmartAccountInfo,
  getAccountInfo: getSmartAccountInfo,
  buildUserOperation,
  getUserOpHash,
  signUserOperation,
  encodeProfileCreationCall,
  createProfile,
  checkProfileExists,
  getSmartAccountOwner,
  sendToBundler,
  getBundlerReceipt,
  encodeProfileCreation,
  sendUserOperation,
  addPaymasterSignature,
  getUserOperationReceipt,
  estimateUserOperationGas,
  buildCompleteUserOperation,

  // Utilities
  normalizeAddress,
  getProvider: () => sonicProvider,
  getEntryPointAddress: () => ENTRY_POINT,
  getFactoryAddress: () => FACTORY,
  getRegistryAddress: () => NICKNAME_REGISTRY,
  getNetworkInfo: () => ({
    name: "Sonic Testnet",
    chainId: CHAIN_ID,
    rpcUrl: RPC_URL,
    entryPoint: ENTRY_POINT,
    factory: FACTORY,
    registry: NICKNAME_REGISTRY
  })
};

// Default export for easier imports
export default sonicERC4337;