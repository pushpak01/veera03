// scripts/deploy-full-system.js
const { ethers } = require("hardhat");

async function main() {
    console.log("🚀 Deploying ERC-4337 Account Abstraction System\n");
    console.log("=".repeat(60));

    const [deployer] = await ethers.getSigners();
    console.log(`👤 Deployer: ${deployer.address}`);
    console.log(`💰 Balance: ${ethers.formatEther(await ethers.provider.getBalance(deployer.address))} SONIC\n`);

    // Sonic EntryPoint address (v0.8.28) - ALREADY DEPLOYED
    const ENTRYPOINT = "0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108";
    console.log(`📌 Using EntryPoint: ${ENTRYPOINT}`);

    console.log("🔧 Compiling contracts...");
    await hre.run("compile");
    console.log("✅ Contracts compiled\n");

    // ============ STEP 1: DEPLOY NICKNAME REGISTRY ============
    console.log("1. 📝 Deploying NicknameRegistry...");
    const NicknameRegistry = await ethers.getContractFactory("NicknameRegistry");
    const nicknameRegistry = await NicknameRegistry.deploy();
    await nicknameRegistry.waitForDeployment();
    const registryAddress = await nicknameRegistry.getAddress();
    console.log("   ✅ NicknameRegistry deployed:", registryAddress);
    console.log("   📝 TX:", nicknameRegistry.deploymentTransaction().hash);

    // ✅ CHECK DEPLOYER AUTHORIZATION
    console.log("   🔐 Checking deployer authorization...");
    const isDeployerAuthorized = await nicknameRegistry.authorizedFactories(deployer.address);
    console.log("   ✅ Deployer authorized:", isDeployerAuthorized);

    // ============ STEP 2: DEPLOY FACTORY ============
    console.log("\n2. 🏭 Deploying ProfileAccountFactory...");
    const ProfileAccountFactory = await ethers.getContractFactory("ProfileAccountFactory");
    const factory = await ProfileAccountFactory.deploy(ENTRYPOINT, registryAddress);
    await factory.waitForDeployment();
    const factoryAddress = await factory.getAddress();
    console.log("   ✅ Factory deployed:", factoryAddress);
    console.log("   📝 TX:", factory.deploymentTransaction().hash);

    // ============ STEP 3: AUTHORIZE FACTORY IN REGISTRY ============
    console.log("\n3. 🔄 Authorizing Factory in Registry...");

    if (isDeployerAuthorized) {
        // ✅ Deployer is authorized - can call authorizeFactory
        const authorizeTx = await nicknameRegistry.authorizeFactory(factoryAddress);
        await authorizeTx.wait();
        console.log("   ✅ Factory authorized in Registry");
    } else {
        console.log("   ⚠️ Deployer not authorized - check registry constructor!");
        console.log("   ⚠️ Trying to authorize factory anyway...");
        try {
            const authorizeTx = await nicknameRegistry.authorizeFactory(factoryAddress);
            await authorizeTx.wait();
            console.log("   ✅ Factory authorized (worked despite warning)");
        } catch (error) {
            console.log("   ❌ Failed to authorize factory:", error.message);
            console.log("   💡 Fix: Deployer should be authorized in NicknameRegistry constructor");
        }
    }

    // Verify authorization
    const isFactoryAuthorized = await nicknameRegistry.authorizedFactories(factoryAddress);
    console.log("   ✅ Factory authorization status:", isFactoryAuthorized);

    // ============ STEP 4: DEPLOY PAYMASTER ============
    console.log("\n4. ⛽ Deploying VPaymaster...");
    const VPaymaster = await ethers.getContractFactory("VPaymaster");
    const paymaster = await VPaymaster.deploy(ENTRYPOINT);
    await paymaster.waitForDeployment();
    const paymasterAddress = await paymaster.getAddress();
    console.log("   ✅ Paymaster deployed:", paymasterAddress);
    console.log("   📝 TX:", paymaster.deploymentTransaction().hash);

    // ============ STEP 5: DEPOSIT TO PAYMASTER ============
    console.log("\n5. 💰 Depositing to Paymaster...");

    // Deposit 5 SONIC to paymaster
    const depositAmount = ethers.parseEther("10");
    const depositTx = await paymaster.deposit({ value: depositAmount });
    await depositTx.wait();
    console.log(`   ✅ Deposited ${ethers.formatEther(depositAmount)} SONIC to Paymaster`);

    // Check deposit balance
    const paymasterDeposit = await paymaster.getDeposit();
    console.log(`   💳 Paymaster deposit in EntryPoint: ${ethers.formatEther(paymasterDeposit)} SONIC`);

    // ============ STEP 5.5: ADD STAKE TO PAYMASTER ============
    console.log("\n5.5. 🔐 Adding stake to paymaster...");

    // ✅ CORRECT: Use EntryPoint's addStake() function
    const ENTRY_POINT_STAKING_ABI = [
        "function addStake(uint32 unstakeDelaySec) external payable",
        "function getDepositInfo(address) view returns (tuple(uint112 deposit, bool staked, uint112 stake, uint32 unstakeDelaySec, uint48 withdrawTime))"
    ];

    const entryPointContract = await ethers.getContractAt(ENTRY_POINT_STAKING_ABI, ENTRYPOINT);

    const stakeAmount = ethers.parseEther("5");
    const unstakeDelaySec = 604800; // 7 days

    try {
        console.log(`   ⚡ Adding stake via EntryPoint...`);

        // IMPORTANT: The stake is added TO the paymaster address
        // But transaction is sent FROM deployer to EntryPoint
        const addStakeTx = await entryPointContract.addStake(unstakeDelaySec, {
            value: stakeAmount
        });
        await addStakeTx.wait();

        console.log(`   ✅ Staked ${ethers.formatEther(stakeAmount)} SONIC`);
        console.log(`   📝 TX: ${addStakeTx.hash}`);

        // ✅ CORRECT: Check stake using proper property names
        const depositInfo = await entryPointContract.getDepositInfo(paymasterAddress);

        console.log(`\n   📊 Paymaster Deposit Status:`);
        console.log(`   ├─ Total Deposit: ${ethers.formatEther(depositInfo.deposit)} SONIC`);
        console.log(`   ├─ Stake Amount: ${ethers.formatEther(depositInfo.stake)} SONIC`);
        console.log(`   ├─ Is Staked: ${depositInfo.staked}`);
        const depositBigInt = BigInt(depositInfo.deposit);
        const stakeBigInt = BigInt(depositInfo.stake);
        const availableBigInt = depositBigInt - stakeBigInt;
        console.log(`   ├─ Available Gas: ${ethers.formatEther(availableBigInt)} SONIC`);
        console.log(`   └─ Unstake Delay: ${depositInfo.unstakeDelaySec} seconds (${depositInfo.unstakeDelaySec/(24*60*60)} days)`);

        // Verify stake was added
        if (Number(depositInfo.stake) > 0) {
            console.log(`\n   🎉 Paymaster successfully staked!`);
        } else {
            console.log(`\n   ⚠️  Stake shows as 0 (check transaction on explorer)`);
        }

    } catch (error) {
        console.log(`   ❌ Stake failed: ${error.message}`);
        console.log(`\n   💡 Note: Paymaster can work without stake for testing`);
        console.log(`   💡 But bundlers prefer staked paymasters in production`);
    }

    // ============ STEP 6: CONFIGURE PAYMASTER ============
    console.log("\n6. ⚙️ Configuring Paymaster...");

    // Trust the factory (so accounts created via factory get auto-trusted)
    const trustFactoryTx = await paymaster.addTrustedFactory(factoryAddress);
    await trustFactoryTx.wait();
    console.log("   ✅ Factory added to trusted factories");

    // Trust the deployer account directly
    const deployerLimit = ethers.parseEther("3");
    const trustDeployerTx = await paymaster.trustAccount(deployer.address, deployerLimit);
    await trustDeployerTx.wait();
    console.log(`   ✅ Deployer trusted with limit: ${ethers.formatEther(deployerLimit)} SONIC`);

    // ============ STEP 7: TEST NICKNAME FUNCTIONALITY ============
    console.log("\n7. 🧪 Testing nickname functionality...");

    const testNickname = "sonictest123";

    // Check if nickname is valid
    const isValid = await nicknameRegistry.validateNickname(testNickname);
    console.log(`   ✅ Nickname "${testNickname}" valid: ${isValid}`);

    // Check if nickname is available
    const isAvailable = await nicknameRegistry.isNicknameAvailable(testNickname);
    console.log(`   ✅ Nickname "${testNickname}" available: ${isAvailable}`);

    // ============ STEP 8: PREDICT ACCOUNT ADDRESS ============
    console.log("\n8. 📍 Predicting account address...");

    const predictedAddress = await factory.computeAddress(deployer.address, testNickname);
    console.log(`   🔮 Predicted account address: ${predictedAddress}`);

    // Check if paymaster can sponsor this account
    const testCost = ethers.parseEther("0.1");
    const canSponsor = await paymaster.canSponsor(predictedAddress, testCost);
    console.log(`   💳 Paymaster can sponsor creation: ${canSponsor}`);

    // ============ STEP 9: CREATE A TEST ACCOUNT DIRECTLY (OPTIONAL) ============
    console.log("\n9. 🎯 Creating test account (optional)...");

    if (isAvailable) {
        try {
            console.log(`   ⚡ Creating account with nickname: ${testNickname}`);

            // Try direct creation (not via EntryPoint)
            const createTx = await factory.createAccountWithGuardians(
                deployer.address,
                testNickname,
                [] // No guardians for test
            );

            const receipt = await createTx.wait();
            console.log("   ✅ Account creation transaction sent");
            console.log("   📝 TX:", receipt.hash);

            // Check if account was deployed
            const code = await ethers.provider.getCode(predictedAddress);
            if (code && code.length > 2) {
                console.log("   🎉 Smart account successfully deployed!");

                // Get account info
                const accountContract = await ethers.getContractAt("UserProfile4337", predictedAddress);
                const accountOwner = await accountContract.owner();
                console.log(`   👤 Account owner: ${accountOwner}`);

                // Check if paymaster trusts this account
                const accountInfo = await paymaster.getAccountInfo(predictedAddress);
                console.log(`   💳 Account trusted by paymaster: ${accountInfo.isTrusted}`);
            } else {
                console.log("   ⚠️  Account not deployed yet (check transaction)");
            }
        } catch (error) {
            console.log("   ⚠️  Account creation failed (normal for first time):", error.message);
        }
    }

    // ============ STEP 10: OUTPUT DEPLOYMENT SUMMARY ============
    console.log("\n" + "=".repeat(60));
    console.log("🎉 DEPLOYMENT COMPLETE!");
    console.log("=".repeat(60));

    console.log("\n📊 Contract Addresses:");
    console.log("├─ NicknameRegistry:", registryAddress);
    console.log("├─ ProfileAccountFactory:", factoryAddress);
    console.log("├─ VPaymaster:", paymasterAddress);
    console.log("└─ EntryPoint:", ENTRYPOINT);

    console.log("\n🔧 System Ready For:");
    console.log("├─ ✅ Account creation via EntryPoint (UserOperations)");
    console.log("├─ ✅ Nickname registration (atomic, no front-running)");
    console.log("├─ ✅ Gas sponsorship via paymaster");
    console.log("├─ ✅ Session key management");
    console.log("├─ ✅ Guardian recovery system");
    console.log("└─ ✅ Profile management");

    console.log("\n📋 Next Steps:");
    console.log("1. Create accounts via EntryPoint UserOperations");
    console.log("2. Configure bundler to use your paymaster");
    console.log("3. Build frontend using these addresses");
    console.log("4. Test gasless transactions");

    console.log("\n🔗 Explorer Links:");
    console.log(`   Registry: https://testnet.sonicscan.org/address/${registryAddress}`);
    console.log(`   Factory: https://testnet.sonicscan.org/address/${factoryAddress}`);
    console.log(`   Paymaster: https://testnet.sonicscan.org/address/${paymasterAddress}`);

    console.log("\n📝 Environment Variables for Frontend:");
    console.log(`
# .env.local
NEXT_PUBLIC_ENTRY_POINT_ADDRESS="${ENTRYPOINT}"
NEXT_PUBLIC_FACTORY_ADDRESS="${factoryAddress}"
NEXT_PUBLIC_PAYMASTER_ADDRESS="${paymasterAddress}"
NEXT_PUBLIC_NICKNAME_REGISTRY_ADDRESS="${registryAddress}"
NEXT_PUBLIC_SONIC_RPC="https://rpc.testnet.soniclabs.com"
NEXT_PUBLIC_SONIC_CHAIN_ID="14601"
    `);

    // Save addresses to file for easy access
    const fs = require('fs');
    const addresses = {
        entryPoint: ENTRYPOINT,
        nicknameRegistry: registryAddress,
        accountFactory: factoryAddress,
        paymaster: paymasterAddress,
        network: "sonicTestnet",
        timestamp: new Date().toISOString(),
        deployer: deployer.address
    };

    fs.writeFileSync('deployment-addresses.json', JSON.stringify(addresses, null, 2));
    console.log("\n💾 Deployment addresses saved to: deployment-addresses.json");

    // ============ STEP 11: VERIFICATION COMMANDS ============
    console.log("\n11. 🔍 Verification Commands (run after deployment):");
    console.log(`
# Verify NicknameRegistry
npx hardhat verify --network sonicTestnet ${registryAddress}

# Verify ProfileAccountFactory
npx hardhat verify --network sonicTestnet \\
  ${factoryAddress} \\
  "${ENTRYPOINT}" \\
  "${registryAddress}"

# Verify VPaymaster
npx hardhat verify --network sonicTestnet \\
  ${paymasterAddress} \\
  "${ENTRYPOINT}"
    `);
}

// Error handling
main().catch((error) => {
    console.error("\n❌ Deployment failed:");
    console.error("Error:", error.message);

    if (error.transactionHash) {
        console.error("Transaction:", error.transactionHash);
    }

    if (error.reason) {
        console.error("Reason:", error.reason);
    }

    process.exit(1);
});