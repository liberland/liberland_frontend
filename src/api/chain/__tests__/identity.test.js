/*
 * Tests of identities: names, long texts, voting age and the decision of the Identity Office.
 * Run: yarn jest src/api/chain
 *
 * The chain is replaced by fakeChain.js and the wallet by one that signs everything.
 * Time stands still at NOW.
 */
import { getApi } from '../connection';
import {
  fetchPendingIdentities, getIdentitiesNames, getProfiles, provideJudgementAndAssets, setIdentity,
} from '../identity';
import {
  createFakeChain, identity, key, none, number, plain, sentCall,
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

const NOW = new Date('2026-06-01T00:00:00Z').getTime();
const MINUTE = 60 * 1000;

describe('getIdentitiesNames', () => {
  test('joins a long name from its pieces', async () => {
    // A field on the chain holds 32 bytes. Longer names are saved in several pieces.
    connectTo({
      'identity.identityOf': (address) => (
        address === '5Long' ? identity('Short', [['display', 'A very '], ['display', 'long name']]) : none
      ),
    });

    const names = await getIdentitiesNames(['5Long', '5Nobody']);

    expect(names['5Long'].identity.name).toBe('A very long name');
    expect(names['5Nobody'].identity.name).toBeUndefined();
  });
});

describe('getProfiles', () => {
  test('asks nothing for an empty list', async () => {
    // The chain never answers an empty question, so the page would wait for ever.
    const chain = connectTo();

    expect(await getProfiles([])).toEqual([]);
    expect(chain.asked).toEqual([]);
  });

  test('keeps an address without an identity in the list', async () => {
    connectTo({ 'identity.identityOf': (address) => (address === '5Ada' ? identity('Ada') : none) });

    const profiles = await getProfiles(['5Ada', '5Nobody']);

    expect(profiles.map(({ name, rawIdentity }) => [name, rawIdentity])).toEqual([
      ['Ada', '5Ada'], [undefined, '5Nobody'],
    ]);
    expect(profiles[1].identityData).toBeNull();
  });
});

describe('fetchPendingIdentities', () => {
  test('leaves out those who have been judged', async () => {
    connectTo({
      'identity.identityOf.entries': [
        [key('5New'), plain({ judgements: [] })],
        [key('5Done'), plain({ judgements: [[0, 'KnownGood']] })],
      ],
    });

    expect((await fetchPendingIdentities()).map(({ address }) => address)).toEqual(['5New']);
  });
});

describe('setIdentity', () => {
  /** Publishes the form and returns what was sent, with the block number at 1000. */
  const publish = async (form) => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    const chain = connectTo({ 'derive.chain.bestNumber': number(1000) });
    await setIdentity(form, '5Me');
    return sentCall(chain)[1];
  };
  const roles = ({ additional }) => additional.map(([{ Raw }]) => Raw);

  test('keeps a text of exactly 32 bytes in one piece', async () => {
    const info = await publish({ display: 'x'.repeat(32) });

    expect(info.display).toEqual({ Raw: 'x'.repeat(32) });
    expect(info.additional).toEqual([]);
  });

  test('saves a longer text in full, in pieces of 32 bytes', async () => {
    const info = await publish({ display: `${'x'.repeat(32)}y` });

    expect(info.display).toEqual({ Raw: 'x'.repeat(32) });
    expect(info.additional).toEqual([
      [{ Raw: 'display' }, { Raw: 'x'.repeat(32) }],
      [{ Raw: 'display' }, { Raw: 'y' }],
    ]);
  });

  test('sends nothing for fields left empty', async () => {
    const info = await publish({ display: 'Ada', web: '' });

    expect(info.web).toBeNull();
    expect(info.email).toBeNull();
  });

  test.each([
    ['citizen', ['citizen', 'eligible_on', 'eresident']],
    ['eresident', ['eresident']],
    ['company', ['company']],
    ['none', []],
  ])('of a %s claims the right roles', async (onChainIdentity, expected) => {
    const info = await publish({ onChainIdentity, eligible_on: new Date(NOW) });

    expect(roles(info)).toEqual(expected);
  });

  test.each([
    // One block takes 6 seconds, so a minute is 10 blocks. 1010 is 3 * 256 + 242.
    ['in the future as a later block', NOW + MINUTE, [242, 3, 0, 0]],
    // 990 is 3 * 256 + 222.
    ['in the past as an earlier block', NOW - MINUTE, [222, 3, 0, 0]],
    // Most people reached the age before the chain existed. A negative number would wrap around
    // to a block thousands of years away.
    ['before the first block as zero', NOW - 1001 * 6000, [0, 0, 0, 0]],
  ])('writes the voting age reached %s', async (_, eligibleOn, bytes) => {
    const info = await publish({ onChainIdentity: 'citizen', eligible_on: new Date(eligibleOn) });

    expect(info.additional[1]).toEqual([{ Raw: 'eligible_on' }, { Raw: bytes }]);
  });
});

describe('provideJudgementAndAssets', () => {
  const PERSON = { address: '5New', hash: '0xchecked', walletAddress: '5Clerk' };
  const judgement = (type) => ['identityOffice.execute', [
    'identity.provideJudgement', 0, '5New', { type: 'IdentityJudgement', value: type }, '0xchecked',
  ]];

  test('confirms the identity and sends the first money, all in the name of the office', async () => {
    // LLD and LLM both have 12 decimal places.
    const chain = connectTo();

    await provideJudgementAndAssets({ ...PERSON, merits: '5', dollars: '7' });

    expect(sentCall(chain)).toEqual(['utility.batchAll', [
      judgement('KnownGood'),
      ['identityOffice.execute', ['balances.transfer', '5New', '7000000000000']],
      ['identityOffice.execute', ['llm.sendLlmToPolitipool', '5New', '5000000000000']],
    ]]);
  });

  test('sends no transfer of zero', async () => {
    const chain = connectTo();

    await provideJudgementAndAssets({
      ...PERSON, merits: '0', dollars: '0', judgementType: 'Erroneous',
    });

    expect(sentCall(chain)).toEqual(['utility.batchAll', [judgement('Erroneous')]]);
  });
});
