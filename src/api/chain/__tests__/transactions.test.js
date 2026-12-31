/*
 * Tests of sending transactions: what the caller learns about success, failure and refusal.
 * Run: yarn jest src/api/chain
 *
 * The chain is replaced by fakeChain.js and the wallet by one that signs everything.
 */
import { getApi } from '../connection';
import { submitExtrinsic } from '../transactions';
import { createFakeChain } from './fakeChain';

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

const send = (chain) => submitExtrinsic(chain.api.tx.llm.remark('0x01'), '5Me', chain.api);

describe('submitExtrinsic', () => {
  test('is signed by the wallet of the person who sends it', async () => {
    // The app must never sign on its own. The signer has to come from the wallet extension.
    const chain = connectTo();

    await send(chain);

    expect(chain.sent[0].walletAddress).toBe('5Me');
    expect(chain.sent[0].options.signer).toBe('wallet');
  });

  test('returns the block once the transaction is in it', async () => {
    const result = await send(connectTo());

    expect(result.blockHash).toBe('0xblock');
    expect(result.events).toEqual(['event']);
  });

  test('fails when the person refuses to sign', async () => {
    await expect(send(connectTo({}, { refuse: true }))).rejects.toThrow('Cancelled');
  });

  test('fails when the call fails inside the block', async () => {
    // The transaction is in a block and the fee is paid, but nothing happened. Reporting success
    // here would tell people that a payment went through when it did not.
    const chain = connectTo({}, { dispatchError: { isModule: true, asModule: {} } });

    await expect(send(chain)).rejects.toMatchObject({ blockHash: '0xblock', errorData: { isError: true } });
  });
});
