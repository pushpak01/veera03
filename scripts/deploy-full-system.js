// scripts/deploy-full-system.js - SECURE VERSION
const { ethers } = require("hardhat");

async function main() {
    console.log("🚀 Deploying SECURE Account Abstraction System\n");
    console.log("=".repeat(60));

    const [deployer] = await ethers.getSigners();
    console.log(`👤 Deployer: ${deployer.address}`);
    console.log(`💰 Balance: ${ethers.formatEther(await ethers.provider.getBalance(deployer.address))} SONIC\n`);

    // Sonic EntryPoint address (v0.8) - ALREADY DEPLOYED
    const ENTRYPOINT = "0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108";

    console.log("🔧 Compiling SECURE contracts...");
    await hre.run("compile");
    console.log("✅ SECURE contracts compiled\n");

    // ============ STEP 1: DEPLOY FIXED NICKNAME REGISTRY ============
    console.log("1. 📝 Deploying SECURE NicknameRegistry...");
    const NicknameRegistry = await ethers.getContractFactory("NicknameRegistry");
    const nicknameRegistry = await NicknameRegistry.deploy(deployer.address); // Temporary owner
    await nicknameRegistry.waitForDeployment();
    const registryAddress = await nicknameRegistry.getAddress();
    console.log("   ✅ SECURE NicknameRegistry:", registryAddress);
    console.log("   📝 TX:", nicknameRegistry.deploymentTransaction().hash);

    // ============ STEP 2: DEPLOY FIXED FACTORY ============
    console.log("\n2. 🏭 Deploying SECURE ProfileAccountFactory...");
    const ProfileAccountFactory = await ethers.getContractFactory("ProfileAccountFactory");
    const factory = await ProfileAccountFactory.deploy(ENTRYPOINT, registryAddress);
    await factory.waitForDeployment();
    const factoryAddress = await factory.getAddress();
    console.log("   ✅ SECURE Factory:", factoryAddress);
    console.log("   📝 TX:", factory.deploymentTransaction().hash);

    // ============ STEP 3: UPDATE REGISTRY WITH FACTORY ADDRESS ============
    console.log("\n3. 🔄 Transferring Registry ownership to Factory...");

    // Update factory in registry
    const updateTx = await nicknameRegistry.updateFactory(factoryAddress);
    await updateTx.wait();
    console.log("   ✅ Registry factory updated");
    console.log("   📝 TX:", updateTx.hash);

    // Verify factory was set
    const currentFactory = await nicknameRegistry.factory();
    console.log("   ✅ Verified Factory in Registry:", currentFactory);

    // ============ STEP 4: DEPLOY SECURE VPAYMASTER WITH SPENDING LIMITS ============
    console.log("\n4. ⛽ Deploying SECURE VPaymaster...");
    const VPaymaster = await ethers.getContractFactory("VPaymaster");
    const paymaster = await VPaymaster.deploy(ENTRYPOINT, deployer.address);
    await paymaster.waitForDeployment();
    const paymasterAddress = await paymaster.getAddress();
    console.log("   ✅ SECURE Paymaster:", paymasterAddress);
    console.log("   📝 TX:", paymaster.deploymentTransaction().hash);

    // ============ STEP 5: DEPOSIT TO PAYMASTER ============
    console.log("\n5. 💰 Depositing to Paymaster EntryPoint...");

    // Deposit some ETH to paymaster for gas sponsorship
    const depositAmount = ethers.parseEther("0.5");
    const depositTx = await paymaster.depositToEntryPoint({ value: depositAmount });
    await depositTx.wait();

    // Get deposit info
    const depositInfo = await paymaster.getEntryPointDepositInfo();
    console.log(`   ✅ Deposited ${ethers.formatEther(depositAmount)} SONIC to EntryPoint`);
    console.log(`   📝 Paymaster deposit in EntryPoint: ${ethers.formatEther(depositInfo.depositAmount)} SONIC`);
    console.log("   📝 TX:", depositTx.hash);

    // ============ STEP 6: CONFIGURE PAYMASTER TRUST ============
    console.log("\n6. 🤝 Configuring Paymaster Trust...");

    // Trust the factory
    const trustFactoryTx = await paymaster.trustFactory(factoryAddress);
    await trustFactoryTx.wait();
    console.log("   ✅ Factory trusted in Paymaster");

    // Check if factory is trusted
    const isFactoryTrusted = await paymaster.isFactoryTrusted(factoryAddress);
    console.log(`   ✅ Verified Factory trusted: ${isFactoryTrusted}`);

    // Set default spending limit (0.1 SONIC per account)
    const defaultLimit = ethers.parseEther("0.1");
    const setLimitTx = await paymaster.setDefaultSpendingLimit(defaultLimit);
    await setLimitTx.wait();
    console.log(`   ✅ Default spending limit set: ${ethers.formatEther(defaultLimit)} SONIC`);

    console.log("   📝 TXs:", trustFactoryTx.hash, setLimitTx.hash);

    // ============ STEP 7: TEST ACCOUNT CREATION ============
    console.log("\n7. 🧪 Testing account creation...");

    // Test nickname validation
    const testNickname = "testuser123";
    const isValid = await nicknameRegistry.isValidNickname(testNickname);
    console.log(`   ✅ Nickname "${testNickname}" valid: ${isValid}`);

    const isAvailable = await nicknameRegistry.isNicknameAvailable(testNickname);
    console.log(`   ✅ Nickname "${testNickname}" available: ${isAvailable}`);

    // Test factory canCreateWithUsername
    const [canCreate, reason] = await factory.canCreateWithUsername(deployer.address, testNickname);
    console.log(`   ✅ Can create account: ${canCreate}, Reason: ${reason}`);

    if (canCreate) {
        const predictedAddress = await factory.getAddressByUsername(deployer.address, testNickname);
        console.log(`   ✅ Predicted smart account: ${predictedAddress}`);
    }

    // ============ STEP 8: OUTPUT ============
    console.log("\n" + "=".repeat(60));
    console.log("🎉 SECURE DEPLOYMENT COMPLETE!");
    console.log("=".repeat(60));

    console.log("\n📊 SECURE Contract Addresses:");
    console.log("   NicknameRegistry (Secure):", registryAddress);
    console.log("   ProfileAccountFactory (Secure):", factoryAddress);
    console.log("   VPaymaster (Secure with Spending Limits):", paymasterAddress);
    console.log("   EntryPoint (v0.8.0):", ENTRYPOINT);

    console.log("\n🔐 Security Features Deployed:");
    console.log("   ✅ ECDSA Signature Verification");
    console.log("   ✅ Spending Limits (0.1 SONIC default)");
    console.log("   ✅ Factory Trust System");
    console.log("   ✅ Nonce Validation");
    console.log("   ✅ Proper EntryPoint Integration");

    console.log("\n📋 Update your .env files:");
    console.log(`
# .env.local (frontend)
NEXT_PUBLIC_SONIC_ENTRY_POINT_ADDRESS=${ENTRYPOINT}
NEXT_PUBLIC_SONIC_ACCOUNT_FACTORY_ADDRESS=${factoryAddress}
NEXT_PUBLIC_SONIC_PAYMASTER_ADDRESS=${paymasterAddress}
NEXT_PUBLIC_NICKNAME_REGISTRY_ADDRESS=${registryAddress}
NEXT_PUBLIC_SONIC_RPC_URL=https://rpc.testnet.soniclabs.com
NEXT_PUBLIC_SONIC_CHAIN_ID=14601
NEXT_PUBLIC_SONIC_BUNDLER_URL=http://localhost:4337/
NEXT_PUBLIC_SONIC_EXPLORER_URL=https://testnet.sonicscan.org

# .env (backend)
SONIC_ENTRY_POINT_ADDRESS=${ENTRYPOINT}
SONIC_ACCOUNT_FACTORY_ADDRESS=${factoryAddress}
SONIC_PAYMASTER_ADDRESS=${paymasterAddress}
NICKNAME_REGISTRY_ADDRESS=${registryAddress}
SONIC_RPC_URL=https://rpc.testnet.soniclabs.com
SONIC_CHAIN_ID=14601
SONIC_BUNDLER_URL=http://localhost:4337/
DEPLOYER_PRIVATE_KEY=your_private_key_here
SONIC_GAS_MIN_BASE_GWEI=55
SONIC_GAS_PRIORITY_WEI=1
    `);

    console.log("\n🔗 Explorer Links:");
    console.log(`   Registry: https://testnet.sonicscan.org/address/${registryAddress}`);
    console.log(`   Factory: https://testnet.sonicscan.org/address/${factoryAddress}`);
    console.log(`   Paymaster: https://testnet.sonicscan.org/address/${paymasterAddress}`);

    console.log("\n⚠️  IMPORTANT NEXT STEPS:");
    console.log("   1. Update your contracts/ folder with the SECURE versions");
    console.log("   2. Update your utils/sonic/erc4337.js with the SECURE version");
    console.log("   3. Update your gasless API with the SECURE version");
    console.log("   4. Run this deployment script again");
    console.log("   5. Test gasless profile creation");
    console.log("   6. Monitor paymaster spending limits");

    // ============ STEP 9: VERIFICATION (Optional) ============
    console.log("\n9. 🔍 Verification commands:");
    console.log(`
# Verify contracts on SonicScan
npx hardhat verify --network sonicTestnet ${registryAddress} ${deployer.address}
npx hardhat verify --network sonicTestnet ${factoryAddress} ${ENTRYPOINT} ${registryAddress}
npx hardhat verify --network sonicTestnet ${paymasterAddress} ${ENTRYPOINT} ${deployer.address}

# Test gasless creation
curl -X POST http://localhost:3000/api/profile/create-gasless \\
  -H "Content-Type: application/json" \\
  -d '{
    "username": "testuser",
    "password": "securepassword123",
    "nickname": "testuser123",
    "bio": "Test bio",
    "profilePictureId": 1
  }'
    `);
}

main().catch((error) => {
    console.error("❌ Deployment failed:", error);
    process.exit(1);
});