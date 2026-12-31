/*
 * Tests of elections: the lists on the election screen, voting, standing and giving up.
 * Run: yarn jest src/api/chain
 *
 * The chain is replaced by fakeChain.js and the wallet by one that signs everything.
 */
import {
  applyForCongress, getCongressMembersWithIdentity, renounceCandidacy, voteForCongress,
} from '../congress';
import { getApi } from '../connection';
import {
  createFakeChain, identity, plain, sentCall,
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

describe('getCongressMembersWithIdentity', () => {
  const CHAIN = {
    'council.members': ['5Member'],
    'elections.candidates': [['5Candidate', 1]],
    'elections.voting': { isEmpty: false, votes: ['5Candidate'] },
    'elections.runnersUp': [new Map([['who', '5RunnerUp'], ['stake', 1]])],
    'derive.elections.info': 'info',
    'identity.identityOf': (address) => identity(`Name of ${address}`),
  };
  const names = (profiles) => profiles.map(({ name }) => name);

  test('names everyone in the right list', async () => {
    connectTo(CHAIN);

    const result = await getCongressMembersWithIdentity('5Me');

    expect(names(result.currentCongressMembers)).toEqual(['Name of 5Member']);
    expect(names(result.candidates)).toEqual(['Name of 5Candidate']);
    expect(names(result.runnersUp)).toEqual(['Name of 5RunnerUp']);
    expect(names(result.currentCandidateVotesByUser)).toEqual(['Name of 5Candidate']);
  });

  test('shows no votes to someone who has not voted', async () => {
    connectTo({ ...CHAIN, 'elections.voting': { isEmpty: true } });

    const result = await getCongressMembersWithIdentity('5Me');

    expect(result.currentCandidateVotesByUser).toEqual([]);
  });
});

describe('voteForCongress', () => {
  test('keeps the order of preference', async () => {
    const chain = connectTo({ 'llm.llmPolitics': plain(77) });

    await voteForCongress([{ rawIdentity: '5First' }, { rawIdentity: '5Second' }], '5Me');

    expect(sentCall(chain)).toEqual(['elections.vote', ['5First', '5Second'], 77]);
  });

  test('takes the vote back when nobody is chosen', async () => {
    // The chain refuses a vote for nobody. Taking it back is a call of its own.
    const chain = connectTo();

    await voteForCongress([], '5Me');

    expect(sentCall(chain)).toEqual(['elections.removeVoter']);
  });
});

describe('standing for Congress', () => {
  const CANDIDATES = { 'elections.candidates': ['5A', '5B'] };

  test('names the present number of candidates', async () => {
    const chain = connectTo(CANDIDATES);

    await applyForCongress('5Me');

    expect(sentCall(chain)).toEqual(['elections.submitCandidacy', 2]);
  });

  test.each([
    ['Candidate', { Candidate: 2 }],
    ['Member', { Member: null }],
    ['RunnerUp', { RunnerUp: null }],
  ])('is given up by a %s', async (status, renounced) => {
    const chain = connectTo(CANDIDATES);

    await renounceCandidacy('5Me', status);

    expect(sentCall(chain)).toEqual(['elections.renounceCandidacy', renounced]);
  });

  test('sends nothing for someone who does not stand', async () => {
    const chain = connectTo(CANDIDATES);

    expect(await renounceCandidacy('5Me', 'None')).toBeNull();
    expect(chain.sent).toEqual([]);
  });
});
