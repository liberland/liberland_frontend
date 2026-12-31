/**
 * Who is who: the identity a person publishes on the chain and the office's confirmation of it.
 */
import { BN_ZERO } from '@polkadot/util';
import { USER_ROLES, userRolesHelper } from '../../utils/userRolesHelper';
import { parseDollars, parseMerits } from '../../utils/walletHelpers';
import identityJudgementEnums from '../../constants/identityJudgementEnums';
import { decodeAndFilter } from '../../utils/identityParser';
import { getApi } from './connection';
import { submitExtrinsic } from './transactions';

// The chain stores each identity field in at most 32 bytes. Bytes, not letters: "ž" takes two.
const IDENTITY_FIELD_BYTES = 32;

// The chain makes a block every 6 seconds.
const BLOCK_TIME_MS = 6000;

// Fields whose full text is also saved in pieces when it does not fit into 32 bytes.
const LONG_FIELDS = ['legal', 'web', 'display', 'email', 'description', 'image'];

// ---- Read identities ----

/** The raw identity of one address, as the chain returns it. */
export const getIdentity = async (address) => {
  try {
    const api = await getApi();
    const identity = await api.query.identity.identityOf(address);
    return identity;
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(e);
    throw e;
  }
};

/** Identities of several addresses, as `[{ address, identity }]` with null for those who have none. */
export const getIdentities = async (addresses) => {
  const api = await getApi();
  const raw = await api.query.identity.identityOf.multi(addresses);
  return raw.map((identity, idx) => ({
    address: addresses[idx],
    identity: identity.isSome ? identity.unwrap().info : null,
  }));
};

/** Names of several addresses, as `{ address: { identity: { name, legal } } }`. */
export const getIdentitiesNames = async (addresses) => {
  const identities = await getIdentities(addresses);
  return identities.reduce((names, { address, identity }) => {
    const decoded = identity ? decodeAndFilter(identity, ['display', 'legal']) : undefined;
    names[address] = { identity: { name: decoded?.display, legal: decoded?.legal } };
    return names;
  }, {});
};

/** Profiles of several addresses, in the same order, for the lists of members and candidates. */
export const getProfiles = async (addresses) => {
  const api = await getApi();
  // queryMulti fails on an empty list.
  if (addresses.length === 0) return [];

  const identities = await api.queryMulti(
    addresses.map((address) => [api.query.identity.identityOf, address]),
  );
  return addresses.map((address, index) => {
    const identity = identities[index].isSome ? identities[index].unwrap() : null;
    const decoded = identity
      ? decodeAndFilter(identity.info, ['display', 'web', 'legal', 'description', 'image'])
      : undefined;
    return {
      name: decoded?.display,
      legal: decoded?.legal,
      website: decoded?.web,
      image: decoded?.image,
      description: decoded?.description,
      identityData: identity ? identity.toJSON() : null,
      rawIdentity: address.toString(),
    };
  });
};

/** Identities nobody has judged yet, the queue of the Identity Office. */
export const fetchPendingIdentities = async () => {
  const api = await getApi();
  const raw = await api.query.identity.identityOf.entries();
  const processed = raw.map((rawEntry) => ({
    address: rawEntry[0].toHuman()[0],
    data: rawEntry[1].toJSON(),
  }));
  return processed.filter((entity) => entity.data.judgements.length === 0);
};

/**
 * The role of a person when they sign in, as `{ role: name }`, or null if the chain could not be read.
 *
 * Only the first additional field is looked at. `buildAdditionals` writes the role there, but a
 * citizen as "citizen", while `USER_ROLES` knows only "Citizen". A citizen therefore comes back as
 * `non_citizen`.
 */
export const getUserRoleRpc = async (walletAddress) => {
  try {
    const api = await getApi();
    const identityResult = await api.query.identity.identityOf(walletAddress);
    const userRoleObject = identityResult?.toHuman()?.info.additional[0];
    if (userRoleObject && (USER_ROLES.includes(userRoleObject[0]?.Raw) && userRoleObject[1]?.Raw === '1')) {
      return userRolesHelper.assignJsIdentity(userRoleObject[0].Raw);
    }
    return { non_citizen: 'non_citizen' };
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('error', e);
  }
  return null;
};

/** Number of citizens. */
export const getCitizenCount = async () => {
  try {
    const api = await getApi();
    const count = await api.query.llm.citizens();
    return count.toNumber();
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(e);
    throw e;
  }
};

// ---- Publish an identity ----

/** Cuts a long text into 32-byte pieces, each saved under the same key. The reader joins them again. */
const splitLongField = (text, key) => {
  const pieces = [];
  const buffer = Buffer.from(text, 'utf-8');
  for (let i = 0; i < buffer.length; i += IDENTITY_FIELD_BYTES) {
    pieces.push([
      { Raw: key },
      { Raw: buffer.slice(i, i + IDENTITY_FIELD_BYTES).toString('utf-8') },
    ]);
  }
  return pieces;
};

