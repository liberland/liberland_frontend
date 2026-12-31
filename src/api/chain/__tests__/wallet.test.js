/*
 * Tests of a person's money: balances and transfers in the right currency.
 * Run: yarn jest src/api/chain
 *
 * The chain is replaced by fakeChain.js and the wallet by one that signs everything.
 */
import { getApi } from '../connection';
import {
  getBalanceByAddress, getLlmBalances, sendAssetTransfer, sendTransfer, sendTransferLLM, transferWithRemark,
} from '../wallet';
import {
  createFakeChain, none, plain, sentCall, some,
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

const ACCOUNT = {
  'system.account': plain({ data: { free: 9, frozen: 4 } }),
  'assets.account': some(plain({ balance: '0x07' })),
  'llm.llmPolitics': plain(77),
  'llm.electionlock': plain(8),
  'derive.balances.all': { availableBalance: 5 },
};

describe('getBalanceByAddress', () => {
  test('tells the kinds of balance apart', async () => {
    connectTo(ACCOUNT);

    expect(await getBalanceByAddress('5Me')).toEqual({
      liberstake: { amount: 77 },
      polkastake: { amount: 4 },
      liquidMerits: { amount: '0x07' },
      totalAmount: { amount: 9 },
      liquidAmount: { amount: 5 },
      meritsTotalAmount: { amount: '0x07' },
      electionLock: 8,
    });
  });

  test('shows zero LLM to someone who never had any', async () => {
    connectTo({ ...ACCOUNT, 'assets.account': none });

    const balances = await getBalanceByAddress('5Me');

    expect(balances.liquidMerits.amount).toBe('0x0');
  });

  test('reads staked LLD from a chain that still uses the older field', async () => {
    connectTo({ ...ACCOUNT, 'system.account': plain({ data: { free: 9, miscFrozen: 3 } }) });

    const balances = await getBalanceByAddress('5Me');

    expect(balances.polkastake.amount).toBe(3);
  });

  test('gives no balances at all when the chain cannot be read', async () => {
    // Zeros would look as if the money were gone.
    connectTo({});

    expect(await getBalanceByAddress('5Me')).toEqual({});
  });
});

describe('getLlmBalances', () => {
  test('gives zero to those who hold none', async () => {
    connectTo({ 'assets.account': (asset, address) => (address === '5Rich' ? some({ balance: 100 }) : none) });

    expect(await getLlmBalances(['5Rich', '5Poor'])).toEqual({ '5Rich': 100, '5Poor': 0 });
  });
});

describe('a transfer', () => {
  test.each([
    ['LLD', () => sendTransfer('5You', '1', '5Me'), ['balances.transfer', '5You', '1']],
    ['LLM', () => sendTransferLLM('5You', '1', '5Me'), ['llm.sendLlm', '5You', '1']],
    [
      'another asset',
      () => sendAssetTransfer('5You', '1', '5Me', { index: '12' }),
      ['assets.transfer', 12, '5You', '1'],
    ],
  ])('sends %s', async (_, send, call) => {
    const chain = connectTo();

    await send();

    expect(sentCall(chain)).toEqual(call);
  });

  test.each([
    ['-2', ['balances.transfer', '5You', '1']],
    ['-1', ['llm.sendLlmToPolitipool', '5You', '1']],
    ['7', ['assets.transfer', 7, '5You', '1']],
  ])('with a remark and currency code %s picks the right currency', async (index, transfer) => {
    const chain = connectTo();

    await transferWithRemark('0xwhy', { index, balance: '1', recipient: '5You' }, '5Me');

    expect(sentCall(chain)).toEqual(['utility.batch', [transfer, ['llm.remark', '0xwhy']]]);
  });
});
