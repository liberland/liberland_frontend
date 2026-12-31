/*
 * A small chain for the tests in this folder. It answers from a table and remembers what it was
 * asked and which transactions were signed.
 *
 * It is only as true as the answers a test gives it. Encoding of Liberland's own data types is real.
 */
// Installed together with @polkadot/api, which is a dependency.
// eslint-disable-next-line import/no-extraneous-dependencies
import { TypeRegistry } from '@polkadot/types';
import { BN } from '@polkadot/util';
import { CHAIN_TYPES } from '../chainTypes';

// ---- Values as the chain wraps them ----

export const some = (value) => ({
  isSome: true,
  isNone: false,
  value,
  hash: { toHex: () => '0xhash' },
  unwrap: () => value,
  unwrapOr: () => value,
  unwrapOrDefault: () => value,
  toJSON: () => (value?.toJSON ? value.toJSON() : value),
});

export const none = {
  isSome: false,
  isNone: true,
  unwrap: () => { throw new Error('there is nothing to unwrap'); },
  unwrapOr: (other) => other,
  unwrapOrDefault: () => undefined,
  toJSON: () => null,
};

/** A number with the methods of both BN and the chain's own numbers. */
export const number = (value) => new BN(value);

/** A value that only needs to be turned into plain JavaScript. */
export const plain = (value) => ({ toJSON: () => value, toHuman: () => value });

/** Key of a storage entry. */
export const key = (...args) => ({ args, toHuman: () => args.map(String) });

/** Text as it stands in an identity: `isRaw` with the bytes behind it. */
const text = (value) => {
  const bytes = new TextEncoder().encode(value);
  return { isRaw: true, asRaw: Object.assign(bytes, { toString: () => `0x${Buffer.from(bytes).toString('hex')}` }) };
};

/** An identity with a name. `additional` holds pairs [key, value]. */
export const identity = (name, additional = []) => some({
  info: {
    display: text(name),
    additional: additional.map(([field, value]) => [text(field), text(value)]),
  },
  judgements: [],
  toJSON: () => ({ info: { display: { raw: `0x${Buffer.from(name).toString('hex')}` } }, judgements: [] }),
});

// ---- Transactions ----

const isTransaction = (value) => value?.callName !== undefined;

/** Writes a transaction down as nested lists: ['utility.batchAll', [['llm.remark', '0x01']]]. */
export const describeCall = (value) => {
  if (isTransaction(value)) return [value.callName, ...value.args.map(describeCall)];
  return Array.isArray(value) ? value.map(describeCall) : value;
};

/** The hash of a call depends only on what the call says, as on the real chain. */
export const hashOf = (...call) => `hash of ${JSON.stringify(call)}`;

const createTransaction = (chain, callName, args) => {
  const [section, name] = callName.split('.');
  const transaction = {
    callName, args, section, method: name, length: 11,
  };
  const describe = () => describeCall(transaction);
  return Object.assign(transaction, {
    method: {
      callName,
      args,
      hash: hashOf(...describe()),
      encodedLength: 22,
      toHex: () => `bytes of ${callName}`,
    },
    paymentInfo: async () => ({ weight: `weight of ${callName}` }),
    signAndSend: async (walletAddress, options, onStatus) => {
      chain.sent.push({ walletAddress, options, call: describe() });
      if (chain.refuse) throw new Error('Cancelled');
      onStatus({ status: { isInBlock: false }, events: [] });
      onStatus({
        status: { isInBlock: true, asInBlock: '0xblock' }, events: ['event'], dispatchError: chain.dispatchError,
      });
    },
  });
};

// ---- The chain ----

/** `api.<area>.<name>` for any area and name, made by `create`. */
const anyPath = (create, target = {}) => new Proxy(target, {
  get: (_, area) => new Proxy({}, { get: (__, name) => create(`${String(area)}.${String(name)}`) }),
});

/**
 * @param storage answers by path: a value, or a function of the arguments. Lists of entries are
 *   under 'pallet.name.entries' and keys under 'pallet.name.keys'.
 * @param options `refuse` when the person does not sign, `dispatchError` when the call fails
 * @returns `{ api, asked, sent }`
 */
export const createFakeChain = (storage = {}, options = {}) => {
  const registry = new TypeRegistry();
  registry.register(CHAIN_TYPES);
  const chain = { asked: [], sent: [], ...options };

  const answer = (path, args) => {
    chain.asked.push(path);
    if (!(path in storage)) throw new Error(`The test has no answer for ${path}`);
    return typeof storage[path] === 'function' ? storage[path](...args) : storage[path];
  };
  const asList = (args) => (Array.isArray(args) ? args : [args]);
  const query = anyPath((path) => Object.assign(async (...args) => answer(path, args), {
    path,
    entries: async (...args) => answer(`${path}.entries`, args),
    keys: async (...args) => answer(`${path}.keys`, args),
    multi: async (list) => list.map((args) => answer(path, asList(args))),
  }));

  chain.api = {
    query,
    queryMulti: async (queries) => {
      // The real one never answers an empty list.
      if (queries.length === 0) throw new Error('queryMulti needs at least one query');
      return queries.map((item) => {
        const [{ path }, args = []] = asList(item);
        return answer(path, asList(args));
      });
    },
    derive: anyPath((path) => async (...args) => answer(`derive.${path}`, args)),
    call: anyPath((path) => async (...args) => answer(`call.${path}`, args)),
    // Also a function: it turns a call read from the chain into a transaction.
    tx: anyPath((path) => (...args) => createTransaction(chain, path, args), (call) => (
      createTransaction(chain, `${call.section}.${call.method}`, call.args)
    )),
    consts: storage.consts || {},
    createType: (type, value) => (
      type in CHAIN_TYPES ? registry.createType(type, value) : { type, value }
    ),
    registry: { findMetaError: () => ({ docs: ['Not enough money'], name: 'LowBalance', section: 'balances' }) },
  };
  return chain;
};

/** The only transaction that was sent, as nested lists. */
export const sentCall = (chain) => {
  if (chain.sent.length !== 1) throw new Error(`Expected one transaction, got ${chain.sent.length}`);
  return chain.sent[0].call;
};
