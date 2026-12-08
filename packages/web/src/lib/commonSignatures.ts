// Signatures of common state-changing functions, decoded locally without
// any network request. Selectors were generated from the signatures with
// viem's toFunctionSelector; keep them in sync if you edit this list.
export const COMMON_SIGNATURES: Record<string, string> = {
  // ERC-20
  '0xa9059cbb': 'transfer(address,uint256)',
  '0x095ea7b3': 'approve(address,uint256)',
  '0x23b872dd': 'transferFrom(address,address,uint256)',
  '0x39509351': 'increaseAllowance(address,uint256)',
  '0xa457c2d7': 'decreaseAllowance(address,uint256)',
  '0xd505accf': 'permit(address,address,uint256,uint256,uint8,bytes32,bytes32)',
  '0x5c19a95c': 'delegate(address)',
  // ERC-721
  '0x42842e0e': 'safeTransferFrom(address,address,uint256)',
  '0xb88d4fde': 'safeTransferFrom(address,address,uint256,bytes)',
  '0xa22cb465': 'setApprovalForAll(address,bool)',
  '0x40d097c3': 'safeMint(address)',
  '0xa1448194': 'safeMint(address,uint256)',
  '0x55f804b3': 'setBaseURI(string)',
  // ERC-1155
  '0xf242432a': 'safeTransferFrom(address,address,uint256,uint256,bytes)',
  '0x2eb2c2d6':
    'safeBatchTransferFrom(address,address,uint256[],uint256[],bytes)',
  '0x731133e9': 'mint(address,uint256,uint256,bytes)',
  // Mint / burn
  '0x40c10f19': 'mint(address,uint256)',
  '0x42966c68': 'burn(uint256)',
  '0x9dc29fac': 'burn(address,uint256)',
  // WETH
  '0xd0e30db0': 'deposit()',
  '0x2e1a7d4d': 'withdraw(uint256)',
  // ERC-4626 vaults
  '0x6e553f65': 'deposit(uint256,address)',
  '0x94bf804d': 'mint(uint256,address)',
  '0xb460af94': 'withdraw(uint256,address,address)',
  '0xba087652': 'redeem(uint256,address,address)',
  // Multicall
  '0xac9650d8': 'multicall(bytes[])',
  '0x5ae401dc': 'multicall(uint256,bytes[])',
  '0x252dba42': 'aggregate((address,bytes)[])',
  '0xbce38bd7': 'tryAggregate(bool,(address,bytes)[])',
  '0x82ad56cb': 'aggregate3((address,bool,bytes)[])',
  '0x174dea71': 'aggregate3Value((address,bool,uint256,bytes)[])',
  // Ownable
  '0xf2fde38b': 'transferOwnership(address)',
  '0x715018a6': 'renounceOwnership()',
  '0x79ba5097': 'acceptOwnership()',
  // AccessControl
  '0x2f2ff15d': 'grantRole(bytes32,address)',
  '0xd547741f': 'revokeRole(bytes32,address)',
  '0x36568abe': 'renounceRole(bytes32,address)',
  // Pausable / initializable
  '0x8456cb59': 'pause()',
  '0x3f4ba83a': 'unpause()',
  '0x8129fc1c': 'initialize()',
  // Proxies
  '0x3659cfe6': 'upgradeTo(address)',
  '0x4f1ef286': 'upgradeToAndCall(address,bytes)',
  '0x8f283970': 'changeAdmin(address)',
  '0x9623609d': 'upgradeAndCall(address,address,bytes)',
  // Smart accounts / routers
  '0xb61d27f6': 'execute(address,uint256,bytes)',
  '0x6a761202':
    'execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)',
  '0x3593564c': 'execute(bytes,bytes[],uint256)',
  '0x24856bc3': 'execute(bytes,bytes[])',
  // Permit2
  '0x87517c45': 'approve(address,address,uint160,uint48)',
}
