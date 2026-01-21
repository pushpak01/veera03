// check-and-trust-account.js
const { ethers } = require('ethers');
require('dotenv').config();

// Configuration
const RPC_URL = process.env.SONIC_RPC_URL || "https://rpc.testnet.soniclabs.com";
const PAYMASTER_ADDRESS = "0xF3f5e8c291f6bA20301913468ab38f61F619aa7E";
const ACCOUNT_TO_CHECK = "0xe677b342212ae509139e5a5c1d55ac567761702f";
const ACCOUNT_FACTORY = "0xecf06AE3CbE6bfF2e64450C626ddbbfF03c409dA";

// VPaymaster ABI
const PAYMASTER_ABI = [
    // Trust management
    "function trustAccount(address account) external",
    "function untrustAccount(address account) external",
    "function trustFactory(address factory) external",
    "function untrustFactory(address factory) external",
    "function isAccountTrusted(address account) external view returns (bool)",
    "function isFactoryTrusted(address factory) external view returns (bool)",

    // Spending limits
    "function setSpendingLimit(address account, uint256 limit) external",
    "function setDefaultSpendingLimit(uint256 limit) external",
    "function getRemainingSpending(address account) external view returns (uint256)",

    // Stats and deposit
    "function getStats() external view returns (uint256 deposited, uint256 sponsored, uint256 contractBalance)",
    "function getEntryPointDepositInfo() external view returns (uint256 depositAmount, bool isStaked, uint256 stakeAmount, uint32 unstakeDelaySec)",

    // Factory check
    "function trustedFactories(address) external view returns (bool)"
];

