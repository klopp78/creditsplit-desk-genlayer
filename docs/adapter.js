import { createClient, abi } from 'https://esm.sh/genlayer-js@2.0.0?bundle';
import { studionet } from 'https://esm.sh/genlayer-js@2.0.0/chains?bundle';
import { TransactionHashVariant } from 'https://esm.sh/genlayer-js@2.0.0/types?bundle';
import { CreditAdapter } from './core.js';
export function makeAdapter(contract, provider) {
  return new CreditAdapter(contract, provider, { createClient, chain: studionet, finalVariant: TransactionHashVariant.LATEST_FINAL, decode: bytes => abi.calldata.decode(bytes) });
}
