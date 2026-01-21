// pages/api/profile/check-nickname.js - UPDATED
import { ethers } from "ethers";
import { sonicERC4337 } from "../../../utils/sonic/erc4337";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { nickname, walletAddress } = req.body;

    if (!nickname || nickname.length < 3) {
      return res.status(400).json({ error: "Nickname must be at least 3 characters" });
    }

    console.log(`🔍 Checking nickname: "${nickname}"`);

    // Check nickname availability
    const availability = await sonicERC4337.checkNicknameAvailability(nickname);

    if (!availability.available) {
      return res.status(200).json({
        available: false,
        reason: availability.reason,
        message: "Nickname is not available"
      });
    }

    // If wallet address provided, check if they already own it
    if (walletAddress) {
      const ownsNickname = await sonicERC4337.isNicknameOwnedByUser(nickname, walletAddress);
      if (ownsNickname) {
        return res.status(200).json({
          available: true,
          ownedByYou: true,
          message: "You already own this nickname"
        });
      }
    }

    // Nickname is available
    return res.status(200).json({
      available: true,
      ownedByYou: false,
      message: "Nickname is available"
    });

  } catch (error) {
    console.error("Nickname check error:", error);
    return res.status(500).json({
      error: error.message || "Server error",
    });
  }
}