async function main() {
    console.log('🔍 Checking VPaymaster Status...');
    console.log('='.repeat(60));

    // Setup provider and wallet
    const provider = new ethers.JsonRpcProvider(RPC_URL);

    if (!process.env.DEPLOYER_PRIVATE_KEY) {
        console.error('❌ DEPLOYER_PRIVATE_KEY not set in .env file');
        console.error('   Add: DEPLOYER_PRIVATE_KEY=your_private_key_here');
        process.exit(1);
    }

    const wallet = new ethers.Wallet(process.env.DEPLOYER_PRIVATE_KEY, provider);
    const paymaster = new ethers.Contract(PAYMASTER_ADDRESS, PAYMASTER_ABI, wallet);

    console.log(`💰 Wallet: ${wallet.address}`);
    console.log(`🎯 Account to check: ${ACCOUNT_TO_CHECK}`);
    console.log(`🏭 Factory: ${ACCOUNT_FACTORY}`);
    console.log('');

    try {
        // 1. Check paymaster stats
        console.log('📊 1. Paymaster Stats:');
        try {
            const [deposited, sponsored, balance] = await paymaster.getStats();
            console.log(`   • Total deposited: ${ethers.formatEther(deposited)} ETH`);
            console.log(`   • Total sponsored: ${ethers.formatEther(sponsored)} ETH`);
            console.log(`   • Contract balance: ${ethers.formatEther(balance)} ETH`);
        } catch (error) {
            console.log('   • Could not get stats:', error.message);
        }

        // 2. Check EntryPoint deposit
        console.log('\n🏦 2. EntryPoint Deposit Info:');
        try {
            const [depositAmount, isStaked, stakeAmount, unstakeDelaySec] = await paymaster.getEntryPointDepositInfo();
            console.log(`   • Deposit amount: ${ethers.formatEther(depositAmount)} ETH`);
            console.log(`   • Is staked: ${isStaked ? '✅ YES' : '❌ NO'}`);
            console.log(`   • Stake amount: ${ethers.formatEther(stakeAmount)} ETH`);
            console.log(`   • Unstake delay: ${unstakeDelaySec} seconds`);

            if (depositAmount < ethers.parseEther('0.5')) {
                console.warn('   ⚠️  Deposit low! Recommended: 1 ETH minimum');
            }
        } catch (error) {
            console.log('   • Could not get deposit info:', error.message);
        }

        // 3. Check if account is trusted
        console.log('\n🔐 3. Account Trust Status:');
        try {
            const isAccountTrusted = await paymaster.isAccountTrusted(ACCOUNT_TO_CHECK);
            console.log(`   • ${ACCOUNT_TO_CHECK}: ${isAccountTrusted ? '✅ TRUSTED' : '❌ NOT TRUSTED'}`);

            if (!isAccountTrusted) {
                console.log('   ⚠️  Account needs to be trusted');

                // Ask to trust account
                const readline = require('readline').createInterface({
                    input: process.stdin,
                    output: process.stdout
                });

                await new Promise((resolve) => {
                    readline.question('\n   Trust this account? (yes/no): ', async (answer) => {
                        if (answer.toLowerCase() === 'yes' || answer.toLowerCase() === 'y') {
                            console.log('   🤝 Trusting account...');
                            try {
                                const tx = await paymaster.trustAccount(ACCOUNT_TO_CHECK);
                                console.log(`   📝 Transaction sent: ${tx.hash}`);
                                await tx.wait();
                                console.log('   ✅ Account trusted successfully!');
                            } catch (error) {
                                console.error('   ❌ Failed to trust account:', error.message);
                            }
                        } else {
                            console.log('   ⏭️  Skipping account trust');
                        }
                        readline.close();
                        resolve();
                    });
                });
            }
        } catch (error) {
            console.log('   • Could not check account trust:', error.message);
        }

        // 4. Check if factory is trusted
        console.log('\n🏭 4. Factory Trust Status:');
        try {
            const isFactoryTrusted = await paymaster.isFactoryTrusted(ACCOUNT_FACTORY);
            console.log(`   • ${ACCOUNT_FACTORY}: ${isFactoryTrusted ? '✅ TRUSTED' : '❌ NOT TRUSTED'}`);

            if (!isFactoryTrusted) {
                console.log('   ⚠️  Factory needs to be trusted for new accounts');

                const readline = require('readline').createInterface({
                    input: process.stdin,
                    output: process.stdout
                });

                await new Promise((resolve) => {
                    readline.question('\n   Trust this factory? (yes/no): ', async (answer) => {
                        if (answer.toLowerCase() === 'yes' || answer.toLowerCase() === 'y') {
                            console.log('   🤝 Trusting factory...');
                            try {
                                const tx = await paymaster.trustFactory(ACCOUNT_FACTORY);
                                console.log(`   📝 Transaction sent: ${tx.hash}`);
                                await tx.wait();
                                console.log('   ✅ Factory trusted successfully!');
                            } catch (error) {
                                console.error('   ❌ Failed to trust factory:', error.message);
                            }
                        } else {
                            console.log('   ⏭️  Skipping factory trust');
                        }
                        readline.close();
                        resolve();
                    });
                });
            }
        } catch (error) {
            console.log('   • Could not check factory trust:', error.message);
        }

        // 5. Check spending limit
        console.log('\n💳 5. Spending Limits:');
        try {
            const remainingSpending = await paymaster.getRemainingSpending(ACCOUNT_TO_CHECK);
            console.log(`   • Remaining for ${ACCOUNT_TO_CHECK.slice(0, 10)}...: ${ethers.formatEther(remainingSpending)} ETH`);

            if (remainingSpending < ethers.parseEther('0.5')) {
                console.warn('   ⚠️  Spending limit low! Consider increasing');
            }
        } catch (error) {
            console.log('   • Could not get spending limit:', error.message);
        }

        // 6. Check account code (if deployed)
        console.log('\n🔄 6. Account Status:');
        try {
            const code = await provider.getCode(ACCOUNT_TO_CHECK);
            console.log(`   • Account deployed: ${code !== '0x' ? '✅ YES' : '❌ NO'}`);
            if (code !== '0x') {
                console.log(`   • Code size: ${(code.length - 2) / 2} bytes`);
            }
        } catch (error) {
            console.log('   • Could not check account code:', error.message);
        }

        console.log('\n' + '='.repeat(60));
        console.log('✅ Check complete!');

        // Summary
        console.log('\n📋 SUMMARY:');
        console.log('   If account is NOT trusted, UserOperations will fail.');
        console.log('   If factory is NOT trusted, new accounts will fail.');
        console.log('   Make sure both are trusted for full functionality.');

    } catch (error) {
        console.error('❌ Error:', error.message);
        console.error(error);
    }
}

main().catch(console.error);