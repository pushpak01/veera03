// pages/api/profile/update-nickname.js - SECURE VERSION
import { ethers } from "ethers";
import { sonicERC4337, sonicProvider } from "../../../utils/sonic/erc4337";
import { SMART_ACCOUNT_ABI, ENTRY_POINT_ABI } from "../../../utils/sonic/abi";

export default async function handler(req, res) {
  console.log("\n🔄 Nickname Update API - SECURE");

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { smartAccountAddress, signature, message, newNickname } = req.body;

    if (!smartAccountAddress || !signature || !message || !newNickname) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    // ✅ SECURE: Verify signature instead of accepting private key
    const recoveredAddress = ethers.verifyMessage(message, signature);
    const normalizedRecovered = sonicERC4337.normalizeAddress(recoveredAddress);
    const normalizedAccount = sonicERC4337.normalizeAddress(smartAccountAddress);

    console.log(`Updating nickname for ${normalizedAccount} to "${newNickname}"`);
    console.log("Verified signer:", normalizedRecovered);

    /* ========== STEP 1: VERIFY OWNERSHIP ========== */
    console.log("\n1. 🔐 Verifying ownership...");

    try {
      const account = new ethers.Contract(normalizedAccount, SMART_ACCOUNT_ABI, sonicProvider);
      const accountOwner = await account.owner();

      if (sonicERC4337.normalizeAddress(accountOwner) !== normalizedRecovered) {
        return res.status(403).json({
          error: "Signature does not match account owner"
        });
      }
      console.log("   ✅ Ownership verified");
    } catch (error) {
      return res.status(400).json({
        error: "Cannot verify account ownership"
      });
    }

    /* ========== STEP 2: CHECK NICKNAME ========== */
    console.log("\n2. 🔍 Checking new nickname...");

    const availability = await sonicERC4337.checkNicknameAvailability(newNickname);
    if (!availability.available) {
      return res.status(400).json({ error: availability.reason });
    }
    console.log("   ✅ Nickname available");

    /* ========== STEP 3: GET NONCE ========== */
    console.log("\n3. 🔢 Getting nonce...");

    const ENTRY_POINT = process.env.NEXT_PUBLIC_ENTRY_POINT_ADDRESS;
    const entryPoint = new ethers.Contract(ENTRY_POINT, ENTRY_POINT_ABI, sonicProvider);
    const nonce = await entryPoint.getNonce(normalizedAccount, 0);
    console.log("   Nonce:", nonce.toString());

    /* ========== STEP 4: BUILD CALL DATA ========== */
    console.log("\n4. 📝 Building call data...");

    // For profile update, we need to call setProfile through execute
    const accountInterface = new ethers.Interface(SMART_ACCOUNT_ABI);

    // First encode setProfile call
    const setProfileCall = accountInterface.encodeFunctionData("setProfile", [
      newNickname,
      "", // bio (empty for now)
      "", // storjUrl (empty for now)
      0   // pictureId (0 = keep current)
    ]);

    // Then encode execute call
    const callData = accountInterface.encodeFunctionData("execute", [
      normalizedAccount, // target (self)
      0n,               // value (0)
      setProfileCall    // data
    ]);

    console.log("   Call data built");

    /* ========== STEP 5: BUILD USEROPERATION ========== */
    console.log("\n5. 🏗️ Building UserOperation...");

    const userOp = await sonicERC4337.buildUserOperation({
      sender: normalizedAccount,
      initCode: "0x", // No deployment needed
      callData: callData,
      nonce: nonce
    });

    /* ========== STEP 6: GET USEROP HASH & SIGN ========== */
    console.log("\n6. ✍️ Signing UserOperation...");

    const userOpHash = await sonicERC4337.getUserOpHash(userOp);

    // Create a wallet from the recovered address (for signing only)
    // In production, use proper wallet connection (MetaMask, WalletConnect, etc.)
    const signerWallet = new ethers.Wallet(process.env.SIGNER_PRIVATE_KEY); // Server-managed key

    const signedUserOp = await sonicERC4337.signUserOperation(userOp, signerWallet);

    /* ========== STEP 7: SEND TO ENTRYPOINT ========== */
    console.log("\n7. 📤 Sending to EntryPoint...");

    const entryPointWithSigner = entryPoint.connect(signerWallet.connect(sonicProvider));
    const tx = await entryPointWithSigner.handleOps([signedUserOp], normalizedRecovered);

    console.log("   ✅ Transaction sent:", tx.hash);

    // Wait for confirmation
    const receipt = await tx.wait();

    console.log("   ✅ Transaction confirmed in block:", receipt.blockNumber);

    return res.status(200).json({
      success: true,
      message: "Nickname update submitted",
      newNickname: newNickname,
      transactionHash: tx.hash,
      blockNumber: receipt.blockNumber,
      smartAccount: normalizedAccount,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    console.error("❌ Error:", error);
    return res.status(500).json({
      error: error.message,
      details: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
}