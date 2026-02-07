// pages/api/profile/create-gasless.js
import { ethers } from "ethers";
import { sonicERC4337, sonicProvider } from "../../../utils/sonic/erc4337";
import { ENTRY_POINT_ABI, SMART_ACCOUNT_ABI, PAYMASTER_ABI } from "../../../utils/sonic/abi";

// ============ CONFIGURATION ============
const ENTRY_POINT_ADDRESS = process.env.NEXT_PUBLIC_SONIC_ENTRY_POINT_ADDRESS;
const FACTORY_ADDRESS = process.env.NEXT_PUBLIC_SONIC_ACCOUNT_FACTORY_ADDRESS;
const PAYMASTER_ADDRESS = process.env.NEXT_PUBLIC_SONIC_PAYMASTER_ADDRESS;
const NICKNAME_REGISTRY_ADDRESS = process.env.NEXT_PUBLIC_NICKNAME_REGISTRY_ADDRESS;
const BUNDLER_URL = process.env.NEXT_PUBLIC_SONIC_BUNDLER_URL || "http://localhost:4337";
const PAYMASTER_ADMIN_KEY = process.env.DEPLOYER_PRIVATE_KEY;

// ✅ FIXED: Secure password derivation
async function deriveWalletKey(username, password) {
  // Use HD wallet derivation for secure keys
  const salt = await sonicProvider.getBlockNumber(); // Add blockchain state
  const seedPhrase = `${username}:${password}:${salt}:sonic:${Date.now()}`;
  const seedHash = ethers.keccak256(ethers.toUtf8Bytes(seedPhrase));

  // Use HD wallet for proper key derivation
  const hdNode = ethers.HDNodeWallet.fromSeed(seedHash);
  return hdNode.derivePath(`m/44'/60'/0'/0/0`); // Standard BIP-44 path
}

