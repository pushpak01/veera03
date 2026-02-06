// scripts/trust-account.js
const { ethers } = require("ethers");
require("dotenv").config();

// Paymaster ABI (just the functions we need)
const PAYMASTER_ABI = [
  "function trustAccount(address account, uint256 limit) external",
  "function untrustAccount(address account) external",
  "function addTrustedFactory(address factory) external",
  "function removeTrustedFactory(address factory) external",
  "function getAccountInfo(address account) view returns (bool isTrusted, uint256 spendingLimit, uint256 totalSpent, uint256 remainingLimit, uint48 lastUsed)",
  "function trustedFactories(address) view returns (bool)",
  "function canSponsor(address account, uint256 maxCost) view returns (bool canSponsorNow, string memory reason)",
  "function paused() view returns (bool)"
];

async function main() {
  console.log("🔧 Account Trust Management Script");
  console.log("===================================");

  // Load environment variables
  const RPC_URL = process.env.NEXT_PUBLIC_SONIC_CHAIN_RPC || "https://rpc.testnet.soniclabs.com";
  const PAYMASTER_ADDRESS = process.env.NEXT_PUBLIC_SONIC_PAYMASTER_ADDRESS;
  const PAYMASTER_ADMIN_PRIVATE_KEY = process.env.DEPLOYER_PRIVATE_KEY;
  const FACTORY_ADDRESS = process.env.NEXT_PUBLIC_SONIC_ACCOUNT_FACTORY_ADDRESS;

  if (!PAYMASTER_ADDRESS) {
    console.error("❌ Error: NEXT_PUBLIC_SONIC_PAYMASTER_ADDRESS not set in .env");
    process.exit(1);
  }

  if (!PAYMASTER_ADMIN_PRIVATE_KEY) {
    console.error("❌ Error: PAYMASTER_ADMIN_PRIVATE_KEY not set in .env");
    console.log("💡 Create a new wallet and fund it with SONIC for paymaster admin");
    process.exit(1);
  }

  // Parse command line arguments
  const args = process.argv.slice(2);
  const command = args[0];
  const targetAddress = args[1];

  if (!command) {
    console.log("Usage: node scripts/trust-account.js <command> [address]");
    console.log("\nCommands:");
    console.log("  trust <account_address>       - Trust a smart account");
    console.log("  untrust <account_address>     - Remove trust from account");
    console.log("  trust-factory                 - Trust the factory");
    console.log("  check <account_address>       - Check account status");
    console.log("  check-factory                 - Check factory status");
    console.log("  list                          - List all commands");
    return;
  }

  // Setup provider and wallet
  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const adminWallet = new ethers.Wallet(PAYMASTER_ADMIN_PRIVATE_KEY, provider);
  const paymaster = new ethers.Contract(PAYMASTER_ADDRESS, PAYMASTER_ABI, adminWallet);

  console.log(`📋 Configuration:`);
  console.log(`   Network: ${(await provider.getNetwork()).name}`);
  console.log(`   Paymaster: ${PAYMASTER_ADDRESS}`);
  console.log(`   Admin: ${adminWallet.address}`);
  console.log(`   Admin Balance: ${ethers.formatEther(await provider.getBalance(adminWallet.address))} SONIC`);
  console.log("");

  try {
    switch (command) {
      case "trust":
        await trustAccount(targetAddress, paymaster, adminWallet);
        break;

      case "untrust":
        await untrustAccount(targetAddress, paymaster, adminWallet);
        break;

      case "trust-factory":
        if (!FACTORY_ADDRESS) {
          console.error("❌ FACTORY_ADDRESS not set in .env");
          process.exit(1);
        }
        await trustFactory(FACTORY_ADDRESS, paymaster, adminWallet);
        break;

      case "check":
        await checkAccount(targetAddress, paymaster);
        break;

      case "check-factory":
        if (!FACTORY_ADDRESS) {
          console.error("❌ FACTORY_ADDRESS not set in .env");
          process.exit(1);
        }
        await checkFactory(FACTORY_ADDRESS, paymaster);
        break;

      case "list":
        showHelp();
        break;

      default:
        console.error(`❌ Unknown command: ${command}`);
        showHelp();
    }
  } catch (error) {
    console.error(`❌ Error: ${error.message}`);
    if (error.transaction) {
      console.error("Transaction details:", error.transaction);
    }
    process.exit(1);
  }
}

async function trustAccount(accountAddress, paymaster, adminWallet) {
  if (!ethers.isAddress(accountAddress)) {
    console.error("❌ Invalid account address");
    return;
  }

  console.log(`🤝 Trusting account: ${accountAddress}`);

  // Check current status
  try {
    const info = await paymaster.getAccountInfo(accountAddress);
    console.log(`   Current status: ${info.isTrusted ? "Already trusted" : "Not trusted"}`);
    if (info.isTrusted) {
      console.log(`   Spending limit: ${ethers.formatEther(info.spendingLimit)} SONIC`);
      console.log(`   Total spent: ${ethers.formatEther(info.totalSpent)} SONIC`);
      console.log(`   Remaining: ${ethers.formatEther(info.remainingLimit)} SONIC`);
      return;
    }
  } catch {
    console.log("   Account not found in paymaster (will be newly trusted)");
  }

  // Set spending limit (0.1 SONIC default)
  const spendingLimit = ethers.parseEther("0.1");

  console.log(`   Setting spending limit: ${ethers.formatEther(spendingLimit)} SONIC`);

  // Send transaction
  const tx = await paymaster.trustAccount(accountAddress, spendingLimit);
  console.log(`   Transaction sent: ${tx.hash}`);

  console.log("⏳ Waiting for confirmation...");
  const receipt = await tx.wait();

  console.log(`✅ Account trusted!`);
  console.log(`   Block: ${receipt.blockNumber}`);
  console.log(`   Gas used: ${receipt.gasUsed.toString()}`);
}

