// scripts/fund-paymaster.js
const { ethers } = require("hardhat");

// ⭐ SONIC ENTRYPOINT
const SONIC_ENTRYPOINT = "0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108";

// ⭐ SONIC GAS SETTINGS
const GAS_SETTINGS = {
  gasPrice: ethers.parseUnits("55", "gwei"),
  gasLimit: 5000000
};

// ⭐ FUNDING AMOUNTS
const FUNDING = {
  deposit: ethers.parseEther("10.0"),
  stake: ethers.parseEther("5"),
  unstakeDelay: 86400
};

async function main() {
  console.log("💰 FUNDING & STAKING SONIC PAYMASTER");
  console.log("=====================================");

  const [deployer] = await ethers.getSigners();
  console.log("Deployer:", deployer.address);

  const balance = await ethers.provider.getBalance(deployer.address);
  console.log("Balance:", ethers.formatEther(balance), "SONIC");

  // Check balance
  const needed = FUNDING.deposit + FUNDING.stake;
  if (balance < needed) {
    console.error(`❌ INSUFFICIENT BALANCE!`);
    console.error(`   Need: ${ethers.formatEther(needed)} SONIC`);
    console.error(`   Have: ${ethers.formatEther(balance)} SONIC`);
    console.error("\n🔗 Get SONIC from: https://testnet.soniclabs.com/account");
    process.exit(1);
  }

  // ⭐ 1. LOAD PAYMASTER ADDRESS FROM ENV
  const paymasterAddr = process.env.NEXT_PUBLIC_SONIC_PAYMASTER_ADDRESS;
  if (!paymasterAddr) {
    console.error("❌ NEXT_PUBLIC_SONIC_PAYMASTER_ADDRESS not set in .env.local");
    console.error("   Run deployment first: npm run deploy:sonic");
    process.exit(1);
  }

  console.log("\n🔗 Paymaster:", paymasterAddr);

  // ⭐ 2. ATTACH TO PAYMASTER (for ownership check only)
  const paymaster = await ethers.getContractAt("VPaymaster", paymasterAddr);

  // Check ownership
  const owner = await paymaster.owner();
  console.log("   Owner:", owner);
  console.log("   Matches?", owner.toLowerCase() === deployer.address.toLowerCase() ? "✅ YES" : "❌ NO");

  // ⭐ 3. LOAD ENTRYPOINT CONTRACT
  console.log("\n📋 Loading EntryPoint contract...");

  // EntryPoint ABI for deposit function
  const entryPointABI = [
    "function depositTo(address account) payable",
    "function balanceOf(address account) view returns (uint256)",
    "function getDepositInfo(address account) view returns (uint112 totalDeposit, uint256 staked, uint32 unstakeDelaySec, uint64 withdrawTime)"
  ];

  const entryPoint = await ethers.getContractAt(entryPointABI, SONIC_ENTRYPOINT);

  // ⭐ 4. CHECK CURRENT STATUS
  console.log("\n🔍 Checking current status...");

  const currentDeposit = await entryPoint.balanceOf(paymasterAddr);
  console.log("   Current deposit:", ethers.formatEther(currentDeposit), "SONIC");

  // Check deposit info
  try {
    const depositInfo = await entryPoint.getDepositInfo(paymasterAddr);
    console.log("   Current stake:", ethers.formatEther(depositInfo.staked), "SONIC");
    console.log("   Unstake delay:", depositInfo.unstakeDelaySec, "seconds");
  } catch (error) {
    console.log("   No existing stake found");
  }

  // ⭐ 5. FUND PAYMASTER DEPOSIT (DIRECT TO ENTRYPOINT)
  console.log("\n💸 Funding deposit...");
  console.log(`   Amount: ${ethers.formatEther(FUNDING.deposit)} SONIC`);

  // Direct deposit to EntryPoint
  const depositTx = await entryPoint.depositTo(paymasterAddr, {
    value: FUNDING.deposit,
    ...GAS_SETTINGS
  });

  console.log("   Transaction:", depositTx.hash);
  console.log("   Waiting for confirmation...");

  const depositReceipt = await depositTx.wait();
  console.log("   ✅ Deposit confirmed in block:", depositReceipt.blockNumber);

  const newDeposit = await entryPoint.balanceOf(paymasterAddr);
  console.log("   New deposit:", ethers.formatEther(newDeposit), "SONIC");

  // ⭐ 6. STAKE PAYMASTER (OPTIONAL)
  console.log("\n🔒 Staking paymaster...");
  console.log(`   Stake amount: ${ethers.formatEther(FUNDING.stake)} SONIC`);
  console.log(`   Unstake delay: ${FUNDING.unstakeDelay} seconds (24 hours)`);

  try {
    // First, check if paymaster supports addStake
    const paymasterABI = [
      ...paymaster.interface.fragments,
      "function addStake(uint32 unstakeDelaySec) payable"
    ];

    const paymasterWithStake = await ethers.getContractAt(paymasterABI, paymasterAddr);

    // Add stake through paymaster
    const stakeTx = await paymasterWithStake.addStake(FUNDING.unstakeDelay, {
      value: FUNDING.stake,
      ...GAS_SETTINGS
    });

    console.log("   Stake transaction:", stakeTx.hash);
    console.log("   Waiting for confirmation...");

    await stakeTx.wait();
    console.log("   ✅ Stake added successfully");

    // Verify stake
    const updatedDepositInfo = await entryPoint.getDepositInfo(paymasterAddr);
    console.log("   New stake amount:", ethers.formatEther(updatedDepositInfo.staked), "SONIC");
    console.log("   Unstake delay:", updatedDepositInfo.unstakeDelaySec, "seconds");

  } catch (error) {
    console.log("   ⚠️  Staking method not available or failed");
    console.log("   Note: Paymaster will work without stake, but may have limitations");
    console.log("   Error details:", error.message);
  }

  // ⭐ 7. VERIFY FINAL STATUS
  console.log("\n✅ FINAL VERIFICATION:");
  console.log("   Paymaster address:", paymasterAddr);
  console.log("   Total deposit:", ethers.formatEther(newDeposit), "SONIC");

  const finalDepositInfo = await entryPoint.getDepositInfo(paymasterAddr);
  console.log("   Staked amount:", ethers.formatEther(finalDepositInfo.staked), "SONIC");
  console.log("   Unstake delay:", finalDepositInfo.unstakeDelaySec, "seconds");

  console.log("   Can sponsor gas:", newDeposit >= ethers.parseEther("0.1") ? "✅ YES" : "❌ NO");

  console.log("\n🔗 View on Sonicscan:");
  console.log(`   Paymaster: https://testnet.sonicscan.org/address/${paymasterAddr}`);
  console.log(`   EntryPoint: https://testnet.sonicscan.org/address/${SONIC_ENTRYPOINT}`);

  console.log("\n🎉 PAYMASTER FUNDED & READY!");
  console.log("=============================");
  console.log("Next steps:");
  console.log("1. Update your bundler configuration");
  console.log("2. Test user operations with paymaster");
  console.log("3. Monitor deposit balance and top up as needed");
}

main().catch((error) => {
  console.error("❌ Funding failed:", error);
  process.exitCode = 1;
});