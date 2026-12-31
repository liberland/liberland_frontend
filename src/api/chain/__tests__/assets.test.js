/*
 * Tests of assets: the list with balances and companies, and changing only what is different.
 * Run: yarn jest src/api/chain
 *
 * The chain is replaced by fakeChain.js and the wallet by one that signs everything.
 * The company registry is replaced by a list.
 */
import {
  createOrUpdateAsset, getAdditionalAssets, getAssetData, getAssetDetails,
} from '../assets';
import { getCompaniesByIds } from '../companies';
import { getApi } from '../connection';
import {
  createFakeChain, identity, key, none, plain, some,
} from './fakeChain';

jest.mock('../connection', () => ({ getApi: jest.fn() }));
jest.mock('@polkadot/extension-dapp', () => ({ web3FromAddress: async () => ({ signer: 'wallet' }) }));
jest.mock('../companies', () => ({ getCompaniesByIds: jest.fn() }));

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

describe('getAdditionalAssets', () => {
  const CHAIN = {
    'assets.metadata.entries': [
      [key('1'), plain({ symbol: 'LLM' })],
      [key('2'), plain({ symbol: 'BEER' })],
      [key('1,003'), plain({ symbol: 'SHARE' })],
    ],
    'assets.relatedCompany': (id) => plain(id === 1003 ? 11 : null),
    'assets.account': (id) => (id === 2 ? some(plain({ balance: 5 })) : none),
    'assets.parameters': (id) => ({ eresidencyRequired: id === 1003 }),
  };
  beforeEach(() => getCompaniesByIds.mockResolvedValue([{ id: 11, name: 'Vltava' }]));

  test('puts balance, company and kind to the right asset', async () => {
    connectTo(CHAIN);

    expect(await getAdditionalAssets('5Me')).toEqual([
      {
        index: 2, metadata: { symbol: 'BEER' }, balance: { balance: 5 }, isStock: false,
      },
      {
        // The chain prints the number as "1,003".
        index: 1003, metadata: { symbol: 'SHARE' }, balance: '0', isStock: true, company: { id: 11, name: 'Vltava' },
      },
    ]);
  });

  test('includes LLM only when asked', async () => {
    connectTo(CHAIN);

    const withLlm = await getAdditionalAssets('5Me', true, true);

    expect(Object.keys(withLlm)).toEqual(['1', '2', '1003']);
  });

  test('is empty when there is no other asset than LLM', async () => {
    // The chain never answers an empty question, so nothing more may be asked here.
    const chain = connectTo({ 'assets.metadata.entries': [CHAIN['assets.metadata.entries'][0]] });

    expect(await getAdditionalAssets('5Me')).toEqual([]);
    expect(chain.asked).toEqual(['assets.metadata.entries']);
  });
});

describe('getAssetData', () => {
  test('is null for someone who does not hold the asset', async () => {
    connectTo({ 'assets.account': none });

    expect(await getAssetData(2, '5Me')).toBeNull();
  });
});

describe('getAssetDetails', () => {
  test('names each member of the team, or shows the address', async () => {
    // All names are asked for in one question. A slip in counting would give them to other people.
    const team = (letter) => plain({
      admin: `5Admin${letter}`, freezer: '5Nobody', issuer: `5Issuer${letter}`, owner: `5Owner${letter}`, supply: 1,
    });
    connectTo({
      'assets.asset': (id) => team(id),
      'identity.identityOf': (address) => (address === '5Nobody' ? none : identity(`Name of ${address}`)),
    });

    const details = await getAssetDetails(['A', 'B']);

    expect(details[1].identity).toEqual({
      admin: 'Name of 5AdminB', freezer: '5Nobody', issuer: 'Name of 5IssuerB', owner: 'Name of 5OwnerB',
    });
  });

  test('turns a large supply from hex into a plain number', async () => {
    connectTo({
      'assets.asset': plain({
        admin: '5A', freezer: '5A', issuer: '5A', owner: '5A', supply: '0x100000000000000000',
      }),
      'identity.identityOf': none,
    });

    const [{ supply }] = await getAssetDetails([2]);

    // 16 to the power of 17, too large for an ordinary JavaScript number.
    expect(supply).toBe('295147905179352825856');
  });
});

describe('createOrUpdateAsset', () => {
  const ASSET = {
    id: 5,
    name: 'Beer',
    symbol: 'BEER',
    decimals: 2,
    minBalance: 1,
    companyId: 3,
    admin: '5A',
    issuer: '5I',
    freezer: '5F',
    owner: '5Me',
  };
  const save = async (form) => {
    const chain = connectTo();
    await createOrUpdateAsset(form);
    return chain.sent.map(({ call: [callName] }) => callName);
  };

  test('sends only what has changed', async () => {
    // Every step costs a fee and a signature.
    expect(await save({ ...ASSET, defaultValues: ASSET })).toEqual([]);
    expect(await save({ ...ASSET, name: 'Ale', defaultValues: ASSET })).toEqual(['assets.setMetadata']);
    expect(await save({ ...ASSET, freezer: '5X', defaultValues: ASSET })).toEqual(['assets.setTeam']);
    expect(await save({ ...ASSET, companyId: 4, defaultValues: ASSET })).toEqual(['assets.setRelatedCompany']);
  });

  test('does not restrict an existing asset again', async () => {
    // The form remembers that it is a share, but the restriction was set when it was created.
    expect(await save({ ...ASSET, isStock: true, defaultValues: ASSET })).toEqual([]);
  });

  test('restricts a new company share to e-residents before anything else', async () => {
    expect(await save({ ...ASSET, isCreate: true, isStock: true })).toEqual([
      'assets.create', 'assets.setParameters', 'assets.setMetadata', 'assets.setTeam', 'assets.setRelatedCompany',
    ]);
  });
});
