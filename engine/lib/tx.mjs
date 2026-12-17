/* Builds and signs the version 1 transactions that carry the records. The only file that needs @solana/kit.
   One signer (the uploader pays), one instruction (the carrier), up to 4,096 bytes.
   Version 1 trap: the compute limit and the loaded accounts size both default to zero and must be set,
   and the priority fee is a plain amount of lamports for the whole transaction. */
import fs from 'node:fs';
import { address, createTransactionMessage, setTransactionMessageFeePayer, setTransactionMessageLifetimeUsingBlockhash, appendTransactionMessageInstructions,
  setTransactionMessageConfig, compileTransaction, signTransaction, getBase64EncodedWireTransaction, getSignatureFromTransaction, createKeyPairFromBytes,
  getAddressFromPublicKey, AccountRole } from '@solana/kit';
import { encodeData, KIND } from './format.mjs';

export const BASE_FEE = 5000;          // lamports for the one signature, whatever the size
export const COMPUTE_LIMIT = 2000;     // the carrier does nothing; measured use is a handful of units
export const LOADED_LIMIT = 65536;     // bytes of accounts the transaction may load: the carrier and its data are well under this

export async function loadSigner(file) {
  const keyPair = await createKeyPairFromBytes(new Uint8Array(JSON.parse(fs.readFileSync(file, 'utf8'))));
  return { keyPair, address: await getAddressFromPublicKey(keyPair.publicKey) };
}

/** @returns {{wire: string, signature: string, bytes: number}} */
export async function buildRecord({ signer, program, model, shelf, kind, index, bytes, blockhash, lastValidBlockHeight, priorityFeeLamports = 0n }) {
  const accounts = [{ address: address(model), role: AccountRole.READONLY }];
  if (kind !== KIND.PIECE && shelf) accounts.push({ address: address(shelf), role: AccountRole.READONLY });
  let m = createTransactionMessage({ version: 1 });
  m = setTransactionMessageFeePayer(signer.address, m);
  m = setTransactionMessageLifetimeUsingBlockhash({ blockhash, lastValidBlockHeight: BigInt(lastValidBlockHeight) }, m);
  m = appendTransactionMessageInstructions([{ programAddress: address(program), accounts, data: encodeData(kind, index, bytes) }], m);
  m = setTransactionMessageConfig({ computeUnitLimit: COMPUTE_LIMIT, loadedAccountsDataSizeLimit: LOADED_LIMIT, priorityFeeLamports: BigInt(priorityFeeLamports) }, m);
  const signed = await signTransaction([signer.keyPair], compileTransaction(m));
  const wire = getBase64EncodedWireTransaction(signed);
  return { wire, signature: getSignatureFromTransaction(signed), bytes: Math.floor(wire.length * 3 / 4) - (wire.endsWith('==') ? 2 : wire.endsWith('=') ? 1 : 0) };
}
