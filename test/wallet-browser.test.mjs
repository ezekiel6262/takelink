import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Keypair, TransactionMessage, VersionedTransaction } from '@solana/web3.js';
import { submitPreparedOrder } from '../src/wallet-browser.mjs';

test('only a fresh unsigned transaction for the connected account reaches Phantom', async () => {
  const publicKey = Keypair.generate().publicKey;
  const owner = publicKey.toBase58();
  const transaction = new VersionedTransaction(new TransactionMessage({
    payerKey: publicKey, recentBlockhash: Keypair.generate().publicKey.toBase58(), instructions: [],
  }).compileToV0Message());
  const prepared = {
    state: 'unsigned', reviewExpiresAt: 1000,
    transaction: Buffer.from(transaction.serialize()).toString('base64'),
  };
  let calls = 0;
  const signature = '1'.repeat(64);
  const wallet = {
    isPhantom: true, isConnected: true, publicKey,
    signAndSendTransaction: async () => { calls++; return { signature }; },
  };
  await assert.rejects(submitPreparedOrder(wallet, prepared, owner, 1000), /expired/);
  await assert.rejects(submitPreparedOrder(wallet, prepared, Keypair.generate().publicKey.toBase58(), 0), /same wallet account/);
  assert.equal(calls, 0);
  assert.equal(await submitPreparedOrder(wallet, prepared, owner, 0), signature);
  assert.equal(calls, 1);
  assert.equal(await submitPreparedOrder({ ...wallet, isPhantom: false, isSolflare: true, signAndSendTransaction: async () => signature }, prepared, owner, 0), signature);
});
