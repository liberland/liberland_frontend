/**
 * The connection to the chain. Every module in this folder starts by asking for it here.
 */
import { ApiPromise, WsProvider } from '@polkadot/api';
import { getNetworkRpc } from '../../utils/networkHelpers';
import { getMetadataCache, setMetadataCache } from '../../utils/nodeRpcCall';
import { CHAIN_TYPES, RUNTIME_CALLS } from './chainTypes';

// Starts connecting as soon as this file is loaded.
const provider = new WsProvider(getNetworkRpc());

let __apiCache = null;

/**
 * Returns the connected Polkadot.js API, always the same one.
 *
 * The description of the chain (metadata) is large, so it is kept in localStorage and reused until
 * the chain is upgraded.
 *
 * @returns {Promise<ApiPromise>}
 */
export const getApi = async () => {
  if (__apiCache === null) {
    __apiCache = await ApiPromise.create({
      provider,
      metadata: getMetadataCache(),
      types: CHAIN_TYPES,
      runtime: RUNTIME_CALLS,
    });
    setMetadataCache(
      __apiCache.genesisHash,
      __apiCache.runtimeVersion.specVersion.toNumber(),
      __apiCache.runtimeMetadata.toHex(),
    );
  }
  return __apiCache;
};
