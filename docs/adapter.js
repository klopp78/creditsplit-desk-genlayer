import { createClient, abi } from 'https://esm.sh/genlayer-js@2.0.0?bundle';
import { studionet } from 'https://esm.sh/genlayer-js@2.0.0/chains?bundle';
import { TransactionHashVariant } from 'https://esm.sh/genlayer-js@2.0.0/types?bundle';
import { getAddress } from 'https://esm.sh/viem@2.58.8?bundle';
import { CreditAdapter } from './core.js';
export function makeAdapter(contract, provider) {
  return new CreditAdapter(contract, provider, { createClient, chain: studionet, toChecksumAddress: getAddress, finalVariant: TransactionHashVariant.LATEST_FINAL, decode: bytes => abi.calldata.decode(bytes) });
}
