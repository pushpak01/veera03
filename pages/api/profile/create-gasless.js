// pages/api/profile/create-gasless.js - COMPLETE SECURE VERSION
import { ethers } from "ethers";
import { sonicERC4337 } from "../../../utils/sonic/erc4337";

const DEPLOYER_PRIVATE_KEY = process.env.DEPLOYER_PRIVATE_KEY;

export default async function handler(req, res) {
  console.log("\n🚀 Gasless Profile Creation for Sonic v0.8.0 - SECURE");

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  // Set longer timeout for gasless operations
  req.setTimeout(30000);

  try {
    const { username, password, storjUrl, nickname, bio, profilePictureId } = req.body;

    if (!username || !password || !nickname) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    console.log("Creating profile with:");
    console.log("   Username:", username);
    console.log("   Nickname:", nickname);

    /* ========== STEP 1: VALIDATE INPUTS ========== */
    console.log("\n1. ✅ Validating inputs...");

    if (nickname.length < 3 || nickname.length > 20) {
      return res.status(400).json({
        success: false,
        error: "Nickname must be 3-20 characters"
      });
    }

    /* ========== STEP 2: CREATE OWNER WALLET SECURELY ========== */
    console.log("\n2. 🔐 Creating owner wallet securely...");

    // Secure deterministic wallet derivation
    const salt = "sonic-video-platform-aa-v1.0";
    const derivationText = `${username}:${password}:${salt}`;
    const ownerPrivateKey = ethers.keccak256(ethers.toUtf8Bytes(derivationText));

    const ownerWallet = new ethers.Wallet(ownerPrivateKey);
    const ownerAddress = sonicERC4337.normalizeAddress(ownerWallet.address);

    console.log("   Owner address:", ownerAddress);

    /* ========== STEP 3: CHECK NICKNAME AVAILABILITY ========== */
    console.log("\n3. 🔍 Checking nickname availability...");

    const nicknameCheck = await sonicERC4337.checkNicknameAvailability(nickname);
    if (!nicknameCheck.available) {
      return res.status(400).json({
        success: false,
        error: nicknameCheck.reason || "Nickname not available"
      });
    }
    console.log("   ✅ Nickname available");

    /* ========== STEP 4: GET SMART ACCOUNT INFO ========== */
    console.log("\n4. 🔍 Getting smart account info...");

    // Use sanitized nickname as username for factory
    const accountUsername = nickname.toLowerCase().replace(/[^a-z0-9]/g, '');

    let accountInfo;
    try {
      accountInfo = await sonicERC4337.getAccountInfo(ownerAddress, accountUsername);
      console.log("   Smart account address:", accountInfo.address);
      console.log("   Needs deployment:", accountInfo.initCode !== "0x");
    } catch (error) {
      console.error("❌ Failed to get account info:", error.message);
      return res.status(400).json({
        success: false,
        error: `Cannot create account: ${error.message}`
      });
    }

    /* ========== STEP 5: GET NONCE ========== */
    console.log("\n5. 🔢 Getting nonce...");

    let nonce;
    try {
      nonce = await sonicERC4337.getNonce(accountInfo.address);
      console.log("   Nonce:", nonce.toString());
    } catch (error) {
      console.error("❌ Failed to get nonce:", error);
      return res.status(500).json({
        success: false,
        error: `Failed to get nonce: ${error.message}`
      });
    }

    /* ========== STEP 6: BUILD CALL DATA ========== */
    console.log("\n6. 📝 Building call data...");

    let callData;
    try {
      callData = sonicERC4337.encodeProfileCreation(
        nickname,
        bio || "",
        storjUrl || "",
        profilePictureId || 1
      );
      console.log("   Call data length:", (callData.length - 2) / 2, "bytes");
    } catch (error) {
      console.error("❌ Failed to encode call data:", error);
      return res.status(500).json({
        success: false,
        error: `Failed to build transaction: ${error.message}`
      });
    }

    /* ========== STEP 7: BUILD USEROPERATION ========== */
    console.log("\n7. 🏗️ Building UserOperation...");

    let userOp;
    try {
      userOp = await sonicERC4337.buildUserOp({
        sender: accountInfo.address,
        initCode: accountInfo.initCode,
        callData: callData,
        nonce: nonce
      });
      console.log('✅ UserOperation built successfully');
    } catch (error) {
      console.error("❌ Failed to build UserOperation:", error);
      return res.status(500).json({
        success: false,
        error: `Failed to build UserOperation: ${error.message}`
      });
    }

    /* ========== STEP 8: CALCULATE USEROP HASH ========== */
    console.log("\n8. 🔢 Calculating UserOp hash...");

    let userOpHash;
    try {
      userOpHash = await sonicERC4337.getUserOpHash(userOp);
      console.log("   UserOp Hash:", userOpHash);
    } catch (error) {
      console.error("❌ Failed to get UserOp hash:", error);
      return res.status(500).json({
        success: false,
        error: `Failed to get UserOp hash: ${error.message}`
      });
    }

    /* ========== STEP 9: ADD USER ECDSA SIGNATURE ========== */
    console.log("\n9. ✍️ Adding user ECDSA signature...");

    try {
      const userSignature = await sonicERC4337.signUserOpHash(userOpHash, ownerWallet);
      userOp.signature = userSignature;
      console.log("   ✅ User signature added");
    } catch (error) {
      console.error("❌ Failed to add user signature:", error);
      return res.status(500).json({
        success: false,
        error: `Failed to sign: ${error.message}`
      });
    }

    /* ========== STEP 10: ADD PAYMASTER SIGNATURE ========== */
    console.log("\n10. 💰 Adding paymaster signature...");

    if (!DEPLOYER_PRIVATE_KEY) {
      console.error("❌ Paymaster signing key not configured");
      return res.status(500).json({
        success: false,
        error: "Paymaster configuration missing"
      });
    }

    const paymasterWallet = new ethers.Wallet(DEPLOYER_PRIVATE_KEY);
    let userOpWithPaymaster;

    try {
      userOpWithPaymaster = await sonicERC4337.addPaymasterSignature(
        userOp,
        userOpHash,
        paymasterWallet
      );
      console.log("   ✅ Paymaster signature added");
    } catch (error) {
      console.error("❌ Failed to add paymaster signature:", error);
      return res.status(500).json({
        success: false,
        error: `Failed to add paymaster signature: ${error.message}`
      });
    }

    /* ========== STEP 11: SEND TO BUNDLER ========== */
    console.log("\n11. 📤 Sending to bundler...");

    let userOpHashResponse;
    try {
      userOpHashResponse = await sonicERC4337.sendUserOperation(userOpWithPaymaster);
      console.log("   ✅ UserOperation submitted to bundler");
    } catch (error) {
      console.error("❌ Failed to send UserOperation:", error);
      return res.status(500).json({
        success: false,
        error: `Failed to send UserOperation: ${error.message}`,
        details: error.data || {}
      });
    }

    /* ========== STEP 12: WAIT FOR RECEIPT ========== */
    console.log("\n12. ⏳ Waiting for transaction confirmation...");

    let receipt = null;
    let attempts = 0;
    const maxAttempts = 30; // Wait up to 30 seconds

    while (!receipt && attempts < maxAttempts) {
      try {
        receipt = await sonicERC4337.getUserOperationReceipt(userOpHashResponse);
        if (!receipt) {
          await new Promise(resolve => setTimeout(resolve, 1000)); // Wait 1 second
          attempts++;
          if (attempts % 5 === 0) {
            console.log(`   Still waiting... (${attempts}s)`);
          }
        }
      } catch (error) {
        // Continue waiting
        await new Promise(resolve => setTimeout(resolve, 1000));
        attempts++;
      }
    }

    /* ========== STEP 13: BUILD RESPONSE ========== */
    console.log("\n13. 📦 Building response...");

    const response = {
      success: true,
      userOpHash: userOpHashResponse,
      smartAccount: accountInfo.address,
      nickname: nickname,
      owner: ownerAddress,
      needsDeployment: accountInfo.initCode !== "0x",
      timestamp: new Date().toISOString(),
      chainId: sonicERC4337.getChainId(),
      gasInfo: {
        maxFeePerGas: ethers.formatUnits(
          ethers.dataSlice(userOp.gasFees, 16),
          'gwei'
        ) + " gwei",
        maxPriorityFeePerGas: ethers.formatUnits(
          ethers.dataSlice(userOp.gasFees, 0, 16),
          'wei'
        ) + " wei"
      }
    };

    if (receipt) {
      response.transactionHash = receipt.receipt?.transactionHash;
      response.blockNumber = receipt.receipt?.blockNumber;
      response.success = receipt.success || false;
      response.actualGasCost = receipt.actualGasCost;
      response.actualGasUsed = receipt.actualGasUsed;

      if (receipt.success) {
        response.message = "Profile created successfully with gas sponsorship!";
      } else {
        response.message = "Profile creation failed";
        response.success = false;
      }

      if (receipt.receipt?.transactionHash) {
        response.explorerUrl = `https://testnet.sonicscan.org/tx/${receipt.receipt.transactionHash}`;
      }
    } else {
      response.message = "UserOperation submitted but not yet confirmed. Check back in 30 seconds.";
      response.pending = true;
    }

    console.log("\n🎉 Profile creation process completed!");
    console.log("   Smart Account:", response.smartAccount);
    console.log("   Status:", response.success ? "Success" : "Failed");

    if (response.transactionHash) {
      console.log("   Transaction:", response.transactionHash);
    }

    return res.status(200).json(response);

  } catch (error) {
    console.error("\n❌ Unhandled error in gasless creation:", error);
    return res.status(500).json({
      success: false,
      error: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
}