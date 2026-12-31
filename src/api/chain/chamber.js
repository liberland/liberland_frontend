/**
 * What Congress and the Senate have in common.
 *
 * Both chambers run on the same part of the chain (the "collective" pallet), once under the name
 * `council` and once under `senate`. Everything here takes the chamber as its first argument.
 */
import { getApi } from './connection';
import { submitExtrinsic } from './transactions';

export const CONGRESS = 'council';
export const SENATE = 'senate';

// ---- Propose ----

/** How many ayes a motion needs: more than half of the members, whether they vote or not. */
export const majorityThreshold = async (chamber) => {
  const api = await getApi();
  const members = await api.query[chamber].members();
  return Math.trunc(members.length / 2) + 1;
};

/**
 * Builds a motion together with its author's aye.
 *
 * The vote needs the number of the motion, which the chain assigns only when it is proposed. The
 * next free number is used as a guess. If another motion gets it first, the vote fails.
 *
 * @returns {Promise<[propose, voteAye]>}
 */
export const buildMotion = async (chamber, threshold, call) => {
  const api = await getApi();
  const propose = api.tx[chamber].propose(threshold, call, call.length);
  const nextMotionIndex = await api.query[chamber].proposalCount();
  const voteAye = api.tx[chamber].vote(call.method.hash, nextMotionIndex, true);
  return [propose, voteAye];
};

/** Proposes a motion and votes aye for it, all in one transaction. */
export const proposeMotion = async (chamber, threshold, call, walletAddress) => {
  const api = await getApi();
  const [propose, voteAye] = await buildMotion(chamber, threshold, call);

  // With a threshold of one the chain runs the call at once. There is no motion left to vote on.
  if (threshold === 1) {
    return submitExtrinsic(propose, walletAddress, api);
  }
  return submitExtrinsic(api.tx.utility.batchAll([propose, voteAye]), walletAddress, api);
};

// ---- Vote and close ----

/** Votes on a motion. `vote` is true for aye and false for nay. */
export const voteOnMotion = async (chamber, walletAddress, motionHash, index, vote) => {
  const api = await getApi();
  return submitExtrinsic(api.tx[chamber].vote(motionHash, index, vote), walletAddress, api);
};

/**
 * Ends the vote on a decided motion. If it passed, the chain runs its call.
 *
 * Whoever closes it must say how demanding the call is (weight and length), so both are measured
 * first.
 */
export const closeMotion = async (chamber, motionHash, index, walletAddress) => {
  const api = await getApi();
  const call = (await api.query[chamber].proposalOf(motionHash)).unwrap();
  const { weight } = await api.tx(call).paymentInfo(walletAddress);
  return submitExtrinsic(
    api.tx[chamber].close(motionHash, index, weight, call.toU8a().length),
    walletAddress,
    api,
  );
};

// ---- Read ----

/** Addresses of everyone who has voted, ayes first, or null if the vote is not open. */
const listVoters = (voting) => {
  if (!voting.isSome) return null;
  const { ayes, nays } = voting.unwrap();
  return [...ayes, ...nays].map((address) => address.toString());
};

/**
 * Open motions of a chamber, in the order the chain stores them.
 *
 * @returns list of `{ proposal, proposalOf, voting, votes, membersCount }`, where `proposal` is the
 *   hash and `proposalOf` the proposed call, still wrapped in an Option
 */
export const readMotions = async (chamber) => {
  const api = await getApi();
  const motionHashes = await api.query[chamber].proposals();

  return Promise.all(motionHashes.map(async (proposal) => {
    const [proposalOf, voting, members] = await api.queryMulti([
      [api.query[chamber].proposalOf, proposal],
      [api.query[chamber].voting, proposal],
      [api.query[chamber].members],
    ]);
    return {
      proposal,
      proposalOf,
      voting,
      votes: listVoters(voting),
      membersCount: members.length,
    };
  }));
};
