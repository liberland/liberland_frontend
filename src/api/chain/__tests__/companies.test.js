/*
 * Tests of the company registry: requests, damaged records and what the office signs.
 * Run: yarn jest src/api/chain
 *
 * The chain is replaced by fakeChain.js and the wallet by one that signs everything.
 * Encoding and compression of company data are real.
 */
import pako from 'pako';
import { hexToU8a, u8aToHex } from '@polkadot/util';
import {
  fetchCompanyRequests, getCompanyRegistration, getCompanyRequest, getOfficialRegistryEntries,
  getOfficialUserRegistryEntries, registerCompany, requestCompanyRegistration,
} from '../companies';
import { getApi } from '../connection';
import {
  createFakeChain, identity, key, none, plain, sentCall, some,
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

/** A company as it is stored: compressed, with a flag. */
const company = (name) => {
  const { api } = createFakeChain();
  const compressed = pako.deflate(api.createType('CompanyData', { name }).toU8a());
  // On the chain the bytes know their own hash.
  return { data: Object.assign(compressed, { hash: '0xdata' }), editableByRegistrar: plain(true) };
};
const DAMAGED = { data: new Uint8Array([1, 2]) };
const nameOf = ({ staticFields }) => staticFields.find((field) => field.key === 'name').display;

describe('the list of registered companies', () => {
  test('skips a damaged record and keeps the others', async () => {
    // Anyone can write a broken record. It must not take down the whole registry.
    connectTo({
      'companyRegistry.registries.entries': [
        [key(0, 11), some(DAMAGED)],
        [key(0, 12), some(company('Vltava s.r.o.'))],
      ],
    });

    const companies = await getOfficialRegistryEntries();

    expect(companies.map((entry) => [entry.id, nameOf(entry)])).toEqual([['12', 'Vltava s.r.o.']]);
  });
});

describe('getCompanyRequest', () => {
  test.each([
    ['nothing when there is no request', none, null],
    // The request exists but carries no data. That is how an owner asks to be removed.
    ['a removal when the request is empty', some(none), { unregister: true }],
  ])('returns %s', async (_, request, expected) => {
    connectTo({ 'companyRegistry.requests': request });

    expect(await getCompanyRequest(11)).toEqual(expected);
  });

  test('returns the data with its owner', async () => {
    connectTo({
      'companyRegistry.requests': some(some(company('Vltava s.r.o.'))),
      'companyRegistry.entityOwner': '5Owner',
      'identity.identityOf': identity('Ada'),
    });

    const request = await getCompanyRequest(11);

    expect(request.data.toJSON().name).toBe('Vltava s.r.o.');
    expect(request.hash).toBe('0xdata');
    expect(request.owner).toMatchObject({ address: '5Owner', display: 'Ada' });
  });
});

describe('getCompanyRegistration', () => {
  test('is null for a company that is not registered', async () => {
    connectTo({ 'companyRegistry.registries': none });

    expect(await getCompanyRegistration(11)).toBeNull();
  });
});

describe("a person's companies", () => {
  test('are empty for someone who owns none', async () => {
    // The chain never answers an empty question, so nothing may be asked here.
    connectTo({ 'companyRegistry.ownerEntities.entries': [] });

    const { companies } = await getOfficialUserRegistryEntries('5Me');

    expect(companies).toEqual({ requested: [], registered: [] });
  });

  test('tell requests from registrations and keep the right number with each', async () => {
    const byId = (answers) => (registry, id) => answers[id];
    connectTo({
      'companyRegistry.ownerEntities.entries': [[key('5Me', 11), 1], [key('5Me', 12), 1]],
      'companyRegistry.requests': byId({ 11: none, 12: some(some(company('Requested'))) }),
      'companyRegistry.registries': byId({ 11: some(company('Registered')), 12: some(DAMAGED) }),
    });

    const { companies } = await getOfficialUserRegistryEntries('5Me');

    expect(companies.requested.map((entry) => [entry.id, nameOf(entry)])).toEqual([['12', 'Requested']]);
    expect(companies.registered[0].id).toBe('11');
    expect(nameOf(companies.registered[0])).toBe('Registered');
    // The owner still sees a damaged company, so that they can send its data again.
    expect(companies.registered[1]).toEqual({ invalid: true, id: '12' });
  });
});

describe('fetchCompanyRequests', () => {
  test('gives each request its owner, and no data when they are damaged', async () => {
    connectTo({
      'companyRegistry.ownerEntities.entries': [[key('5Ada', 11), 1], [key('5Bob', 12), 1]],
      'companyRegistry.requests.entries': [
        [key(0, 12), some(some(company('Good')))],
        [key(0, 11), some(some(DAMAGED))],
      ],
    });

    const requests = await fetchCompanyRequests();

    expect(requests.map(({ owner, data }) => [owner, data?.toJSON().name])).toEqual([
      ['5Bob', 'Good'], ['5Ada', undefined],
    ]);
  });
});

describe('a request for a company', () => {
  test('carries data that can be read back', async () => {
    const chain = connectTo();

    await requestCompanyRegistration({ name: 'Žižkov a synové' }, undefined, '5Me');

    const [callName, registry, data, mayEdit] = sentCall(chain);
    expect([callName, registry, mayEdit]).toEqual(['companyRegistry.requestEntity', 0, false]);
    const decoded = chain.api.createType('CompanyData', pako.inflate(hexToU8a(data)));
    expect(decoded.toJSON().name).toBe('Žižkov a synové');
  });
});

describe('registerCompany', () => {
  test('approves exactly the data the clerk has seen, in the name of the office', async () => {
    // Without the hash an owner could change the data between the check and the approval.
    const chain = connectTo();

    await registerCompany({ entity_id: 11, hash: u8aToHex(new Uint8Array([7])), walletAddress: '5Clerk' });

    expect(sentCall(chain)).toEqual([
      'companyRegistryOffice.execute', ['companyRegistry.registerEntity', 0, 11, '0x07'],
    ]);
  });
});
