/*
 * Tests of NFTs: descriptions and pictures from IPFS, prices and ownership.
 * Run: yarn jest src/api/chain
 *
 * The chain is replaced by fakeChain.js and the wallet by one that signs everything.
 * IPFS answers from the table FILES.
 */
import { getApi } from '../connection';
import { getAllNfts, getUserNfts } from '../nfts';
import {
  createFakeChain, key, none, some,
} from './fakeChain';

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

const bytes = (value) => some({ data: new TextEncoder().encode(value) });
const FILES = {
  boat: { name: 'Boat', image: 'ipfs://picture' },
  picture: {},
};
const chainWith = (metadata, price = none) => ({
  'nfts.item.entries': [[key(1, 5), 'item']],
  'nfts.account.entries': [[key('5Me', 1, 5), 'owned']],
  'nfts.collectionMetadataOf': bytes('Boats of the Danube'),
  'nfts.itemMetadataOf': metadata,
  'nfts.itemPriceOf': price,
});

beforeEach(() => {
  global.fetch = jest.fn(async (url) => {
    const file = FILES[url.split('/').pop()];
    return {
      ok: Boolean(file), status: file ? 200 : 404, url, json: async () => file,
    };
  });
});

describe('an NFT', () => {
  test('gets its description and the address of its picture from IPFS', async () => {
    connectTo(chainWith(bytes('ipfs://boat'), some([500, none])));

    const [nft] = await getUserNfts('5Me');

    expect(nft).toMatchObject({ collectionId: '1', nftId: '5', collectionMetadata: { name: 'Boats of the Danube' } });
    expect(nft.itemMetadata.name).toBe('Boat');
    expect(nft.itemMetadata.image).toMatch(/^https:.*\/ipfs\/picture$/);
    expect(nft.itemMetadata.itemPrice).toBe('500');
  });

  test.each([
    ['its description is missing on IPFS', bytes('ipfs://lost')],
    ['its metadata is not a link nor JSON', bytes('just some words')],
    ['it has no metadata', none],
  ])('is still listed when %s', async (_, metadata) => {
    // One lost file must not hide the whole collection.
    connectTo(chainWith(metadata));

    const [nft] = await getUserNfts('5Me');

    expect(nft.nftId).toBe('5');
    expect(nft.itemMetadata.itemPrice).toBeNull();
  });
});

describe('getAllNfts', () => {
  test('for sale leaves out those without a price', async () => {
    connectTo(chainWith(bytes('ipfs://boat')));

    expect(await getAllNfts('5Me', true)).toEqual([]);
    expect(await getAllNfts('5Me', false)).toHaveLength(1);
  });

  test('for sale keeps those with a price', async () => {
    connectTo(chainWith(bytes('ipfs://boat'), some([500, none])));

    expect(await getAllNfts('5Me', true)).toHaveLength(1);
  });

  test.each([
    ['their own item', [[key('5Me', 1, 5), 'owned']], true],
    ['an item they do not own', [], false],
    ['another item of a collection they own a part of', [[key('5Me', 1, 6), 'owned']], false],
  ])('tells a person about %s', async (_, owned, expected) => {
    connectTo({ ...chainWith(bytes('ipfs://boat')), 'nfts.account.entries': owned });

    const [nft] = await getAllNfts('5Me', false);

    expect(nft.isUserNft).toBe(expected);
  });
});
