/**
 * The one place where a change to the chain is signed and sent.
 *
 * The app never sees a private key. The person confirms every transaction in their own wallet
 * extension, and only the extension signs it.
 */
import { web3FromAddress } from '@polkadot/extension-dapp';
import { handleMyDispatchErrors } from '../../utils/therapist';

/**
 * Asks the wallet to sign a transaction, sends it and waits until it is in a block.
 *
 * @param extrinsic the transaction, built with `api.tx`
 * @param walletAddress who signs and pays
 * @param api the connection, needed to translate error codes
 * @returns {Promise<{blockHash, status, events}>} once the transaction is in a block
 * @throws the wallet's error if the person refuses; `{ blockHash, status, events, errorData }` if the
 *   chain accepted the transaction but the call itself failed. A transaction that never reaches a
 *   block (dropped or invalid) neither resolves nor rejects.
 */
export const submitExtrinsic = async (extrinsic, walletAddress, api) => {
  const { signer } = await web3FromAddress(walletAddress);
  return new Promise((resolve, reject) => {
    extrinsic.signAndSend(
      walletAddress,
      { signer, withSignedTransaction: true },
      // Called for every change of status: sent, in a block, final.
      ({ status, events, dispatchError }) => {
        const errorData = handleMyDispatchErrors(dispatchError, api);
        if (status.isInBlock) {
          const blockHash = status.asInBlock.toString();
          // eslint-disable-next-line no-console
          console.log(errorData, events);
          if (errorData.isError) {
            // eslint-disable-next-line prefer-promise-reject-errors
            reject({
              blockHash, status, events, errorData,
            });
          } else resolve({ blockHash, status, events });
        }
      },
    ).catch((err) => {
      // eslint-disable-next-line no-console
      console.log(err);
      reject(err);
    });
  });
};
