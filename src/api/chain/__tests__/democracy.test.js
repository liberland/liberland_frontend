/*
 * Tests of referenda: finding descriptions and blacklist motions, voting and delegating.
 * Run: yarn jest src/api/chain
 *
 * The chain is replaced by fakeChain.js and the wallet by one that signs everything.
 * The backend is replaced by a list of descriptions.
 */
import * as backend from '../../backend';
import { getApi } from '../connection';
import { delegateDemocracy, getDemocracyReferendums, voteOnReferendum } from '../democracy';
import {
  createFakeChain, hashOf, number, plain, sentCall,
} from './fakeChain';

jest.mock('../connection', () => ({ getApi: jest.fn() }));
jest.mock('@polkadot/extension-dapp', () => ({ web3FromAddress: async () => ({ signer: 'wallet' }) }));
jest.mock('../../backend', () => ({ getReferenda: jest.fn() }));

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

const CHAIN = {
  'democracy.publicProps': [
    [number(2), plain({ lookup: { hash: '0xroads' } }), '5Ada'],
    [number(3), plain({ legacy: { hash: '0xport' } }), '5Bob'],
  ],
  'democracy.votingOf': plain({ Direct: {} }),
  'democracy.depositOf': (index) => plain([[`5Supporter of ${index}`], '10']),
  'derive.democracy.referendums': [{ index: 7, imageHash: '0xroads' }],
  'derive.democracy.referendumsActive': [],
  'derive.democracy.nextExternal': null,
  'council.proposals': [],
};
const ROADS = { hash: '0xroads', name: 'Free roads' };
const PORT = { hash: '0xport', name: 'New port' };

describe('getDemocracyReferendums', () => {
  beforeEach(() => backend.getReferenda.mockResolvedValue([ROADS, PORT]));

  test('gives referenda and proposals their own description', async () => {
    // Older proposals keep their hash under "legacy". Both kinds have to find their name.
    connectTo(CHAIN);

    const result = await getDemocracyReferendums('5Me');

    expect(result.crossReferencedReferendumsData[0].centralizedDatas).toEqual([ROADS]);
    expect(result.crossReferencedProposalsData.map(({ centralizedDatas }) => centralizedDatas)).toEqual([
      [ROADS], [PORT],
    ]);
  });

  test('gives each proposal its own supporters', async () => {
    connectTo(CHAIN);

    const { crossReferencedProposalsData } = await getDemocracyReferendums('5Me');

    expect(crossReferencedProposalsData.map(({ index, seconds }) => [index, seconds])).toEqual([
      [2, ['5Supporter of 2']], [3, ['5Supporter of 3']],
    ]);
  });

  test('recognises a motion of Congress to blacklist a referendum', async () => {
    // The number of the referendum is part of the call, so a proposal with the same text differs.
    const motion = hashOf('democracy.blacklist', '0xroads', 7);
    connectTo({ ...CHAIN, 'council.proposals': [motion] });

    const result = await getDemocracyReferendums('5Me');

    expect(result.crossReferencedReferendumsData[0].blacklistMotion).toBe(motion);
    expect(result.crossReferencedProposalsData[0].blacklistMotion).toBeNull();
  });

  test('gives an empty object when the backend fails', async () => {
    // The dashboard recognises a failure by the missing lists.
    connectTo(CHAIN);
    backend.getReferenda.mockRejectedValue(new Error('backend is down'));

    expect(await getDemocracyReferendums('5Me')).toEqual({});
  });
});

describe('a vote', () => {
  const CHAIN_WITH_LLM = { 'llm.llmPolitics': plain(77) };

  test.each([['Aye', true], ['Nay', false]])('%s has the weight of all LLM in the politipool', async (vote, aye) => {
    const chain = connectTo(CHAIN_WITH_LLM);

    await voteOnReferendum('5Me', 7, vote);

    expect(sentCall(chain)).toEqual(['democracy.vote', 7, {
      Standard: { vote: { aye, conviction: 1 }, balance: 77 },
    }]);
  });

  test('is delegated with the same weight', async () => {
    const chain = connectTo(CHAIN_WITH_LLM);

    await delegateDemocracy('5Delegate', '5Me');

    expect(sentCall(chain)).toEqual(['democracy.delegate', '5Delegate', 'None', 77]);
  });
});