async function untrustAccount(accountAddress, paymaster, adminWallet) {
  if (!ethers.isAddress(accountAddress)) {
    console.error("❌ Invalid account address");
    return;
  }

  console.log(`🚫 Removing trust from account: ${accountAddress}`);

  // Check if account exists
  try {
    const info = await paymaster.getAccountInfo(accountAddress);
    if (!info.isTrusted) {
      console.log("   Account is already not trusted");
      return;
    }
  } catch {
    console.log("   Account not found in paymaster");
    return;
  }

  // Send transaction
  const tx = await paymaster.untrustAccount(accountAddress);
  console.log(`   Transaction sent: ${tx.hash}`);

  console.log("⏳ Waiting for confirmation...");
  const receipt = await tx.wait();

  console.log(`✅ Account trust removed!`);
  console.log(`   Block: ${receipt.blockNumber}`);
}

async function trustFactory(factoryAddress, paymaster, adminWallet) {
  console.log(`🏭 Trusting factory: ${factoryAddress}`);

  // Check current status
  const isCurrentlyTrusted = await paymaster.trustedFactories(factoryAddress);
  console.log(`   Current status: ${isCurrentlyTrusted ? "Already trusted" : "Not trusted"}`);

  if (isCurrentlyTrusted) {
    console.log("✅ Factory is already trusted");
    return;
  }

  // Send transaction
  const tx = await paymaster.addTrustedFactory(factoryAddress);
  console.log(`   Transaction sent: ${tx.hash}`);

  console.log("⏳ Waiting for confirmation...");
  const receipt = await tx.wait();

  console.log(`✅ Factory trusted!`);
  console.log(`   Block: ${receipt.blockNumber}`);
  console.log(`   Gas used: ${receipt.gasUsed.toString()}`);
  console.log(`\n💡 All accounts created by this factory will now be auto-trusted!`);
}

async function checkAccount(accountAddress, paymaster) {
  if (!ethers.isAddress(accountAddress)) {
    console.error("❌ Invalid account address");
    return;
  }

  console.log(`🔍 Checking account: ${accountAddress}`);

  try {
    const info = await paymaster.getAccountInfo(accountAddress);

    console.log(`   Trust Status: ${info.isTrusted ? "✅ TRUSTED" : "❌ NOT TRUSTED"}`);
    console.log(`   Spending Limit: ${ethers.formatEther(info.spendingLimit)} SONIC`);
    console.log(`   Total Spent: ${ethers.formatEther(info.totalSpent)} SONIC`);
    console.log(`   Remaining Limit: ${ethers.formatEther(info.remainingLimit)} SONIC`);
    console.log(`   Last Used: ${info.lastUsed > 0 ? new Date(info.lastUsed * 1000).toLocaleString() : "Never"}`);

    // Check if can sponsor
    const testAmount = ethers.parseEther("0.01");
    try {
      const [canSponsor, reason] = await paymaster.canSponsor(accountAddress, testAmount);
      console.log(`   Can sponsor ${ethers.formatEther(testAmount)} SONIC? ${canSponsor ? "✅ YES" : `❌ NO (${reason})`}`);
    } catch {
      console.log(`   Can sponsor check: Not available`);
    }

  } catch (error) {
    console.log(`   Account not found in paymaster: ${error.message}`);
  }
}

async function checkFactory(factoryAddress, paymaster) {
  console.log(`🔍 Checking factory: ${factoryAddress}`);

  const isTrusted = await paymaster.trustedFactories(factoryAddress);
  console.log(`   Trust Status: ${isTrusted ? "✅ TRUSTED" : "❌ NOT TRUSTED"}`);

  if (isTrusted) {
    console.log(`   ✅ Accounts from this factory will be auto-trusted`);
  } else {
    console.log(`   ❌ Accounts from this factory will NOT be auto-trusted`);
  }
}

function showHelp() {
  console.log("\n📖 Available Commands:");
  console.log("=====================");
  console.log("1. Trust a specific account:");
  console.log("   node scripts/trust-account.js trust 0x1234...");
  console.log("");
  console.log("2. Remove trust from an account:");
  console.log("   node scripts/trust-account.js untrust 0x1234...");
  console.log("");
  console.log("3. Trust the factory (auto-trusts all accounts):");
  console.log("   node scripts/trust-account.js trust-factory");
  console.log("");
  console.log("4. Check account status:");
  console.log("   node scripts/trust-account.js check 0x1234...");
  console.log("");
  console.log("5. Check factory status:");
  console.log("   node scripts/trust-account.js check-factory");
  console.log("");
  console.log("6. Show this help:");
  console.log("   node scripts/trust-account.js list");
}

// Run the script
main().catch((error) => {
  console.error("❌ Script failed:", error);
  process.exit(1);
});