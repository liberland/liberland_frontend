/**
 * Calls the chain will run at a later block, and the texts (preimages) of long calls.
 *
 * A long call is not kept in the plan or in a referendum. Only its hash and length are, and the
 * call itself is stored once as a "preimage" under them.
 */
import { getApi } from './connection';

// Preimages above this size (in bytes) are not downloaded with the list. They can be a whole new
// version of the chain with several megabytes.
const MAX_PREIMAGE_BYTES = 10240;

// ---- Preimages ----

/** Finds the length of a preimage by its hash. Goes through all of them, so it is slow. */
const fetchPreimageLen = async (hash) => {
  const api = await getApi();
  const keys = await api.query.preimage.preimageFor.keys();
  const key = keys.find((keyElement) => keyElement.args[0][0].eq(hash));
  return key?.args[0][1];
};

/** The raw preimage, wrapped in an Option. Without a length, the length is looked up first. */
export const fetchPreimage = async (hash, len) => {
  const api = await getApi();
  const length = len || await fetchPreimageLen(hash);
  return api.query.preimage.preimageFor([hash, length]);
};

/** Turns the bytes of a call into a readable call. */
export const decodeCall = async (bytes) => {
  const api = await getApi();
  return api.createType('Call', bytes);
};

/** The call stored under a hash, or null if nobody has stored it. */
export const getPreImage = async (preimageId, len) => {
  const api = await getApi();
  const preimageRaw = await api.query.preimage.preimageFor([preimageId, len]);
  const preimage = preimageRaw.isSome ? await api.createType('Call', preimageRaw.unwrap()) : null;
  return preimage;
};

// ---- The plan ----

/** Who planned a call: 'congress', 'democracy' (a referendum) or null for anything else. */
const getSectionType = (origin) => {
  if (origin?.isSystem && origin.asSystem.isSigned) {
    return 'congress';
  }
  if ((origin?.isSystem && origin.asSystem.isRoot) || (origin?.isDemocracy && origin.asDemocracy.isReferendum)) {
    return 'democracy';
  }
  return null;
};

/** Every planned call with its block and its position in that block. */
const readAgenda = async (api) => {
  const agenda = await api.query.scheduler.agenda.entries();
  return agenda.flatMap(([key, calls]) => calls
    .map((call, idx) => ({ blockNumber: key.args[0], idx, call }))
    // A cancelled call leaves an empty place, so that the positions of the others do not change.
    .filter((item) => item.call.isSome)
    .map((item) => {
      const call = item.call.unwrap();
      return { ...item, call, sectionType: getSectionType(call.origin) };
    }));
};

/** Adds the call to each item that only carries a hash. Those too large to download are marked. */
const addPreimages = async (api, items) => {
  const isTooLarge = (item) => item.call.call.asLookup.len > MAX_PREIMAGE_BYTES;
  const large = items.filter(isTooLarge);
  const small = items.filter((item) => !isTooLarge(item));

  const preimages = await api.query.preimage.preimageFor.multi(
    small.map(({ call: { call } }) => [call.asLookup.hash_, call.asLookup.len]),
  );
  return [
    // The screens offer a button that downloads these one by one.
    ...large.map((item) => ({ ...item, preimage: null, needCallPreImage: true })),
    ...small.map((item, index) => ({
      ...item,
      preimage: preimages[index].isSome ? api.createType('Call', preimages[index].unwrap()) : null,
    })),
  ];
};

/**
 * Calls planned for later blocks.
 *
 * Repeated calls are left out: referendum results, which this list is for, run only once.
 *
 * @returns list of `{ blockNumber, idx, call, sectionType }` and the decoded call: in `preimage` for
 *   calls stored by hash (with `needCallPreImage` if it was too large), in `proposal` for short ones
 */
export const getScheduledCalls = async () => {
  const api = await getApi();
  const oneTimeItems = (await readAgenda(api)).filter((item) => item.call.maybePeriodic.isNone);

  const storedByHash = await addPreimages(api, oneTimeItems.filter((item) => item.call.call.isLookup));
  const storedInline = oneTimeItems
    .filter((item) => item.call.call.isInline)
    .map((item) => ({ ...item, proposal: api.createType('Call', item.call.call.asInline) }));
  return [...storedByHash, ...storedInline];
};
