/*
 * Tests of remarks: what is written with a payment can be read back.
 * Run: yarn jest src/api/chain
 *
 * Only the connection is replaced. Encoding and compression are real.
 */
import { getApi } from '../connection';
import { decodeRemark, encodeRemark } from '../remarks';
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

const onChain = (hex) => ({ toHex: () => hex });

describe('a remark', () => {
  test('reads back the way it was written', async () => {
    connectTo();
    const remark = {
      category: 'Infrastructure', project: 'Most přes Dunaj', currency: 'LLD', amountInUSDAtDateOfPayment: 240,
    };

    const decoded = await decodeRemark(onChain(await encodeRemark(remark)));

    expect(decoded.toJSON()).toMatchObject(remark);
  });

  test('that is something else entirely cannot be read', async () => {
    // Anyone may write anything there. The caller has to know, so that it can show the raw bytes.
    connectTo();

    await expect(decodeRemark(onChain('0x0102'))).rejects.toBeTruthy();
  });
});
