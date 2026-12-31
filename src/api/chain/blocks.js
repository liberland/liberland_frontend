/**
 * General facts about the chain: blocks, their events and the parts (pallets) it is made of.
 */
import { getApi } from './connection';

/**
 * Calls back with the number of the newest block, now and on every new block.
 *
 * @returns a function that ends the subscription, or null if it could not start
 */
export const subscribeBestBlockNumber = async (onNewBlockNumber) => {
  try {
    const api = await getApi();
    const unsub = await api.derive.chain.bestNumber((bestNumber) => onNewBlockNumber(bestNumber.toNumber()));
    return unsub;
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('error', e);
  }
  return null;
};

/** Everything that happened in one block. */
export const getBlockEvents = async (blockHash) => {
  try {
    const api = await getApi();
    const apiAt = await api.at(blockHash);
    return await apiAt.query.system.events();
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(e);
    throw e;
  }
};

/** Pallets that hold money of their own, as `[{ palletName, palletId }]`. The id gives their address. */
export const getPalletIds = async () => {
  const api = await getApi();
  return Object.entries(api.consts)
    .map(([palletName, { palletId }]) => ({ palletName, palletId }))
    .filter(({ palletId }) => palletId);
};
