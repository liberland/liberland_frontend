/**
 * The exchange: pools of two currencies, swaps between them and the shares (LP tokens) of those who
 * lend their money to a pool.
 */
import { BN_ZERO } from '@polkadot/util';
// dexFormatter asks this layer for prices and this file asks it to format assets. Neither uses the
// other while loading, so the circle is harmless.
// eslint-disable-next-line import/no-cycle
import { convertAssetData } from '../../utils/dexFormatter';
import { getAdditionalAssets } from './assets';
import { getApi } from './connection';
import { submitExtrinsic } from './transactions';

// ---- Prices ----

/** How much of `asset2` one gets for exactly `amount` of `asset1`, or null if there is no pool. */
export const getSwapPriceExactTokensForTokens = async (asset1, asset2, amount, includeTax = true) => {
  const api = await getApi();

  const maybeRate = await api.call.assetConversionApi.quotePriceExactTokensForTokens(
    asset1,
    asset2,
    amount,
    includeTax,
  );
  return maybeRate.unwrapOr(null);
};

/** How much of `asset1` one has to pay for exactly `amount` of `asset2`, or null if there is no pool. */
export const getSwapPriceTokensForExactTokens = async (asset1, asset2, amount, includeTax = true) => {
  const api = await getApi();

  const maybeRate = await api.call.assetConversionApi.quotePriceTokensForExactTokens(
    asset1,
    asset2,
    amount,
    includeTax,
  );
  return maybeRate.unwrapOr(null);
};

/** How much of each currency a pool holds, or null if there is no such pool. */
export const getDexReserves = async (asset1, asset2) => {
  const api = await getApi();
  const maybeReserves = await api.call.assetConversionApi.getReserves(asset1, asset2);
  if (maybeReserves.isNone) {
    return null;
  }
  const [reservesOfAsset1, reservesOfAsset2] = maybeReserves.unwrap();
  return {
    asset1: reservesOfAsset1,
    asset2: reservesOfAsset2,
  };
};

/** Fee for taking money out of a pool, as the chain states it. */
export const getLiquidityWithdrawalFee = async () => {
  const api = await getApi();
  const maybeLiquidityWithdrawalFee = await api.consts.assetConversion.liquidityWithdrawalFee;
  return Number(maybeLiquidityWithdrawalFee);
};

// ---- Pools ----

/** Total supply of each LP token, as `{ lpTokenId: { supply } }`. */
const getAssetsDataFromPool = async () => {
  const api = await getApi();
  const lpTokens = await api.query.poolAssets.asset.entries();
  return Object.fromEntries(lpTokens.map(([key, maybeAsset]) => {
    const { supply } = maybeAsset.unwrapOr(null);
    return [key.toHuman()[0], { supply }];
  }));
};

/** How much of an LP token the address holds, as `{ balance }`, or null if none. */
export const getLpTokensOwnedByAddress = async (lpTokenId, address) => {
  const api = await getApi();
  const maybeTokens = await api.query.poolAssets.account(lpTokenId, address);

  if (maybeTokens.isNone) {
    return null;
  }
  const tokens = maybeTokens.unwrapOrDefault();
  const { balance } = tokens;
  return { balance };
};

/** One pool with its currencies, reserves and the person's share. */
const describePool = async ([poolKey, maybePool], walletAddress) => {
  const [asset1, asset2] = poolKey.args[0];
  // LLD is the text 'Native'; every other currency is its asset number.
  const asset1Id = asset1.value.toString() || asset1.toString();
  const asset2Id = asset2.value.toString() || asset2.toString();
  const lpToken = maybePool.unwrapOrDefault().lpToken.toString();

  const [lpTokensValue, reserved, assetsData] = await Promise.all([
    getLpTokensOwnedByAddress(lpToken, walletAddress),
    getDexReserves(asset1, asset2),
    getAdditionalAssets(walletAddress, true, true),
  ]);
  const { assetData1, assetData2 } = convertAssetData(assetsData, asset1Id, asset2Id);
  return {
    asset1: asset1Id,
    asset2: asset2Id,
    assetData1,
    assetData2,
    lpToken,
    lpTokensBalance: lpTokensValue?.balance || BN_ZERO,
    reserved,
    isStock: assetData1?.isStock || assetData2?.isStock || false,
  };
};

/**
 * All pools with the person's share in each.
 *
 * @returns `{ poolsData, assetsPoolData }`, or an empty list if the chain could not be read
 */
export const getDexPools = async (walletAddress) => {
  try {
    const api = await getApi();
    const pools = await api.query.assetConversion.pools.entries();
    const assetsPoolData = await getAssetsDataFromPool();
    const poolsData = await Promise.all(pools.map((pool) => describePool(pool, walletAddress)));
    return { poolsData, assetsPoolData };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('Error fetching DEX pools:', err);
    return [];
  }
};

/** Another name for `getDexPools`, used by the sagas. */
export const getDexPoolsExtendData = async (walletAddress) => getDexPools(walletAddress);

// ---- Trade ----
//
// `path` lists the currencies to go through, from the one paid to the one received. The final `true`
// keeps the account open if the swap would spend its last LLD.

/** Pays exactly `amountIn`. Fails if less than `amountOutMin` would come out. */
export const swapExactTokensForTokens = async (path, amountIn, amountOutMin, sendTo, walletAddress) => {
  const api = await getApi();
  const extrinsic = api.tx.assetConversion.swapExactTokensForTokens(
    path,
    amountIn,
    amountOutMin,
    sendTo,
    true,
  );
  return submitExtrinsic(extrinsic, walletAddress, api);
};

/** Buys exactly `amountOut`. Fails if it would cost more than `amountInMax`. */
export const swapTokensForExactTokens = async (path, amountOut, amountInMax, sendTo, walletAddress) => {
  const api = await getApi();
  const extrinsic = api.tx.assetConversion.swapTokensForExactTokens(path, amountOut, amountInMax, sendTo, true);
  return submitExtrinsic(extrinsic, walletAddress, api);
};

// ---- Provide money to a pool ----

export const createNewPool = async (aAsset, bAsset, walletAddress) => {
  const api = await getApi();
  const extrinsic = api.tx.assetConversion.createPool(aAsset, bAsset);
  return submitExtrinsic(extrinsic, walletAddress, api);
};

/**
 * Adds money to a pool in return for LP tokens. The minimums protect against the price moving
 * before the transaction gets into a block.
 */
export const addLiquidity = async (
  asset1,
  asset2,
  amount1Desired,
  amount2Desired,
  amount1Min,
  amount2Min,
  mintTo,
  walletAddress,
) => {
  const api = await getApi();
  const extrinsic = api.tx.assetConversion.addLiquidity(
    asset1,
    asset2,
    amount1Desired,
    amount2Desired,
    amount1Min,
    amount2Min,
    mintTo,
  );
  return submitExtrinsic(extrinsic, walletAddress, api);
};

/** Returns LP tokens and takes the money out. The minimums work as in `addLiquidity`. */
export const removeLiquidity = async (
  asset1,
  asset2,
  lpTokenBurn,
  amount1MinReceive,
  amount2MinReceive,
  withdrawTo,
  walletAddress,
) => {
  const api = await getApi();
  const extrinsic = api.tx.assetConversion.removeLiquidity(
    asset1,
    asset2,
    lpTokenBurn,
    amount1MinReceive,
    amount2MinReceive,
    withdrawTo,
  );
  return submitExtrinsic(extrinsic, walletAddress, api);
};
