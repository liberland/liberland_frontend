/**
 * The company registry. A company is first requested by its owner and then registered by the office.
 *
 * Company data is stored compressed, in the `CompanyData` shape from chainTypes.js.
 */
import pako from 'pako';
import { u8aToHex } from '@polkadot/util';
import { blockchainDataToFormObject } from '../../utils/nodeRpcCall';
import { decodeAndFilter } from '../../utils/identityParser';
import { getApi } from './connection';
import { getIdentity } from './identity';
import { submitExtrinsic } from './transactions';

// The chain can hold several registries. The app uses only this one.
const REGISTRY_ID = 0;

const decodeCompanyData = (api, compressed) => api.createType('CompanyData', pako.inflate(compressed));

const encodeCompanyData = (api, companyData) => (
  u8aToHex(pako.deflate(api.createType('CompanyData', companyData).toU8a()))
);

// ---- Read registered companies ----

/**
 * Turns a registry record into the shape the company form and lists use.
 *
 * A record that cannot be decoded gives null, so that one broken company does not hide the others.
 */
const convertCompanyValue = (api, id, companyValue) => {
  try {
    let companyData;
    if (companyValue.isNone) companyData = { unregister: true };
    else {
      const record = companyValue.isSome ? companyValue.unwrap() : companyValue;
      companyData = decodeCompanyData(api, record.data);
    }
    return { ...blockchainDataToFormObject(companyData), id };
  } catch (err) {
    // eslint-disable-next-line no-console
    console.log(err);
    return null;
  }
};

/** All registered companies. */
export const getOfficialRegistryEntries = async () => {
  const api = await getApi();
  const registrations = await api.query.companyRegistry.registries.entries(REGISTRY_ID);
  return registrations
    .map(([key, companyValue]) => convertCompanyValue(api, key.toHuman()[1], companyValue))
    .filter(Boolean);
};

/** Registered companies with the given numbers. */
export const getCompaniesByIds = async (ids) => {
  const api = await getApi();
  const queries = ids.map((id) => [api.query.companyRegistry.registries, [REGISTRY_ID, id]]);
  const resolved = await api.queryMulti(queries);
  return resolved.map((r, i) => convertCompanyValue(api, ids[i], r)).filter(Boolean);
};

// ---- Read one company for the office ----

/** Address and published name of the person who owns a company. */
const getCompanyOwnerIdentity = async (api, entity_id) => {
  const owner = await api.query.companyRegistry.entityOwner(entity_id);
  const identity = await getIdentity(owner.toString());
  const { info } = identity?.isSome ? identity.unwrap() : {};
  const { display, legal, email } = info ? decodeAndFilter(info, ['display', 'legal', 'email']) : {};
  return {
    address: owner,
    display,
    legal,
    email,
  };
};

const describeCompany = async (api, entity_id, record) => {
  const owner = await getCompanyOwnerIdentity(api, entity_id);
  return {
    hash: record.data.hash,
    editableByRegistrar: record.editableByRegistrar,
    owner,
    data: decodeCompanyData(api, record.data),
  };
};

/**
 * The pending request of one company.
 *
 * @returns null if there is no request, `{ unregister: true }` if the owner asks to be removed,
 *   otherwise the requested data
 */
export const getCompanyRequest = async (entity_id) => {
  try {
    const api = await getApi();
    // Two layers: is there a request, and does it carry data? A request without data means "remove me".
    const maybeRequest = await api.query.companyRegistry.requests(REGISTRY_ID, entity_id);
    if (maybeRequest.isNone) return null;
    const optRequest = maybeRequest.unwrap();
    if (optRequest.isNone) return { unregister: true };

    return await describeCompany(api, entity_id, optRequest.unwrap());
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(e);
    throw e;
  }
};

/** The registered data of one company, or null if it is not registered. */
export const getCompanyRegistration = async (entity_id) => {
  try {
    const api = await getApi();
    const maybeRegistration = await api.query.companyRegistry.registries(REGISTRY_ID, entity_id);
    if (maybeRegistration.isNone) return null;

    return await describeCompany(api, entity_id, maybeRegistration.unwrap());
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(e);
    throw e;
  }
};

// ---- Read the companies of one person ----

/**
 * One request or registration of the person, ready for the form.
 *
 * @returns null if there is nothing, `{ invalid: true, id }` if the record cannot be decoded; the
 *   owner still sees it that way and can replace it
 */
const readOwnCompany = (api, record, id) => {
  if (record.isNone) return null;

  let companyData;
  try {
    const content = record.unwrap();
    if (content.isNone) companyData = { unregister: true };
    else {
      // A request has a second layer to take off, a registration does not.
      const company = content.isSome ? content.unwrap() : content;
      companyData = decodeCompanyData(api, company.data);
      companyData.set('registryAllowedToEdit', company.editableByRegistrar);
    }
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('Invalid company data', e);
    return { invalid: true, id };
  }

  // FIXME this is component-specific logic, the chain layer shouldn't do this
  return { ...blockchainDataToFormObject(companyData), id };
};

/**
 * Everything one person owns in the registries.
 *
 * Only companies are read. Land, assets and other are always empty; the screens expect the keys.
 */
