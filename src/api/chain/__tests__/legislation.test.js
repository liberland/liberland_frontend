/*
 * Tests of laws: putting sections together, vetoes, pending repeals and the motions that change them.
 * Run: yarn jest src/api/chain
 *
 * The chain is replaced by fakeChain.js and the wallet by one that signs everything.
 */
import { getApi } from '../connection';
import {
  castVetoForLegislation, congressAmendLegislation, congressProposeLegislation, congressRepealLegislation,
  getLegislation, revertVetoForLegislation,
} from '../legislation';
import {
  createFakeChain, hashOf, key, none, number, sentCall, some,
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

const ID = { year: '2026', index: '4' };
const LAWS = 'liberlandLegislation.legislation.entries';
const VETOS = 'liberlandLegislation.vetos.entries';
const EMPTY_CHAIN = {
  [LAWS]: [],
  [VETOS]: [],
  'liberlandLegislation.legislationVersion.entries': [],
  'council.proposals': [],
  'democracy.publicProps': [],
  'democracy.referendumInfoOf.entries': [],
};
/** One law with two sections. */
const CHAIN = {
  ...EMPTY_CHAIN,
  [LAWS]: [
    [key('Law', ID, number(0)), some('First')],
    [key('Law', ID, number(1)), some('Second')],
  ],
  'liberlandLegislation.legislationVersion.entries': [
    [key('Law', ID, number(0)), 'v0'],
    [key('Law', ID, number(1)), 'v1'],
  ],
};
const REPEAL_LAW = hashOf('liberlandLegislation.repealLegislation', 'Law', ID, 'v0');
const REPEAL_SECOND = hashOf('liberlandLegislation.repealLegislationSection', 'Law', ID, 1, 'v1');

const readLaw = async (changes = {}) => {
  connectTo({ ...CHAIN, ...changes });
  return (await getLegislation('Law'))[2026][4];
};

describe('getLegislation', () => {
  test('is empty when the tier has no laws', async () => {
    connectTo(EMPTY_CHAIN);

    expect(await getLegislation('Law')).toEqual({});
  });

  test('puts sections in order, whatever order the chain returns them in', async () => {
    // The chain sorts by an internal key. A law with its sections shuffled reads as a different law.
    const law = await readLaw({ [LAWS]: [...CHAIN[LAWS]].reverse() });

    expect(law.id).toEqual(ID);
    expect(law.sections.map(({ content }) => content.unwrap())).toEqual(['First', 'Second']);
  });

  test('tells a veto of the whole law from a veto of one section', async () => {
    const law = await readLaw({
      [VETOS]: [
        [key('Law', ID, none, '5Whole'), true],
        [key('Law', ID, some(number(1)), '5Second'), true],
      ],
    });

    expect(law.vetos).toEqual(['5Whole']);
    expect(law.sections.map(({ vetos }) => vetos)).toEqual([[], ['5Second']]);
  });

  test('ignores a veto of a section that does not exist', async () => {
    const law = await readLaw({ [VETOS]: [[key('Law', ID, some(number(9)), '5Late'), true]] });

    expect(law.sections.flatMap(({ vetos }) => vetos)).toEqual([]);
  });

  test('marks nothing when no repeal is proposed', async () => {
    const law = await readLaw({ 'council.proposals': ['0xsomething else'] });

    expect(law).toMatchObject({ repealMotion: null, repealReferendum: null, repealProposal: null });
  });

  test('recognises a repeal that Congress is voting on', async () => {
    const law = await readLaw({ 'council.proposals': [REPEAL_LAW] });

    expect(law.repealMotion).toBe(REPEAL_LAW);
    expect(law.sections[0].repealMotion).toBeNull();
  });

  test('recognises a repeal of one section proposed by a citizen', async () => {
    const proposal = { isLookup: true, asLookup: { hash_: REPEAL_SECOND } };

    const law = await readLaw({ 'democracy.publicProps': [[number(1), proposal, '5Citizen']] });

    expect(law.repealProposal).toBeNull();
    expect(law.sections.map(({ repealProposal }) => repealProposal)).toEqual([null, REPEAL_SECOND]);
  });

  test('recognises a repeal in a running referendum but not in a finished one', async () => {
    // An old referendum stays on the chain. It must not make a law look threatened for ever.
    const proposal = { isLegacy: true, asLegacy: { hash_: REPEAL_LAW } };
    const running = [key(1), some({ isOngoing: true, asOngoing: { proposal } })];
    const finished = [key(1), some({ isOngoing: false })];

    const threatened = await readLaw({ 'democracy.referendumInfoOf.entries': [running] });
    const safe = await readLaw({ 'democracy.referendumInfoOf.entries': [finished] });

    expect(threatened.repealReferendum).toBe(REPEAL_LAW);
    expect(safe.repealReferendum).toBeNull();
  });

  test('does not look for a repeal of a section that is already repealed', async () => {
    const law = await readLaw({ [LAWS]: [CHAIN[LAWS][0], [key('Law', ID, number(1)), none]] });

    expect(law.sections[0]).toHaveProperty('repealMotion');
    expect(law.sections[1]).not.toHaveProperty('repealMotion');
  });
});

describe("a citizen's veto", () => {
  test.each([
    ['cast', castVetoForLegislation, 'liberlandLegislation.submitVeto'],
    ['taken back', revertVetoForLegislation, 'liberlandLegislation.revertVeto'],
  ])('can be %s', async (_, send, callName) => {
    const chain = connectTo();

    await send('Law', ID, 1, '5Me');

    expect(sentCall(chain)).toEqual([callName, 'Law', ID, 1]);
  });
});

describe('a motion of Congress', () => {
  const CONGRESS = {
    'council.members': ['5A', '5B', '5C'],
    'council.proposalCount': 42,
    'liberlandLegislation.legislationVersion': (tier, id, section) => `version of ${section}`,
  };

  test.each([
    [
      'adds a law',
      () => congressProposeLegislation('Law', ID, ['One'], '5Me'),
      ['liberlandLegislation.addLegislation', 'Law', ID, ['One']],
    ],
    [
      // Section 0 is the first section. Taking it for "no section" would repeal the whole law.
      'repeals the first section',
      () => congressRepealLegislation('Law', ID, 0, '5Me'),
      ['liberlandLegislation.repealLegislationSection', 'Law', ID, 0, 'version of 0'],
    ],
    [
      'repeals a whole law',
      () => congressRepealLegislation('Law', ID, null, '5Me'),
      ['liberlandLegislation.repealLegislation', 'Law', ID, 'version of null'],
    ],
    [
      'changes a section',
      () => congressAmendLegislation('Law', ID, 1, 'New', '5Me'),
      ['liberlandLegislation.amendLegislation', 'Law', ID, 1, 'New', 'version of 1'],
    ],
  ])('%s', async (_, propose, call) => {
    const chain = connectTo(CONGRESS);

    await propose();

    const [, [[, threshold, proposed]]] = sentCall(chain);
    expect(threshold).toBe(2);
    expect(proposed).toEqual(call);
  });
});
