/*
 * Tests of the connection: one for the whole app, with the chain's description remembered.
 * Run: yarn jest src/api/chain
 *
 * Polkadot.js is replaced by a function that counts how often it was asked to connect.
 */
import { ApiPromise } from '@polkadot/api';
import { getApi } from '../connection';

jest.mock('@polkadot/api', () => ({ WsProvider: jest.fn(), ApiPromise: { create: jest.fn() } }));

describe('getApi', () => {
  test('connects once and remembers the description of the chain', async () => {
    // Every read asks for the connection. Opening a new one each time would flood the node.
    ApiPromise.create.mockResolvedValue({
      genesisHash: '0xliberland',
      runtimeVersion: { specVersion: { toNumber: () => 30 } },
      runtimeMetadata: { toHex: () => '0xmetadata' },
    });

    const first = await getApi();
    const second = await getApi();

    expect(second).toBe(first);
    expect(ApiPromise.create).toHaveBeenCalledTimes(1);
    // The version is part of the key, so an upgrade of the chain is not read with an old description.
    expect(JSON.parse(localStorage.substrateApiMetadata)).toEqual({ '0xliberland-30': '0xmetadata' });
  });
});
