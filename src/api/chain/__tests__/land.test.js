/*
 * Tests of the land registry: coordinates survive the way to the chain and back.
 * Run: yarn jest src/api/chain
 *
 * The chain is replaced by fakeChain.js and the wallet by one that signs everything.
 * Encoding is real.
 */
import { getApi } from '../connection';
import { getLandNFTMetadataJson, setLandNFTMetadata } from '../land';
import { createFakeChain, sentCall, some } from './fakeChain';

jest.mock('../connection', () => ({ getApi: jest.fn() }));
jest.mock('@polkadot/extension-dapp', () => ({ web3FromAddress: async () => ({ signer: 'wallet' }) }));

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

describe('the borders of a plot', () => {
  test('read back the way they were written', async () => {
    // The chain has no decimal numbers. A wrong scale would move the plot to another country.
    const plot = { type: 'farm', status: 'free', demarcation: [{ lat: 45.7723532, long: 18.8870918 }] };
    const writing = connectTo();
    await setLandNFTMetadata(0, 1, plot, '5Clerk');
    const [office, [, collection, item, stored]] = sentCall(writing);

    connectTo({ 'nfts.itemMetadataOf': some({ data: stored }) });
    const read = await getLandNFTMetadataJson(0, 1);

    expect([office, collection, item]).toEqual(['metaverseLandRegistryOffice.execute', 0, 1]);
    expect(read).toEqual(plot);
  });
});
