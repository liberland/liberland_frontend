/*
 * Tests that everything the app imports from the chain layer is really there.
 * Run: yarn jest src/api
 *
 * Polkadot.js is replaced, because it would connect to the chain as soon as it is loaded.
 */
import fs from 'fs';
import path from 'path';
import * as chainLayer from '../nodeRpcCall';

jest.mock('@polkadot/api', () => ({ WsProvider: jest.fn(), ApiPromise: { create: jest.fn() } }));
jest.mock('@polkadot/extension-dapp', () => ({ web3FromAddress: jest.fn() }));

const SRC = path.resolve(__dirname, '../..');

const listSources = (folder) => fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
  const full = path.join(folder, entry.name);
  if (entry.isDirectory()) return entry.name === '__tests__' ? [] : listSources(full);
  return entry.name.endsWith('.js') ? [full] : [];
});

/** Names in `import { a, b as c } from '…/api/nodeRpcCall'`. The file of that name in utils is another one. */
const importedNames = (source) => [
  ...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*'[^']*\/nodeRpcCall'/g),
].filter(([statement]) => !statement.includes('utils/nodeRpcCall'))
  .flatMap(([, names]) => names.split(','))
  .map((name) => name.trim().split(/\s+as\s+/)[0])
  .filter(Boolean);

describe('nodeRpcCall', () => {
  test('offers every function the app imports from it', () => {
    // A missing name is only a warning in the build. The page then crashes when somebody opens it.
    const wanted = new Set(listSources(SRC).flatMap((file) => importedNames(fs.readFileSync(file, 'utf8'))));

    const missing = [...wanted].filter((name) => typeof chainLayer[name] !== 'function');

    expect(wanted.size).toBeGreaterThan(100);
    expect(missing).toEqual([]);
  });
});
