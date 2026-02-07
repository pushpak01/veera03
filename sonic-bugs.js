node -e "
const { ethers } = require('ethers');
const provider = new ethers.JsonRpcProvider('https://rpc.testnet.soniclabs.com');

const paymaster = new ethers.Contract(
  '0x7D9520Ddeea4c0ebB08E5DDe5A8aB89C81816e81',
  [
    'function validatePaymasterUserOp((address,uint256,bytes,bytes,bytes32,uint256,bytes32,bytes,bytes), bytes32, uint256) view returns (bytes, uint256)'
  ],
  provider
);
const testUserOp = {
  sender: '0x964835E9492270c200Baf57A1Fa1090e58D428E5',
  nonce: '0x0',
  initCode: '0x',
  callData: '0x',
  accountGasLimits: '0x00000000000000010000000000000001',
  preVerificationGas: '0x186a0',
  gasFees: '0x0000000000bebc2000000000012a05f200',
  paymasterAndData: '0x',
  signature: '0x'
};

async function test() {
  console.log('Testing paymaster validation directly...');
  try {
    const result = await paymaster.validatePaymasterUserOp.staticCall(
      testUserOp,
      '0x0000000000000000000000000000000000000000000000000000000000000000',
      ethers.parseEther('0.01')
    );
    console.log('✅ Paymaster accepted:', result);
  } catch (e) {
    console.log('❌ Paymaster rejected:', e.message);
    console.log('Full error:', e);
  }
}

test();
"