export const getOfficialUserRegistryEntries = async (walletAddress) => {
  const api = await getApi();
  const ownerEntities = await api.query.companyRegistry.ownerEntities.entries(walletAddress);
  const companyIds = ownerEntities.map(([key]) => key.toHuman()[1]);

  let records = [];
  // Skip queryMulti if no companies, otherwise errors out
  if (companyIds.length !== 0) {
    records = await api.queryMulti([
      ...companyIds.map((id) => [api.query.companyRegistry.requests, [REGISTRY_ID, id]]),
      ...companyIds.map((id) => [api.query.companyRegistry.registries, [REGISTRY_ID, id]]),
    ]);
  }
  const readRecords = (part) => part
    .map((record, index) => readOwnCompany(api, record, companyIds[index]))
    .filter(Boolean);

  return {
    companies: {
      requested: readRecords(records.slice(0, companyIds.length)),
      registered: readRecords(records.slice(companyIds.length)),
    },
    land: {
      physical: [],
      metaverse: [],
    },
    assets: [],
    other: [],
  };
};

// ---- Read all requests for the office ----

/** Owner of every company, as `{ companyId: walletAddress }`. */
const getCompanyOwnershipMap = async (api) => {
  const ownership = await api.query.companyRegistry.ownerEntities.entries();
  const ownedList = ownership.map(([key]) => key.toHuman());
  return ownedList.reduce((acc, [walletAddress, companyId]) => {
    acc[companyId] = walletAddress;
    return acc;
  }, {});
};

/** The requested data, or undefined if the request carries none or it cannot be decoded. */
const readRequestedData = (api, maybeRequest) => {
  const compressed = maybeRequest.unwrapOrDefault(null)?.unwrapOrDefault(null)?.data;
  if (!compressed) return undefined;
  try {
    return decodeCompanyData(api, compressed);
  } catch {
    return undefined;
  }
};

/** Every pending request with its owner, the queue of the Company Registry office. */
export const fetchCompanyRequests = async () => {
  const api = await getApi();
  const ownership = await getCompanyOwnershipMap(api);
  const requests = await api.query.companyRegistry.requests.entries();
  return requests.map(([key, maybeRequest]) => {
    const [registryId, companyId] = key.toHuman();
    return {
      indexes: [registryId, companyId],
      owner: ownership[companyId],
      data: readRequestedData(api, maybeRequest),
    };
  });
};

// ---- What an owner can do ----

/**
 * Asks for a new company.
 *
 * @param registryAllowedToEdit whether the office may correct the data later
 */
export const requestCompanyRegistration = async (companyData, registryAllowedToEdit, walletAddress) => {
  const api = await getApi();
  const data = encodeCompanyData(api, companyData);
  const extrinsic = api.tx.companyRegistry.requestEntity(REGISTRY_ID, data, !!registryAllowedToEdit);
  return submitExtrinsic(extrinsic, walletAddress, api);
};

/** Asks for a change of an existing company. */
export const requestEditCompanyRegistration = async (companyData, companyId, walletAddress, registryAllowedToEdit) => {
  const api = await getApi();
  const data = encodeCompanyData(api, companyData);
  const extrinsic = api.tx.companyRegistry.requestRegistration(
    REGISTRY_ID,
    companyId,
    data,
    !!registryAllowedToEdit,
  );
  return submitExtrinsic(extrinsic, walletAddress, api);
};

/** Asks for the removal of a company. */
export const requestUnregisterCompanyRegistration = async (companyId, walletAddress) => {
  const api = await getApi();
  const extrinsic = api.tx.companyRegistry.requestEntityUnregister(REGISTRY_ID, companyId);
  return submitExtrinsic(extrinsic, walletAddress, api);
};

/** Takes back a request the office has not decided yet. */
export const cancelCompanyRequest = async (companyId, walletAddress) => {
  const api = await getApi();
  const extrinsic = api.tx.companyRegistry.cancelRequest(REGISTRY_ID, companyId);
  return submitExtrinsic(extrinsic, walletAddress, api);
};

// ---- What the office can do ----

/** Runs a registry call in the name of the office. The person who signs must be its clerk. */
const submitAsOffice = async (api, registryCall, walletAddress) => (
  submitExtrinsic(api.tx.companyRegistryOffice.execute(registryCall), walletAddress, api)
);

/**
 * Approves a request.
 *
 * @param hash fingerprint of the data that was checked, so that a later edit is not approved
 */
export const registerCompany = async ({ entity_id, hash, walletAddress }) => {
  const api = await getApi();
  const registerCall = api.tx.companyRegistry.registerEntity(REGISTRY_ID, entity_id, hash);
  return submitAsOffice(api, registerCall, walletAddress);
};

/**
 * Removes a company from the registry.
 *
 * @param isSoft passed to the chain as it is; the app does not interpret it
 */
export const unregisterCompany = async (companyId, isSoft, walletAddress) => {
  const api = await getApi();
  const unregisterCall = api.tx.companyRegistry.unregister(REGISTRY_ID, companyId, isSoft);
  return submitAsOffice(api, unregisterCall, walletAddress);
};

/** Replaces the data of a registered company without a request from the owner. */
export const setRegisteredCompanyData = async (companyId, companyData, walletAddress) => {
  const api = await getApi();
  const data = encodeCompanyData(api, companyData);
  const setDataCall = api.tx.companyRegistry.setRegisteredEntity(REGISTRY_ID, companyId, data);
  return submitAsOffice(api, setDataCall, walletAddress);
};
