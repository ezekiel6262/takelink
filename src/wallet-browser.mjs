import { VersionedTransaction } from '@solana/web3.js';

export async function submitPreparedOrder(wallet, prepared, owner, now = Date.now()) {
  if (!wallet?.isPhantom || !wallet.isConnected || wallet.publicKey?.toBase58() !== owner) {
    throw new Error('Connect the same Phantom account used to prepare this order.');
  }
  if (prepared.state !== 'unsigned' || !Number.isFinite(prepared.reviewExpiresAt)
      || now >= prepared.reviewExpiresAt) throw new Error('Order review expired. Prepare a fresh order.');
  const transaction = VersionedTransaction.deserialize(Uint8Array.from(atob(prepared.transaction), (char) => char.charCodeAt(0)));
  const signers = transaction.message.staticAccountKeys.slice(0, transaction.message.header.numRequiredSignatures);
  if (!signers.some((key) => key.toBase58() === owner)) throw new Error('The prepared transaction does not include your wallet as a signer.');
  const response = await wallet.signAndSendTransaction(transaction);
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(response?.signature ?? '')) {
    throw new Error('Phantom returned no valid signature. Check wallet activity before retrying.');
  }
  return response.signature;
}
