// increase-spending-limit.js
const { ethers } = require('ethers');
require('dotenv').config();

async function main() {
    const provider = new ethers.JsonRpcProvider(process.env.SONIC_RPC_URL);
    const wallet = new ethers.Wallet(process.env.DEPLOYER_PRIVATE_KEY, provider);

    const PAYMASTER_ADDRESS = "0xF3f5e8c291f6bA20301913468ab38f61F619aa7E";
    const ACCOUNT = "0xe677b342212ae509139e5a5c1d55ac567761702f";

    const paymaster = new ethers.Contract(
        PAYMASTER_ADDRESS,
        [
            "function setSpendingLimit(address account, uint256 limit) external",
            "function getRemainingSpending(address account) external view returns (uint256)"
        ],
        wallet
    );

    console.log('💰 Current spending limit:');
    const current = await paymaster.getRemainingSpending(ACCOUNT);
    console.log(`   ${ethers.formatEther(current)} ETH`);

    // Set new limit (10 ETH)
    const newLimit = ethers.parseEther('10');
    console.log(`\n🚀 Setting new spending limit to ${ethers.formatEther(newLimit)} ETH...`);

    const tx = await paymaster.setSpendingLimit(ACCOUNT, newLimit);
    console.log(`📝 Transaction: ${tx.hash}`);
    await tx.wait();

    console.log('✅ Spending limit increased!');

    // Verify
    const updated = await paymaster.getRemainingSpending(ACCOUNT);
    console.log(`\n✅ New limit: ${ethers.formatEther(updated)} ETH`);
}

main().catch(console.error);