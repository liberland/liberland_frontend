/*
 * Tests of proposing referenda: the right to propose, the stored text and the description.
 * Run: yarn jest src/api/chain
 *
 * The chain is replaced by fakeChain.js and the wallet by one that signs everything.
 * The backend only records what it was sent.
 */
import * as backend from '../../backend';
import { getApi } from '../connection';
import {
  citizenProposeRepealLegislation, congressAmendLegislationViaReferendum, congressDemocracyBlacklist,
  congressProposeLegislationViaReferendum, congressProposeRepealLegislation, proposeAmendLegislation,
  submitProposal,
} from '../referendumProposals';
import {
  createFakeChain, hashOf, none, sentCall, some,
} from './fakeChain';

jest.mock('../connection', () => ({ getApi: jest.fn() }));
jest.mock('@polkadot/extension-dapp', () => ({ web3FromAddress: async () => ({ signer: 'wallet' }) }));
jest.mock('../../backend', () => ({ addReferendum: jest.fn() }));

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

const ID = { year: 2026, index: 4 };
const DISCUSSION = ['Free roads', 'Why roads', 'https://forum'];
const CHAIN = {
  'preimage.preimageFor': none,
  'liberlandLegislation.legislationVersion': (tier, id, section) => `version of ${section}`,
  'council.members': ['5A', '5B', '5C'],
  'council.proposalCount': 42,
  consts: { democracy: { minimumDeposit: 'deposit' } },
};
const ADD_LAW = ['liberlandLegislation.addLegislation', 'Law', ID, ['One']];
const STORE_LAW = ['preimage.notePreimage', 'bytes of liberlandLegislation.addLegislation'];
const lookup = (call) => ({ Lookup: { hash_: hashOf(...call), len: 22 } });
const proposeLaw = (tier = 'Law') => submitProposal(...DISCUSSION, tier, 2026, 4, ['One'], '5Me');

describe('a proposal of a citizen', () => {
  test('stores the text of the law and proposes it with the lowest deposit', async () => {
    const chain = connectTo(CHAIN);

    await proposeLaw();

    expect(sentCall(chain)).toEqual(['utility.batchAll', [
      STORE_LAW,
      ['democracy.propose', lookup(ADD_LAW), 'deposit'],
    ]]);
  });

  test('does not store a text that is there already', async () => {
    // The chain refuses to store the same text twice, and the whole proposal would fail with it.
    const chain = connectTo({ ...CHAIN, 'preimage.preimageFor': some('text') });

    await proposeLaw();

    expect(sentCall(chain)).toEqual(['democracy.propose', lookup(ADD_LAW), 'deposit']);
  });

  test('to change the Constitution uses the proposal with higher rights', async () => {
    const chain = connectTo(CHAIN);

    await proposeLaw('Constitution');

    const [, [, [callName]]] = sentCall(chain);
    expect(callName).toBe('democracy.proposeRichOrigin');
  });

  test('saves its name, description and link under the hash of the call', async () => {
    // The referendum screens find the description by this hash.
    connectTo(CHAIN);

    await proposeLaw();

    expect(backend.addReferendum).toHaveBeenCalledWith({
      name: 'Free roads',
      description: 'Why roads',
      link: 'https://forum',
      hash: hashOf(...ADD_LAW),
      additionalMetadata: {},
      proposerAddress: '5Me',
    });
  });

  test('is not sent when the description cannot be saved', async () => {
    // Otherwise people would vote on a bare hash.
    const chain = connectTo(CHAIN);
    backend.addReferendum.mockRejectedValueOnce(new Error('backend is down'));

    await expect(proposeLaw()).rejects.toThrow('backend is down');

    expect(chain.sent).toEqual([]);
  });

  test.each([
    ['repeal one section', 0, ['liberlandLegislation.repealLegislationSection', 'Law', ID, 0, 'version of 0']],
    ['repeal a whole law', null, ['liberlandLegislation.repealLegislation', 'Law', ID, 'version of null']],
  ])('can %s', async (_, section, repeal) => {
    // Section 0 is the first section, not "no section". Confusing them would repeal the whole law.
    const chain = connectTo(CHAIN);

    await citizenProposeRepealLegislation(...DISCUSSION, 'Law', ID, section, '5Me');

    const [, [, propose]] = sentCall(chain);
    expect(propose).toEqual(['democracy.propose', lookup(repeal), 'deposit']);
  });

  test('can change the wording of a section', async () => {
    const chain = connectTo(CHAIN);

    await proposeAmendLegislation(...DISCUSSION, 'Law', ID, 1, 'New text', '5Me');

    const amend = ['liberlandLegislation.amendLegislation', 'Law', ID, 1, 'New text', 'version of 1'];
    expect(sentCall(chain)[1][1]).toEqual(['democracy.propose', lookup(amend), 'deposit']);
  });
});

