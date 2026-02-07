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
const CHAIN_ID = 14601;

// ============ HELPER FUNCTIONS ============
function getBytesLength(data) {
  if (!data || data === "0x") return 0;
  return (data.length - 2) / 2;
}

// ============ PROVIDER ============
export const sonicProvider = new ethers.JsonRpcProvider(RPC_URL);

export function normalizeAddress(address) {
  if (!address || !ethers.isAddress(address)) return address;
  return ethers.getAddress(address);
}

const getRegistryContract = () => {
  return new ethers.Contract(NICKNAME_REGISTRY, NICKNAME_REGISTRY_ABI, sonicProvider);
};

const isNicknameOwnedByUser = async (nickname, walletAddress) => {
  if (!nickname || !walletAddress) return false;
  const registry = getRegistryContract();
  try {
    const owner = await registry.getNicknameOwner(nickname);
    return owner && owner !== ethers.ZeroAddress &&
           owner.toLowerCase() === walletAddress.toLowerCase();
  } catch (error) {
    console.error("Error checking nickname ownership:", error);
    return false;
  }
};

// ============ CORE FUNCTIONS - FIXED ============

export async function signUserOperation(userOp, signer) {
  try {
    // ✅ FIXED: EIP-712 Typed Data Signature
    const domain = {
      name: "ERC4337",
      version: "1",
      chainId: CHAIN_ID,
      verifyingContract: ENTRY_POINT
    };

    const types = {
      PackedUserOperation: [
        { name: "sender", type: "address" },
        { name: "nonce", type: "uint256" },
        { name: "initCode", type: "bytes" },
        { name: "callData", type: "bytes" },
        { name: "accountGasLimits", type: "bytes32" },
        { name: "preVerificationGas", type: "uint256" },
        { name: "gasFees", type: "bytes32" },
        { name: "paymasterAndData", type: "bytes" }
      ]
    };

    const signature = await signer.signTypedData(domain, types, {
      sender: userOp.sender,
      nonce: userOp.nonce,
      initCode: userOp.initCode,
      callData: userOp.callData,
      accountGasLimits: userOp.accountGasLimits,
      preVerificationGas: userOp.preVerificationGas,
      gasFees: userOp.gasFees,
      paymasterAndData: userOp.paymasterAndData
    });

    console.log("✅ EIP-712 Signature added:", {
      signer: await signer.getAddress(),
      signatureLength: (signature.length - 2) / 2
    });

    return { ...userOp, signature };
  } catch (error) {
    console.error("❌ Failed to sign UserOperation:", error);
    throw error;
  }
}

export async function buildUserOperation(params) {
  const { sender, initCode = "0x", callData, nonce = 0n, paymaster = null } = params;

  const hasInitCode = initCode && initCode !== "0x";

  // ✅ FIXED: Higher gas limits for Sonic
  const verificationGasLimit = hasInitCode ? 600000n : 400000n;
  const callGasLimit = 800000n;
  const preVerificationGas = 250000n;

  // Sonic gas prices
  const maxPriorityFeePerGas = ethers.parseUnits("5", "gwei");
  const maxFeePerGas = ethers.parseUnits("100", "gwei");

  let paymasterAndData = "0x";
  if (paymaster && ethers.isAddress(paymaster)) {
    try {
      // ✅ FIXED: Correct paymaster format (20 + 16 + 16 bytes)
      const paymasterBytes = ethers.getBytes(paymaster); // 20 bytes

      const verificationGasBytes = ethers.zeroPadValue(
        ethers.toBeHex(200000n), // paymasterVerificationGasLimit
        16  // 16 bytes = 128 bits
      );

      const postOpGasBytes = ethers.zeroPadValue(
        ethers.toBeHex(100000n), // paymasterPostOpGasLimit
        16  // 16 bytes = 128 bits
      );

      paymasterAndData = ethers.concat([
        paymasterBytes,          // 20 bytes
        verificationGasBytes,    // 16 bytes
        postOpGasBytes,         // 16 bytes
        "0x"                    // empty paymasterData
      ]);

      console.log("✅ Paymaster data added (correct format)");
    } catch (error) {
      console.error("❌ Paymaster format error:", error);
      paymasterAndData = "0x";
    }
  }

  // Pack gas limits
  const accountGasLimits = ethers.solidityPacked(["uint128", "uint128"], [verificationGasLimit, callGasLimit]);

  // Pack gas fees
  const gasFees = ethers.solidityPacked(["uint128", "uint128"], [maxPriorityFeePerGas, maxFeePerGas]);

  const userOp = {
    sender: normalizeAddress(sender),
    nonce: ethers.toBeHex(nonce),
    initCode: initCode,
    callData: callData,
    accountGasLimits: accountGasLimits,
    preVerificationGas: ethers.toBeHex(preVerificationGas),
    gasFees: gasFees,
    paymasterAndData: paymasterAndData,
    signature: "0x"
  };

  console.log("✅ Built UserOperation:", {
    sender: userOp.sender,
    hasPaymaster: paymasterAndData !== "0x",
    gasLimits: { verificationGasLimit, callGasLimit }
  });

  return userOp;
}

// ✅ Rest of functions remain the same (with imports updated)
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

export function encodeProfileCreationCall(params) {
  const { smartAccountAddress, nickname, bio = "", storjUrl = "", pictureId = 1 } = params;

  const accountInterface = new ethers.Interface(SMART_ACCOUNT_ABI);
  const setProfileCall = accountInterface.encodeFunctionData("setProfile", [
    nickname, bio, storjUrl, pictureId
  ]);

  // ✅ FIXED: Use sessionExecute for self-calls (or execute if allowed)
  const callData = accountInterface.encodeFunctionData("sessionExecute", [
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

// ============ EXPORT ============
export const sonicERC4337 = {
  // Core functions
  checkNicknameAvailability,
  getRegistryContract,
  isNicknameOwnedByUser,
  getSmartAccountInfo,
  getAccountInfo: getSmartAccountInfo,
  buildUserOperation,
  getUserOpHash,
  signUserOperation,
  encodeProfileCreationCall,
  createProfile,
  checkProfileExists: async (smartAccountAddress) => {
    try {
      const account = new ethers.Contract(smartAccountAddress, SMART_ACCOUNT_ABI, sonicProvider);
      const hasProfile = await account.hasProfile();
      return { exists: hasProfile };
    } catch (error) {
      return { exists: false, error: error.message };
    }
  },

  // Utilities
  normalizeAddress,
  getProvider: () => sonicProvider,
  getEntryPointAddress: () => ENTRY_POINT,
  getFactoryAddress: () => FACTORY,
  getRegistryAddress: () => NICKNAME_REGISTRY
};

export default sonicERC4337;