/*
 * Tests of contracts: reading their text and telling who has signed.
 * Run: yarn jest src/api/chain
 *
 * The chain is replaced by fakeChain.js and the wallet by one that signs everything.
 * Compression is real.
 */
import { getApi } from '../connection';
import { createContract, getAllContracts, getSingleContract } from '../contracts';
import {
  createFakeChain, key, none, sentCall, some,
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

const contractWith = (data) => some({
  data, creator: '5Ada', deposit: 1, parties: { toJSON: () => ['5Ada', '5Bob'] },
});
const signature = (address, isTrue) => [key(1, address), { isTrue }];
const SIGNATURES = {
  'contractsRegistry.judgesSignatures.entries': [signature('5Judge', true)],
  'contractsRegistry.partiesSignatures.entries': [signature('5Ada', true), signature('5Bob', false)],
};

describe('a contract', () => {
  test('reads back the way it was written', async () => {
    const TEXT = 'Smlouva o pronájmu lodě';
    const writing = connectTo();
    await createContract(TEXT, ['5Ada', '5Bob'], '5Ada');
    const [, stored] = sentCall(writing);

    connectTo({ ...SIGNATURES, 'contractsRegistry.contracts': contractWith(stored) });

    expect((await getSingleContract(1)).data).toBe(TEXT);
  });

  test('that was stored without compression is shown as it is', async () => {
    connectTo({ ...SIGNATURES, 'contractsRegistry.contracts': contractWith(new TextEncoder().encode('Plain text')) });

    expect((await getSingleContract(1)).data).toBe('Plain text');
  });

  test('that does not exist has no text', async () => {
    connectTo({ ...SIGNATURES, 'contractsRegistry.contracts': none });

    expect((await getSingleContract(1)).data).toBeNull();
  });

  test('counts only real signatures', async () => {
    // Someone who took their signature back stays on the chain with "false".
    connectTo({ ...SIGNATURES, 'contractsRegistry.contracts.entries': [[key(1), contractWith('0x')]] });

    const [contract] = await getAllContracts();

    expect(contract.parties).toEqual(['5Ada', '5Bob']);
    expect(contract.partiesSignaturesList).toEqual(['5Ada']);
    expect(contract.judgesSignaturesList).toEqual(['5Judge']);
  });
});
