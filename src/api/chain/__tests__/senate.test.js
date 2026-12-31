/*
 * Tests of the Senate: what a motion to cancel would really cancel.
 * Run: yarn jest src/api/chain
 *
 * The chain is replaced by fakeChain.js and the wallet by one that signs everything.
 */
import { getApi } from '../connection';
import { matchScheduledWithSenateMotions, senateProposeCancel } from '../senate';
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

/** A chain where the Senate votes on `call` and one short call is planned for block 900. */
const chainWith = (call) => ({
  'senate.proposals': ['0xmotion'],
  'senate.proposalOf': some(call),
  'senate.voting': none,
  'senate.members': ['5A', '5B', '5C'],
  'senate.proposalCount': 43,
  'scheduler.agenda.entries': [[key(number(900)), [
    some({ call: { isInline: true, asInline: '0xpayment' }, maybePeriodic: none }),
  ]]],
});
const cancelAt = (block) => ({ section: 'scheduler', method: 'cancel', args: [number(block), number(0)] });

describe('matchScheduledWithSenateMotions', () => {
  test('shows the planned call instead of a bare "cancel"', async () => {
    // Without this a Senator would vote on "cancel block 900" and not know what it is about.
    connectTo(chainWith(cancelAt(900)));

    const [motion] = await matchScheduledWithSenateMotions();

    expect(motion.proposalOf).toEqual({
      section: 'scheduler', method: 'cancel', args: { type: 'Call', value: '0xpayment' },
    });
  });

  test('leaves a motion to cancel as it is when nothing is planned for that block', async () => {
    const call = cancelAt(901);
    connectTo(chainWith(call));

    const [motion] = await matchScheduledWithSenateMotions();

    expect(motion.proposalOf).toBe(call);
  });

  test('gives other motions as a call that is already unwrapped', async () => {
    // Old bug: the motion page unwrapped it a second time and crashed when a Senator wanted to vote.
    const call = { section: 'llm', method: 'remark', args: [] };
    connectTo(chainWith(call));

    const [motion] = await matchScheduledWithSenateMotions();

    expect(motion.proposalOf).toBe(call);
    expect(motion.hash).toBe('0xhash');
  });
});

describe('senateProposeCancel', () => {
  test('names the block first and the position in it second', async () => {
    // Swapped numbers would cancel a different call, or none.
    const chain = connectTo(chainWith(cancelAt(900)));

    await senateProposeCancel('5Me', 2, 900);

    const cancel = ['scheduler.cancel', 900, 2];
    expect(sentCall(chain)).toEqual(['utility.batchAll', [
      ['senate.propose', 2, cancel, 11],
      ['senate.vote', hashOf(...cancel), 43, true],
    ]]);
  });
});