/**
 * Marks a citizen, with the block number at which they become eligible to vote.
 *
 * The chain knows time only as block numbers, so the date is converted. The number is written as
 * four bytes, the lowest first, which is how the chain reads it. A date in the past before the
 * first block becomes 0.
 */
const buildCitizenFields = (blockNumber, eligibleOn) => {
  if (!eligibleOn) return [];

  const blocksUntilEligible = (eligibleOn.getTime() - Date.now()) / BLOCK_TIME_MS;
  const eligibleOnBlock = Math.ceil(Math.max(blockNumber + blocksUntilEligible, 0));
  const eligibleOnBytes = new ArrayBuffer(4);
  new DataView(eligibleOnBytes).setUint32(0, eligibleOnBlock, true);

  return [
    [{ Raw: 'citizen' }, { Raw: '1' }],
    [{ Raw: 'eligible_on' }, { Raw: [...new Uint8Array(eligibleOnBytes)] }],
  ];
};

/** The role fields. A citizen is an e-resident too. */
const buildRoleFields = (values, blockNumber) => {
  const eResident = [{ Raw: 'eresident' }, { Raw: '1' }];
  switch (values.onChainIdentity) {
    case 'citizen': return [...buildCitizenFields(blockNumber, values.eligible_on), eResident];
    case 'eresident': return [eResident];
    case 'company': return [[{ Raw: 'company' }, { Raw: '1' }]];
    default: return [];
  }
};

/** Everything that has no field of its own on the chain: first the role, then the long texts. */
const buildAdditionals = (values, blockNumber) => {
  const longTexts = LONG_FIELDS
    .filter((field) => values[field] && Buffer.from(values[field], 'utf-8').length > IDENTITY_FIELD_BYTES)
    .flatMap((field) => splitLongField(values[field], field));
  return [...buildRoleFields(values, blockNumber), ...longTexts];
};

/**
 * The first 32 bytes of a text in the form the chain expects, or null when there is no text.
 *
 * A cut in the middle of a letter such as "ž" leaves a replacement mark, which takes three bytes.
 * The text can then be longer than 32 bytes again, and Polkadot.js refuses it with an error.
 */
const asIdentityField = (text) => {
  if (!text) return null;
  const firstBytes = Buffer.from(text, 'utf-8').slice(0, IDENTITY_FIELD_BYTES);
  return { Raw: firstBytes.toString('utf-8') };
};

/**
 * Publishes a person's identity.
 *
 * @param values the form: texts, `onChainIdentity` (the role) and `eligible_on` (a Date)
 */
export const setIdentity = async (values, walletAddress) => {
  const api = await getApi();
  const blockNumber = await api.derive.chain.bestNumber();
  const info = {
    additional: buildAdditionals(values, blockNumber.toNumber()),
    display: asIdentityField(values.display),
    legal: asIdentityField(values.legal),
    web: asIdentityField(values.web),
    email: asIdentityField(values.email),
    // The chain requires these two as well. The app does not ask for them.
    riot: null,
    twitter: null,
    image: asIdentityField(values.image),
  };

  return submitExtrinsic(api.tx.identity.setIdentity(info), walletAddress, api);
};

// ---- Judge an identity ----

/**
 * The Identity Office confirms (or refuses) an identity and may send the person their first LLD and
 * LLM with it. `batchAll` makes it all happen or none of it.
 *
 * @param hash fingerprint of the identity that was checked, so that a later edit is not approved
 * @param merits LLM as typed in the form; it goes to the person's politipool
 * @param dollars LLD as typed in the form
 */
export const provideJudgementAndAssets = async ({
  address, hash, walletAddress, merits, dollars, judgementType = identityJudgementEnums.KNOWNGOOD,
}) => {
  const parsedMerits = parseMerits(merits);
  const parsedDollars = parseDollars(dollars);
  const api = await getApi();

  const judgement = api.createType('IdentityJudgement', judgementType);
  const calls = [api.tx.identity.provideJudgement(0, address, judgement, hash)];
  if (parsedDollars?.gt(BN_ZERO)) {
    calls.push(api.tx.balances.transfer(address, parsedDollars.toString()));
  }
  if (parsedMerits?.gt(BN_ZERO)) {
    calls.push(api.tx.llm.sendLlmToPolitipool(address, parsedMerits.toString()));
  }

  // The office acts, not the clerk who signs, so each call runs in the office's name.
  const officeCalls = calls.map((call) => api.tx.identityOffice.execute(call));
  return submitExtrinsic(api.tx.utility.batchAll(officeCalls), walletAddress, api);
};
