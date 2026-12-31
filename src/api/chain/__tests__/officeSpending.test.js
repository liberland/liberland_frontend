/*
 * Tests of payments from public money: who has to agree and that no payment goes without its remark.
 * Run: yarn jest src/api/chain
 *
 * The chain is replaced by fakeChain.js and the wallet by one that signs everything.
 */
import { getApi } from '../connection';
import {
  congressProposeBudget, congressSenateSendAssets, congressSenateSendLld, congressSenateSendLlm,
  congressSenateSendLlmToPolitipool, getClerksMinistryFinance,
} from '../officeSpending';
import { createFakeChain, hashOf, sentCall } from './fakeChain';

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

const CHAMBERS = {
  'council.members': ['5A', '5B', '5C'],
  'council.proposalCount': 42,
  'senate.members': ['5A', '5B', '5C'],
  'senate.proposalCount': 43,
};
const PAYMENT = {
  walletAddress: '5Me',
  transferToAddress: '5Builder',
  transferAmount: '100',
  remarkInfo: '0xwhy',
  executionBlock: 900,
};
const LLD_WITH_REMARK = ['utility.batchAll', [['balances.transfer', '5Builder', '100'], ['llm.remark', '0xwhy']]];

describe('a payment', () => {
  test('from Congress is voted on and waits for its block', async () => {
    // The wait is what gives the Senate a chance to cancel the payment.
    const chain = connectTo(CHAMBERS);

    await congressSenateSendLld({ ...PAYMENT, officeType: 'congress' });

    const call = ['councilAccount.execute', ['scheduler.schedule', 900, null, 0, LLD_WITH_REMARK]];
    expect(sentCall(chain)).toEqual(['utility.batchAll', [
      ['council.propose', 2, call, 11],
      ['council.vote', hashOf(...call), 42, true],
    ]]);
  });

  test('from the Senate is voted on and not scheduled', async () => {
    const chain = connectTo(CHAMBERS);

    await congressSenateSendLld({ ...PAYMENT, officeType: 'senate' });

    const call = ['senateAccount.execute', LLD_WITH_REMARK];
    expect(sentCall(chain)).toEqual(['utility.batchAll', [
      ['senate.propose', 2, call, 11],
      ['senate.vote', hashOf(...call), 43, true],
    ]]);
  });

  test('from the Ministry of Finance goes out at once', async () => {
    const chain = connectTo(CHAMBERS);

    await congressSenateSendLld({ ...PAYMENT, officeType: 'ministryFinance' });

    expect(sentCall(chain)).toEqual(['ministryOfFinanceOffice.execute', LLD_WITH_REMARK]);
  });

  test('from an unknown office is not sent', async () => {
    const chain = connectTo(CHAMBERS);

    await expect(congressSenateSendLld({ ...PAYMENT, officeType: 'treasure chest' })).rejects.toThrow();

    expect(chain.sent).toEqual([]);
  });

  test.each([
    ['LLM', congressSenateSendLlm, ['llm.sendLlm', '5Builder', '100']],
    ['locked LLM', congressSenateSendLlmToPolitipool, ['llm.sendLlmToPolitipool', '5Builder', '100']],
    ['another asset', congressSenateSendAssets, ['assets.transfer', 6, '5Builder', '100']],
  ])('can be made in %s', async (_, send, transfer) => {
    // Mixing the currencies up would send the right number of the wrong money.
    const chain = connectTo();

    await send({ ...PAYMENT, officeType: 'ministryFinance', assetData: { index: '6' } });

    expect(sentCall(chain)).toEqual([
      'ministryOfFinanceOffice.execute',
      ['utility.batchAll', [transfer, ['llm.remark', '0xwhy']]],
    ]);
  });
});

describe('congressProposeBudget', () => {
  test('puts every payment next to its own remark in one motion', async () => {
    const chain = connectTo(CHAMBERS);

    await congressProposeBudget({
      walletAddress: '5Me',
      executionBlock: 900,
      itemsCouncilPropose: [
        { transfer: { index: '-2', balance: '1', recipient: '5Road' }, remark: '0xroad' },
        { transfer: { index: '7', balance: '2', recipient: '5Port' }, remark: '0xport' },
      ],
    });

    const [, [[, threshold, motion]]] = sentCall(chain);
    expect(threshold).toBe(2);
    expect(motion).toEqual(['councilAccount.execute', ['scheduler.schedule', 900, null, 0, ['utility.batchAll', [
      ['balances.transfer', '5Road', '1'],
      ['llm.remark', '0xroad'],
      ['assets.transfer', 7, '5Port', '2'],
      ['llm.remark', '0xport'],
    ]]]]);
  });
});

describe('getClerksMinistryFinance', () => {
  test('is null when the ministry has no clerks', async () => {
    connectTo({ 'ministryOfFinanceOffice.clerks.keys': [] });

    expect(await getClerksMinistryFinance()).toBeNull();
  });

  test('lists the clerks', async () => {
    connectTo({ 'ministryOfFinanceOffice.clerks.keys': [{ args: '5Clerk' }] });

    expect(await getClerksMinistryFinance()).toEqual(['5Clerk']);
  });
});
