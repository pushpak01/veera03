// pages/api/profile/update-nickname.js - NEW
import { ethers } from "ethers";
import { sonicERC4337 } from "../../../utils/sonic/erc4337";

const DEPLOYER_PRIVATE_KEY = process.env.DEPLOYER_PRIVATE_KEY;

export default async function handler(req, res) {
  console.log("\n🔄 Nickname Update API");

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { walletAddress, privateKey, newNickname } = req.body;

    if (!walletAddress || !privateKey || !newNickname) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    console.log(`Updating nickname for ${walletAddress} to "${newNickname}"`);

    /* ========== STEP 1: CHECK NICKNAME ========== */
    console.log("\n1. 🔍 Checking new nickname...");

    const availability = await sonicERC4337.checkNicknameAvailability(newNickname);
    if (!availability.available) {
      return res.status(400).json({ error: availability.reason });
    }
    console.log("   ✅ Nickname available");

    /* ========== STEP 2: GET NONCE ========== */
    console.log("\n2. 🔢 Getting nonce...");

    const nonce = await sonicERC4337.getNonce(walletAddress);
    console.log("   Nonce:", nonce.toString());

    /* ========== STEP 3: BUILD CALL DATA ========== */
    console.log("\n3. 📝 Building call data...");

    const callData = sonicERC4337.encodeNicknameUpdate(newNickname);

    /* ========== STEP 4: BUILD USEROPERATION ========== */
    console.log("\n4. 🏗️ Building UserOperation...");

    const userOp = await sonicERC4337.buildUserOp({
      sender: walletAddress,
      initCode: "0x", // No deployment needed
      callData: callData,
      nonce: nonce
    });

    /* ========== STEP 5: GET USEROP HASH ========== */
    console.log("\n5. 🔢 Getting UserOp hash...");

    const userOpHash = await sonicERC4337.getUserOpHash(userOp);

    /* ========== STEP 6: ADD SIGNATURES ========== */
    console.log("\n6. ✍️ Adding signatures...");

    // User signature
    const ownerWallet = new ethers.Wallet(privateKey);
    const userSignature = await sonicERC4337.signUserOpHash(userOpHash, ownerWallet.address);
    userOp.signature = userSignature;

    // Paymaster signature
    const userOpWithPaymaster = await sonicERC4337.addPaymasterSignature(
      userOp,
      userOpHash,
      DEPLOYER_PRIVATE_KEY
    );

    /* ========== STEP 7: SEND TO BUNDLER ========== */
    console.log("\n7. 📤 Sending to bundler...");

    // (Same as create-gasless.js, add your bundler logic)

    return res.status(200).json({
      success: true,
      message: "Nickname update initiated",
      newNickname: newNickname
    });

  } catch (error) {
    console.error("❌ Error:", error);
    return res.status(500).json({
      error: error.message
    });
  }
}