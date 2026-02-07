// pages/api/profile/check.js - UPDATED
import { ethers } from "ethers";
import { sonicERC4337 } from "../../../utils/sonic/erc4337";
import { SMART_ACCOUNT_ABI } from "../../../utils/sonic/abi.js";

export default async function handler(req, res) {
  try {
    if (req.method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }

    const { walletAddress, username } = req.body;

    if (!walletAddress || !ethers.isAddress(walletAddress)) {
      return res.status(400).json({ error: "Valid wallet address required" });
    }

    console.log("🔍 Checking profile for:", walletAddress);

    const normalizedAddress = sonicERC4337.normalizeAddress(walletAddress);
    let profileData = {
      exists: false,
      smartAccountExists: false,
      nickname: "",
      bio: "",
      storjUrl: "",
      pictureId: 0,
      updatedAt: 0,
      owner: normalizedAddress
    };

    // If username provided, get predicted account
    let smartAccountAddress = normalizedAddress;

    if (username) {
      try {
        const accountInfo = await sonicERC4337.getSmartAccountInfo(normalizedAddress, username);
        smartAccountAddress = accountInfo.address;
        profileData.smartAccountExists = accountInfo.exists;
      } catch (error) {
        console.log("⚠️ Could not predict smart account:", error.message);
      }
    }

    // Check if smart account exists
    const code = await sonicERC4337.getProvider().getCode(smartAccountAddress);
    profileData.smartAccountExists = code !== '0x';

    // Get profile data if account exists
    if (profileData.smartAccountExists) {
      const profileCheck = await sonicERC4337.checkProfileExists(smartAccountAddress);

      if (profileCheck.exists) { // ✅ JUST check .exists
        // ✅ FETCH PROFILE DATA DIRECTLY:
        const account = new ethers.Contract(
          smartAccountAddress,
          SMART_ACCOUNT_ABI, // Import this!
          sonicERC4337.getProvider()
        );

        const profile = await account.profile(); // ✅ Direct contract call
        const owner = await account.owner();     // ✅ Get owner

        profileData = {
          ...profileData,
          exists: true,
          nickname: profile.nickname,
          bio: profile.bio,
          storjUrl: profile.storjUrl,
          pictureId: profile.pictureId,
          updatedAt: Number(profile.updatedAt),
          owner: owner
        };
      }
    }

    // Check nickname registry if no profile found
    if (!profileData.exists && username) {
      try {
        const registry = sonicERC4337.getRegistryContract();
        const nicknameData = await registry.getNicknameData(username);

        if (nicknameData.owner === smartAccountAddress) {
          profileData.nickname = username;
        }
      } catch (error) {
        console.log("⚠️ Could not check nickname registry:", error.message);
      }
    }

    return res.status(200).json({
      success: true,
      exists: profileData.exists,
      profile: profileData.exists ? {
        nickname: profileData.nickname,
        bio: profileData.bio,
        storjUrl: profileData.storjUrl,
        profilePictureId: profileData.pictureId,
        updatedAt: profileData.updatedAt
      } : null,
      walletAddress: normalizedAddress,
      smartAccountAddress,
      smartAccountExists: profileData.smartAccountExists,
      owner: profileData.owner,
      timestamp: new Date().toISOString()
    });

  } catch (err) {
    console.error("❌ /api/profile/check error:", err);
    return res.status(500).json({
      success: false,
      error: err.message || "Internal server error",
    });
  }
}