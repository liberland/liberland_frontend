/*
 * Tests of planned calls: which are listed, who planned them and which texts are downloaded.
 * Run: yarn jest src/api/chain
 *
 * The chain is replaced by fakeChain.js and the wallet by one that signs everything.
 */
import { getApi } from '../connection';
import { fetchPreimage, getScheduledCalls } from '../scheduledCalls';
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

const inline = (extra = {}) => some({
  call: { isInline: true, asInline: '0xshort' }, maybePeriodic: none, ...extra,
});
const byHash = (hash, len) => some({
  call: { isLookup: true, asLookup: { hash_: hash, len } }, maybePeriodic: none,
});
const readPlan = async (calls) => {
  const chain = connectTo({
    'scheduler.agenda.entries': [[key(900), calls]],
    'preimage.preimageFor': (hash) => (hash === '0xmissing' ? none : some(`text of ${hash}`)),
  });
  return { items: await getScheduledCalls(), asked: chain.asked };
};

describe('getScheduledCalls', () => {
  test('keeps the position of a call when the one before it was cancelled', async () => {
    // The Senate cancels by position. A shifted number would cancel somebody else's call.
    const { items } = await readPlan([none, inline()]);

    expect(items.map(({ blockNumber, idx }) => [blockNumber, idx])).toEqual([[900, 1]]);
    expect(items[0].proposal).toEqual({ type: 'Call', value: '0xshort' });
  });

  test('leaves out calls that repeat', async () => {
    const { items } = await readPlan([inline({ maybePeriodic: some([10, 5]) })]);

    expect(items).toEqual([]);
  });

  test('downloads a text of 10240 bytes but not a larger one', async () => {
    const { items } = await readPlan([byHash('0xlarge', 10241), byHash('0xlimit', 10240)]);

    const [large, limit] = items;
    expect(large).toMatchObject({ idx: 0, preimage: null, needCallPreImage: true });
    expect(limit).toMatchObject({ idx: 1, preimage: { value: 'text of 0xlimit' } });
    expect(limit.needCallPreImage).toBeUndefined();
  });

  test('has no text for a call that nobody stored', async () => {
    const { items } = await readPlan([byHash('0xmissing', 10)]);

    expect(items[0].preimage).toBeNull();
  });

  test.each([
    ['congress', { isSystem: true, asSystem: { isSigned: true } }],
    ['democracy', { isSystem: true, asSystem: { isRoot: true } }],
    ['democracy', { isDemocracy: true, asDemocracy: { isReferendum: true } }],
    [null, {}],
    [null, undefined],
  ])('names %s as the author', async (sectionType, origin) => {
    const { items } = await readPlan([inline({ origin })]);

    expect(items[0].sectionType).toBe(sectionType);
  });
});

describe('fetchPreimage', () => {
  const hash = { eq: (other) => other === hash };

  test('looks the length up when it is not known', async () => {
    connectTo({
      'preimage.preimageFor.keys': [{ args: [[{ eq: () => false }, 1]] }, { args: [[hash, 64]] }],
      'preimage.preimageFor': ([, length]) => `text of length ${length}`,
    });

    expect(await fetchPreimage(hash)).toBe('text of length 64');
  });

  test('does not go through all texts when the length is known', async () => {
    const chain = connectTo({ 'preimage.preimageFor': 'text' });

    await fetchPreimage(hash, 64);

    expect(chain.asked).toEqual(['preimage.preimageFor']);
  });
});
