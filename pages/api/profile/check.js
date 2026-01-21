// pages/api/profile/check.js - UPDATED FOR NEW CONTRACTS
import { ethers } from "ethers";
import { sonicERC4337 } from "../../../utils/sonic/erc4337";

// Get addresses from environment
const FACTORY_ADDRESS = process.env.NEXT_PUBLIC_SONIC_ACCOUNT_FACTORY_ADDRESS;
const REGISTRY_ADDRESS = process.env.NEXT_PUBLIC_NICKNAME_REGISTRY_ADDRESS;
const RPC_URL = process.env.NEXT_PUBLIC_SONIC_CHAIN_RPC || "https://rpc.testnet.soniclabs.com";

// Provider
const provider = new ethers.JsonRpcProvider(RPC_URL);

// Nickname Registry ABI
const REGISTRY_ABI = [
  "function getAddressNickname(address wallet) view returns (string memory)",
  "function hasNickname(address wallet) view returns (bool)"
];

// Smart Account ABI (UserProfile4337)
const SMART_ACCOUNT_ABI = [
  "function owner() view returns (address)",
  "function profile() view returns (tuple(string nickname, string bio, string storjUrl, uint256 pictureId, uint256 updatedAt))",
  "function hasProfile() view returns (bool)"
];

export default async function handler(req, res) {
  try {
    if (req.method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }

    const { walletAddress, username } = req.body;

    if (!walletAddress || walletAddress.length !== 42) {
      return res.status(400).json({ error: "Valid walletAddress required (42 chars)" });
    }

    console.log("🔍 Checking profile for:", walletAddress);

    // Normalize address
    const normalizedAddress = sonicERC4337.normalizeAddress(walletAddress);

    let profileData = {
      exists: false,
      smartAccountExists: false,
      hasNickname: false,
      nickname: "",
      bio: "",
      storjUrl: "",
      pictureId: 0,
      updatedAt: 0
    };

    /* ------------------------------------------------------------------
       1) CHECK NICKNAME FROM REGISTRY
    ------------------------------------------------------------------ */
    if (REGISTRY_ADDRESS) {
      try {
        const registry = new ethers.Contract(REGISTRY_ADDRESS, REGISTRY_ABI, provider);

        // Check if address has nickname
        const hasNickname = await registry.hasNickname(normalizedAddress);
        profileData.hasNickname = hasNickname;

        if (hasNickname) {
          const nickname = await registry.getAddressNickname(normalizedAddress);
          profileData.nickname = nickname;
        }
      } catch (error) {
        console.log("⚠️ Could not check nickname registry:", error.message);
      }
    }

    /* ------------------------------------------------------------------
       2) CHECK SMART ACCOUNT EXISTENCE
    ------------------------------------------------------------------ */
    let smartAccountAddress = normalizedAddress;

    // If username provided, get predicted smart account address
    if (username && FACTORY_ADDRESS) {
      try {
        const factoryABI = [
          "function getAddressByUsername(address owner, string memory username) view returns (address)"
        ];
        const factory = new ethers.Contract(FACTORY_ADDRESS, factoryABI, provider);
        smartAccountAddress = await factory.getAddressByUsername(normalizedAddress, username);
        console.log(`   Predicted smart account: ${smartAccountAddress}`);
      } catch (error) {
        console.log("⚠️ Could not predict smart account:", error.message);
      }
    }

    // Check if smart account exists
    const smartAccountCode = await provider.getCode(smartAccountAddress);
    profileData.smartAccountExists = smartAccountCode !== '0x';

    /* ------------------------------------------------------------------
       3) GET PROFILE DATA FROM SMART ACCOUNT
    ------------------------------------------------------------------ */
    if (profileData.smartAccountExists) {
      try {
        const smartAccount = new ethers.Contract(smartAccountAddress, SMART_ACCOUNT_ABI, provider);

        // Check if has profile
        const hasProfile = await smartAccount.hasProfile();
        profileData.exists = hasProfile;

        if (hasProfile) {
          // Get full profile
          const rawProfile = await smartAccount.profile();

          profileData = {
            ...profileData,
            exists: true,
            nickname: rawProfile.nickname || profileData.nickname,
            bio: rawProfile.bio || "",
            storjUrl: rawProfile.storjUrl || "",
            pictureId: Number(rawProfile.pictureId) || 0,
            updatedAt: Number(rawProfile.updatedAt) || 0
          };
        }
      } catch (error) {
        console.log("⚠️ Could not read smart account profile:", error.message);
      }
    }

    /* ------------------------------------------------------------------
       4) RETURN RESPONSE
    ------------------------------------------------------------------ */
    console.log("✅ Profile check complete:", {
      exists: profileData.exists,
      hasNickname: profileData.hasNickname,
      smartAccountExists: profileData.smartAccountExists
    });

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
      smartAccountAddress: smartAccountAddress,
      hasNickname: profileData.hasNickname,
      smartAccountExists: profileData.smartAccountExists,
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