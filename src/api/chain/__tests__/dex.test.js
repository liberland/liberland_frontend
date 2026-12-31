/*
 * Tests of the exchange: pools, reserves and the limits that protect a trade.
 * Run: yarn jest src/api/chain
 *
 * The chain is replaced by fakeChain.js and the wallet by one that signs everything.
 * The list of assets is prepared in the test.
 */
import { getAdditionalAssets } from '../assets';
import { getApi } from '../connection';
import {
  addLiquidity, getDexPools, getDexReserves, getSwapPriceExactTokensForTokens, swapExactTokensForTokens,
  swapTokensForExactTokens,
} from '../dex';
import {
  createFakeChain, key, none, sentCall, some,
} from './fakeChain';

jest.mock('../connection', () => ({ getApi: jest.fn() }));
jest.mock('@polkadot/extension-dapp', () => ({ web3FromAddress: async () => ({ signer: 'wallet' }) }));
jest.mock('../assets', () => ({ getAdditionalAssets: jest.fn() }));
// The real file loads the whole chain layer again and only formats prices.
jest.mock('../../../utils/dexFormatter', () => ({
  convertAssetData: (assets, first, second) => ({ assetData1: assets[first], assetData2: assets[second] }),
}));

beforeEach(() => {
  // Results and errors are also written to the console; here they would only hide the outcome.
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const connectTo = (...args) => {
  const chain = createFakeChain(...args);
  getApi.mockResolvedValue(chain.api);
  return chain;
};

describe('getDexPools', () => {
  const NATIVE = { value: '', toString: () => 'Native' };
  const SHARE = { value: '7', toString: () => '{"asset":7}' };
  const CHAIN = {
    'assetConversion.pools.entries': [[key([NATIVE, SHARE]), some({ lpToken: 4 })]],
    'poolAssets.asset.entries': [[key(4), some({ supply: 1000 })]],
    'poolAssets.account': some({ balance: 6 }),
    'call.assetConversionApi.getReserves': some([10, 20]),
  };
  beforeEach(() => getAdditionalAssets.mockResolvedValue({ 7: { symbol: 'SHARE', isStock: true } }));

  test("describes the pool with the person's share in it", async () => {
    connectTo(CHAIN);

    const { poolsData, assetsPoolData } = await getDexPools('5Me');

    expect(poolsData).toEqual([{
      asset1: 'Native',
      asset2: '7',
      assetData1: undefined,
      assetData2: { symbol: 'SHARE', isStock: true },
      lpToken: '4',
      lpTokensBalance: 6,
      reserved: { asset1: 10, asset2: 20 },
      isStock: true,
    }]);
    expect(assetsPoolData).toEqual({ 4: { supply: 1000 } });
  });

  test('shows zero to someone who has no share', async () => {
    connectTo({ ...CHAIN, 'poolAssets.account': none });

    const { poolsData } = await getDexPools('5Me');

    expect(poolsData[0].lpTokensBalance.toString()).toBe('0');
  });
});

describe('without a pool', () => {
  test('there are no reserves and no price', async () => {
    connectTo({
      'call.assetConversionApi.getReserves': none,
      'call.assetConversionApi.quotePriceExactTokensForTokens': none,
    });

    expect(await getDexReserves('Native', { Asset: 7 })).toBeNull();
    expect(await getSwapPriceExactTokensForTokens('Native', { Asset: 7 }, '1')).toBeNull();
  });
});

describe('a trade', () => {
  // The limits are what protects a person when the price moves before the trade gets into a block.
  // Swapped numbers would switch that protection off.
  test.each([
    ['paying an exact amount', swapExactTokensForTokens, 'assetConversion.swapExactTokensForTokens'],
    ['buying an exact amount', swapTokensForExactTokens, 'assetConversion.swapTokensForExactTokens'],
  ])('%s sends the exact amount first and the limit second', async (_, swap, callName) => {
    const chain = connectTo();

    await swap(['Native', { Asset: 7 }], 'exact', 'limit', '5Me', '5Me');

    expect(sentCall(chain)).toEqual([callName, ['Native', { Asset: 7 }], 'exact', 'limit', '5Me', true]);
  });

  test('adding money to a pool keeps the wanted amounts apart from the limits', async () => {
    const chain = connectTo();

    await addLiquidity('Native', { Asset: 7 }, 'want1', 'want2', 'min1', 'min2', '5Me', '5Me');

    expect(sentCall(chain)).toEqual([
      'assetConversion.addLiquidity', 'Native', { Asset: 7 }, 'want1', 'want2', 'min1', 'min2', '5Me',
    ]);
  });
});
