/*
 * Tests of treasury motions and of general facts about the chain.
 * Run: yarn jest src/api/chain
 *
 * The chain is replaced by fakeChain.js and the wallet by one that signs everything.
 */
import { getPalletIds, subscribeBestBlockNumber } from '../blocks';
import { getApi } from '../connection';
import {
  congressApproveTreasurySpend, congressSendTreasuryLld, congressUnapproveTreasurySpend,
} from '../treasury';
import { createFakeChain, sentCall } from './fakeChain';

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

describe('a motion about the treasury', () => {
  test.each([
    // The chain takes the amount before the recipient, the other way round than the app.
    ['pays LLD', () => congressSendTreasuryLld('5You', '100', '5Me'), ['treasury.spend', '100', '5You']],
    ['approves a request', () => congressApproveTreasurySpend(3, '5Me'), ['treasury.approveProposal', 3]],
    ['takes an approval back', () => congressUnapproveTreasurySpend(3, '5Me'), ['treasury.removeApproval', 3]],
  ])('%s', async (_, propose, call) => {
    const chain = connectTo({ 'council.members': ['5A', '5B', '5C'], 'council.proposalCount': 42 });

    await propose();

    const [, [[callName, threshold, motion]]] = sentCall(chain);
    expect([callName, threshold]).toEqual(['council.propose', 2]);
    expect(motion).toEqual(call);
  });
});

describe('getPalletIds', () => {
  test('lists only pallets that hold money', async () => {
    connectTo({ consts: { treasury: { palletId: 'py/trsry' }, staking: { bondingDuration: 28 } } });

    expect(await getPalletIds()).toEqual([{ palletName: 'treasury', palletId: 'py/trsry' }]);
  });
});

describe('subscribeBestBlockNumber', () => {
  test('passes every new block on and can be stopped', async () => {
    const stop = () => {};
    connectTo({
      'derive.chain.bestNumber': (onBlock) => { onBlock({ toNumber: () => 1000 }); return stop; },
    });
    const blocks = [];

    const unsubscribe = await subscribeBestBlockNumber((number) => blocks.push(number));

    expect(blocks).toEqual([1000]);
    expect(unsubscribe).toBe(stop);
  });

  test('returns null when the chain cannot be reached', async () => {
    getApi.mockRejectedValue(new Error('offline'));

    expect(await subscribeBestBlockNumber(() => {})).toBeNull();
  });
});