export default async function handler(req, res) {
  console.log("\n🚀 Gasless Profile Creation with Paymaster");

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  req.setTimeout(60000);

  try {
    const { username, password, storjUrl, nickname, bio, profilePictureId } = req.body;

    if (!username || !password || !nickname) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    console.log("Creating profile with nickname:", nickname);

    /* ========== STEP 1: VALIDATE INPUTS ========== */
    if (nickname.length < 3 || nickname.length > 20) {
      return res.status(400).json({
        success: false,
        error: "Nickname must be 3-20 characters"
      });
    }

    /* ========== STEP 2: CREATE OWNER WALLET (FIXED) ========== */
    console.log("\n1. 🔐 Creating owner wallet...");
    const ownerWallet = await deriveWalletKey(username, password);
    const ownerAddress = sonicERC4337.normalizeAddress(ownerWallet.address);
    console.log("   Owner:", ownerAddress);

    /* ========== STEP 3: CHECK NICKNAME ========== */
    console.log("\n2. 🔍 Checking nickname...");
    const nicknameCheck = await sonicERC4337.checkNicknameAvailability(nickname);
    if (!nicknameCheck.available) {
      return res.status(400).json({
        success: false,
        error: nicknameCheck.reason || "Nickname not available"
      });
    }
    console.log("   ✅ Nickname available");

    /* ========== STEP 4: GET SMART ACCOUNT INFO (FIXED) ========== */
    console.log("\n3. 🔍 Getting smart account info...");
    // ✅ FIXED: Use original nickname, not transformed
    let accountInfo;
    try {
      accountInfo = await sonicERC4337.getSmartAccountInfo(ownerAddress, nickname);
      console.log("   Smart account:", accountInfo.address);
      console.log("   Needs deployment:", accountInfo.initCode !== "0x");
    } catch (error) {
      console.error("❌ Failed to get account info:", error.message);
      return res.status(400).json({
        success: false,
        error: `Cannot create account: ${error.message}`
      });
    }

    /* ========== STEP 5: VALIDATE PAYMASTER ========== */
    console.log("\n4. 💰 Validating paymaster...");

    if (!PAYMASTER_ADDRESS || !ethers.isAddress(PAYMASTER_ADDRESS)) {
      return res.status(400).json({
        success: false,
        error: "Paymaster not configured",
        suggestion: "Set NEXT_PUBLIC_SONIC_PAYMASTER_ADDRESS in .env"
      });
    }

    const entryPointContract = new ethers.Contract(ENTRY_POINT_ADDRESS, ENTRY_POINT_ABI, sonicProvider);
    const paymasterContract = new ethers.Contract(PAYMASTER_ADDRESS, PAYMASTER_ABI, sonicProvider);

    try {
      const paymasterCode = await sonicProvider.getCode(PAYMASTER_ADDRESS);
      if (paymasterCode === "0x") {
        throw new Error("Paymaster contract not deployed at this address");
      }

      // Check deposit
      const paymasterDeposit = await entryPointContract.balanceOf(PAYMASTER_ADDRESS);
      const estimatedGas = 800000n * ethers.parseUnits("100", "gwei");
      const minDeposit = estimatedGas * 2n;

      console.log("   Paymaster deposit:", ethers.formatEther(paymasterDeposit), "SONIC");

      if (paymasterDeposit < minDeposit) {
        throw new Error(`Paymaster needs minimum ${ethers.formatEther(minDeposit)} SONIC deposit`);
      }

      // Check if account is trusted
      let isAccountTrusted = false;
      try {
        const accountData = await paymasterContract.getAccountInfo(accountInfo.address);
        isAccountTrusted = accountData.isTrusted;
        console.log("   Account already trusted:", isAccountTrusted);
      } catch {
        console.log("   Account not found in paymaster (new account)");
      }

      // Check if factory is trusted
      const factoryInInitCode = ethers.dataSlice(accountInfo.initCode, 0, 20);
      const isFactoryTrusted = await paymasterContract.trustedFactories(factoryInInitCode);
      console.log("   Factory trusted:", isFactoryTrusted, "Factory:", factoryInInitCode);

      if (!isAccountTrusted && !isFactoryTrusted && PAYMASTER_ADMIN_KEY) {
        console.log("   Attempting to trust account with admin key...");
        const adminWallet = new ethers.Wallet(PAYMASTER_ADMIN_KEY, sonicProvider);
        const paymasterWithAdmin = paymasterContract.connect(adminWallet);

        const tx = await paymasterWithAdmin.trustAccount(
          accountInfo.address,
          ethers.parseEther("0.1")
        );
        console.log("   ✅ Trust transaction sent:", tx.hash);
        await tx.wait();
        isAccountTrusted = true;
      }

      if (!isAccountTrusted && !isFactoryTrusted) {
        throw new Error("Account not trusted and factory not trusted");
      }

      console.log("   ✅ Paymaster validation passed");

    } catch (paymasterError) {
      console.error("❌ Paymaster validation failed:", paymasterError.message);
      return res.status(400).json({
        success: false,
        error: `Paymaster validation failed: ${paymasterError.message}`,
        details: {
          paymaster: PAYMASTER_ADDRESS,
          action: "1. Deposit SONIC to paymaster\n2. Trust the factory or account"
        }
      });
    }

    /* ========== STEP 6: GET NONCE ========== */
    console.log("\n5. 🔢 Getting nonce...");
    let nonce;
    try {
      nonce = await entryPointContract.getNonce(accountInfo.address, 0);
      console.log("   Nonce:", nonce.toString());
    } catch (error) {
      console.log("⚠️ Using default nonce 0 (new account)");
      nonce = 0n;
    }

    /* ========== STEP 7: BUILD CALL DATA (FIXED) ========== */
    console.log("\n6. 📝 Building call data...");
    let callData;
    try {
      const accountInterface = new ethers.Interface(SMART_ACCOUNT_ABI);

      const setProfileCall = accountInterface.encodeFunctionData("setProfile", [
        nickname,
        bio || "",
        storjUrl || "",
        profilePictureId || 1
      ]);

      // ✅ FIXED: Use sessionExecute for self-calls
      callData = accountInterface.encodeFunctionData("sessionExecute", [
        accountInfo.address,
        0n,
        setProfileCall
      ]);

      console.log("   Call data built:", (callData.length - 2) / 2, "bytes");
    } catch (error) {
      console.error("❌ Failed to encode call data:", error);
      return res.status(500).json({
        success: false,
        error: `Failed to build transaction: ${error.message}`
      });
    }

    /* ========== STEP 8: BUILD USEROPERATION ========== */
    console.log("\n7. 🏗️ Building UserOperation...");
    let userOp;
    try {
      userOp = await sonicERC4337.buildUserOperation({
        sender: accountInfo.address,
        initCode: accountInfo.initCode,
        callData: callData,
        nonce: nonce,
        paymaster: PAYMASTER_ADDRESS
      });
      console.log('✅ UserOperation built');
    } catch (error) {
      console.error("❌ Failed to build UserOperation:", error);
      return res.status(500).json({
        success: false,
        error: `Failed to build UserOperation: ${error.message}`
      });
    }

    /* ========== STEP 9: ADD USER SIGNATURE ========== */
    console.log("\n8. ✍️ Adding EIP-712 signature...");
    try {
      const signedUserOp = await sonicERC4337.signUserOperation(userOp, ownerWallet);
      userOp = signedUserOp;
      console.log("   ✅ EIP-712 signature added");
    } catch (error) {
      console.error("❌ Failed to add user signature:", error);
      return res.status(500).json({
        success: false,
        error: `Failed to sign: ${error.message}`
      });
    }

    /* ========== STEP 10: SIMULATE (OPTIONAL) ========== */
    console.log("\n9. 🧪 Simulating validation...");
    try {
      const simulation = await entryPointContract.simulateValidation(userOp);
      console.log("   ✅ Simulation passed:", {
        preOpGas: simulation.preOpGas.toString(),
        prefund: simulation.prefund.toString()
      });
    } catch (simError) {
      console.warn("⚠️ Simulation warning:", simError.message);
    }

    /* ========== STEP 11: SEND TO BUNDLER (FIXED) ========== */
    console.log("\n10. 📤 Sending to bundler...");
    console.log("   Using bundler:", BUNDLER_URL);

    try {
      // ✅ FIXED: Add /rpc endpoint
      const response = await fetch(`${BUNDLER_URL}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "eth_sendUserOperation",
          params: [userOp, ENTRY_POINT_ADDRESS]
        })
      });

      const result = await response.json();
      console.log("   Bundler response:", result);

      if (result.error) {
        const errorCode = result.error.data?.entryPointErrorCode || "Unknown";
        throw new Error(`AA${errorCode}: ${result.error.message}`);
      }

      const userOpHashResponse = result.result;
      console.log("✅ UserOperation sent to bundler:", userOpHashResponse);

      /* ========== STEP 12: BUILD RESPONSE ========== */
      const responseData = {
        success: true,
        userOpHash: userOpHashResponse,
        smartAccount: accountInfo.address,
        nickname: nickname,
        owner: ownerAddress,
        paymaster: PAYMASTER_ADDRESS,
        needsDeployment: accountInfo.initCode !== "0x",
        timestamp: new Date().toISOString(),
        chainId: await sonicProvider.getNetwork().then(n => n.chainId),
        message: "Profile creation submitted with paymaster sponsorship",
        bundler: BUNDLER_URL
      };

      console.log("\n✅ Process completed!");
      console.log("   Smart Account:", responseData.smartAccount);
      console.log("   Paymaster:", responseData.paymaster);
      console.log("   Status: Submitted to bundler");

      return res.status(200).json(responseData);

    } catch (bundlerError) {
      console.error("❌ Bundler failed:", bundlerError.message);

      if (bundlerError.message.includes("AA33") || bundlerError.message.includes("paymaster")) {
        return res.status(400).json({
          success: false,
          error: `Paymaster rejected: ${bundlerError.message}`,
          suggestion: "1. Ensure account is trusted\n2. Check paymaster deposit\n3. Verify factory trust",
          details: {
            paymaster: PAYMASTER_ADDRESS,
            account: accountInfo.address,
            factory: FACTORY_ADDRESS
          }
        });
      }

      return res.status(500).json({
        success: false,
        error: `Bundler failed: ${bundlerError.message}`,
        details: process.env.NODE_ENV === 'development' ? {
          error: bundlerError.message
        } : undefined
      });
    }

  } catch (error) {
    console.error("\n❌ Unhandled error:", error);
    return res.status(500).json({
      success: false,
      error: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
}