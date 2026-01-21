const ethers = require('ethers');

// Your parameters from logs
const factoryAddress = '0xecf06ae3cbe6bff2e64450c626ddbbff03c409da';
const ownerAddress = '0xcbf72286724d064f7885e1b65f3c08e421d0787a';
const nickname = 'ewrvscsc';

// Encode the factory call
const factoryInterface = new ethers.Interface([
    'function createAccount(address owner, string memory nickname) returns (address)'
]);

const factoryCallData = factoryInterface.encodeFunctionData(
    'createAccount',
    [ownerAddress, nickname]
);

console.log('Factory call data:', factoryCallData);
// Should start with 0x6e415a7e

// Test the factory call directly
const provider = new ethers.JsonRpcProvider('https://rpc.testnet.soniclabs.com');
const factory = new ethers.Contract(factoryAddress, factoryInterface, provider);

try {
    const predictedAddress = await factory.createAccount.staticCall(
        ownerAddress,
        nickname,
        { gasLimit: 5000000 }
    );
    console.log('Predicted address:', predictedAddress);
} catch (error) {
    console.error('Factory call failed:', error);
}