/*
 * Tests of what Congress and the Senate share: how many ayes are needed, proposing and closing.
 * Run: yarn jest src/api/chain
 *
 * The chain is replaced by fakeChain.js and the wallet by one that signs everything.
 */
import {
  CONGRESS, SENATE, closeMotion, majorityThreshold, proposeMotion, readMotions, voteOnMotion,
} from '../chamber';
import { getApi } from '../connection';
import {
  createFakeChain, hashOf, none, sentCall, some,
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

const members = (count) => Array.from({ length: count }, (_, index) => `5Member${index}`);

describe('majorityThreshold', () => {
  test.each([
    [1, 1],
    [2, 2], // one of two is a tie, not a majority
    [3, 2],
    [4, 3],
    [7, 4],
  ])('of %i members needs %i ayes', async (count, ayes) => {
    connectTo({ 'council.members': members(count) });

    expect(await majorityThreshold(CONGRESS)).toBe(ayes);
  });

  test('counts the members of the chamber it was asked about', async () => {
    connectTo({ 'council.members': members(7), 'senate.members': members(3) });

    expect(await majorityThreshold(SENATE)).toBe(2);
  });
});

describe('proposeMotion', () => {
  const REMARK = ['llm.remark', '0x01'];

  test("proposes the motion and adds its author's aye", async () => {
    // The vote names the number the motion is about to get, which is the next free one.
    const chain = connectTo({ 'council.proposalCount': 42 });

    await proposeMotion(CONGRESS, 2, chain.api.tx.llm.remark('0x01'), '5Me');

    expect(sentCall(chain)).toEqual(['utility.batchAll', [
      ['council.propose', 2, REMARK, 11],
      ['council.vote', hashOf(...REMARK), 42, true],
    ]]);
  });

  test('sends no vote when one aye is enough', async () => {
    // The chain carries such a motion out at once. A vote on it would fail and take the whole
    // transaction with it.
    const chain = connectTo({ 'senate.proposalCount': 42 });

    await proposeMotion(SENATE, 1, chain.api.tx.llm.remark('0x01'), '5Me');

    expect(sentCall(chain)).toEqual(['senate.propose', 1, REMARK, 11]);
  });
});

describe('voteOnMotion', () => {
  test.each([[CONGRESS, true], [SENATE, false]])('in %s sends the vote %s', async (chamber, vote) => {
    const chain = connectTo();

    await voteOnMotion(chamber, '5Me', '0xmotion', 7, vote);

    expect(sentCall(chain)).toEqual([`${chamber}.vote`, '0xmotion', 7, vote]);
  });
});

describe('closeMotion', () => {
  test('tells the chain the measured weight and length of the call', async () => {
    // With smaller values than the real ones the chain refuses to close the motion.
    const call = {
      section: 'llm', method: 'remark', args: ['0x01'], toU8a: () => new Uint8Array(33),
    };
    const chain = connectTo({ 'senate.proposalOf': some(call) });

    await closeMotion(SENATE, '0xmotion', 7, '5Me');

    expect(sentCall(chain)).toEqual(['senate.close', '0xmotion', 7, 'weight of llm.remark', 33]);
  });
});

describe('readMotions', () => {
  test('lists the voters, ayes first', async () => {
    connectTo({
      'council.proposals': ['0xmotion'],
      'council.proposalOf': some('call'),
      'council.voting': some({ ayes: ['5Aye'], nays: ['5Nay'] }),
      'council.members': members(3),
    });

    const [motion] = await readMotions(CONGRESS);

    expect(motion).toMatchObject({ proposal: '0xmotion', votes: ['5Aye', '5Nay'], membersCount: 3 });
  });

  test('has no voters when the vote is not open', async () => {
    connectTo({
      'council.proposals': ['0xmotion'],
      'council.proposalOf': some('call'),
      'council.voting': none,
      'council.members': members(3),
    });

    const [motion] = await readMotions(CONGRESS);

    expect(motion.votes).toBeNull();
  });

  test('is empty when nothing is proposed', async () => {
    connectTo({ 'council.proposals': [] });

    expect(await readMotions(CONGRESS)).toEqual([]);
  });
});