describe('a referendum proposed by Congress', () => {
  test('is a motion with a vote, after the text of the law', async () => {
    const chain = connectTo(CHAIN);

    await congressProposeLegislationViaReferendum(...DISCUSSION, 'Law', ID, ['One'], false, 10, 20, '5Me');

    const motion = ['democracy.externalProposeMajority', lookup(ADD_LAW)];
    expect(sentCall(chain)).toEqual(['utility.batchAll', [
      STORE_LAW,
      ['council.propose', 2, motion, 11],
      ['council.vote', hashOf(...motion), 42, true],
    ]]);
  });

  test('on a fast track carries its own voting and enactment periods', async () => {
    const chain = connectTo(CHAIN);

    await congressProposeLegislationViaReferendum(...DISCUSSION, 'Law', ID, ['One'], true, 10, 20, '5Me');

    const [, [, [, , motion]]] = sentCall(chain);
    expect(motion).toEqual(['utility.batchAll', [
      ['democracy.externalPropose', lookup(ADD_LAW)],
      ['democracy.fastTrack', hashOf(...ADD_LAW), 10, 20],
    ]]);
  });

  test('carries no vote when Congress has a single member', async () => {
    const chain = connectTo({ ...CHAIN, 'council.members': ['5Me'] });

    await congressProposeLegislationViaReferendum(...DISCUSSION, 'Law', ID, ['One'], false, 10, 20, '5Me');

    const [, steps] = sentCall(chain);
    expect(steps.map(([callName]) => callName)).toEqual(['preimage.notePreimage', 'council.propose']);
  });

  test.each([
    [
      'repeal',
      () => congressProposeRepealLegislation(...DISCUSSION, 'Law', ID, 0, false, 10, 20, '5Me'),
      ['liberlandLegislation.repealLegislationSection', 'Law', ID, 0, 'version of 0'],
    ],
    [
      'amend',
      () => congressAmendLegislationViaReferendum(...DISCUSSION, 'Law', ID, 1, 'New', false, 10, 20, '5Me'),
      ['liberlandLegislation.amendLegislation', 'Law', ID, 1, 'New', 'version of 1'],
    ],
  ])('can %s a section', async (_, propose, call) => {
    const chain = connectTo(CHAIN);

    await propose();

    const [, [, [, , motion]]] = sentCall(chain);
    expect(motion).toEqual(['democracy.externalProposeMajority', lookup(call)]);
  });
});

describe('congressDemocracyBlacklist', () => {
  test.each([[3, 3], [0, 0], [undefined, null]])('with referendum number %s sends %s', async (index, sentIndex) => {
    // Zero is a valid number. Null tells the chain that the referendum has not started.
    const chain = connectTo(CHAIN);

    await congressDemocracyBlacklist('0xproposal', index, '5Me');

    const [, [[, , motion]]] = sentCall(chain);
    expect(motion).toEqual(['democracy.blacklist', '0xproposal', sentIndex]);
  });
});
