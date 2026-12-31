/**
 * Referenda: what is being voted on, the person's vote and the delegation of it.
 *
 * Proposing a referendum is in referendumProposals.js.
 */
import * as centralizedBackend from '../backend';
import { getApi } from './connection';
import { submitExtrinsic } from './transactions';
import { getPolitipooledLlm } from './wallet';

/**
 * Joins what the chain knows about a proposal with its name and description from the backend, and
 * with the motion of Congress to blacklist it, if there is one.
 *
 * The motion is recognised by its hash: the same call always has the same hash, so the app builds
 * the blacklist call and looks whether Congress is voting on it.
 *
 * @param items referenda or proposals from the chain
 * @param descriptions all entries of the backend
 * @param motions hashes of the open motions of Congress
 * @param isReferendum referenda carry the hash and a number, proposals carry the call
 */
const addDescriptions = (api, items, descriptions, motions, isReferendum) => items.map((item) => {
  const proposalHash = isReferendum
    ? item.imageHash
    : item.boundedCall?.lookup?.hash ?? item.boundedCall?.legacy?.hash;
  const blacklistMotionHash = api.tx.democracy.blacklist(
    proposalHash,
    isReferendum ? item.index : null,
  ).method.hash.toString();

  return {
    ...item,
    centralizedDatas: descriptions.filter(({ hash }) => hash === proposalHash),
    blacklistMotion: motions.includes(blacklistMotionHash) ? blacklistMotionHash : null,
  };
});

/**
 * Everything the referendum screens need: running referenda, proposals that wait for support, the
 * next proposal from Congress and the person's votes.
 *
 * @returns an empty object if anything could not be read
 */
export const getDemocracyReferendums = async (address) => {
  try {
    const api = await getApi();
    const [
      proposals,
      userVotes,
    ] = await api.queryMulti([
      api.query.democracy.publicProps,
      [api.query.democracy.votingOf, address],
    ]);

    const [
      apideriveReferendums,
      apideriveReferendumsActive,
      nextExternal,
    ] = await Promise.all([ // api.queryMulti doesnt work with api.derive :(
      api.derive.democracy.referendums(),
      api.derive.democracy.referendumsActive(),
      api.derive.democracy.nextExternal(),
    ]);

    const proposalData = proposals.map(([index, boundedCall, proposer]) => ({
      index: index.toNumber(),
      boundedCall: boundedCall.toJSON(),
      proposer: proposer.toString(),
    }));

    // Each deposit is [addresses, amount]. The addresses are those who support the proposal.
    const deposits = await api.query.democracy.depositOf.multi(proposalData.map(({ index }) => index));
    const proposalsWithDeposits = proposalData.map((proposal, idx) => ({
      seconds: deposits[idx].toHuman()[0],
      ...proposal,
    }));

    const motions = (await api.query.council.proposals()).map((motionHash) => motionHash.toString());
    const centralizedReferendumsData = await centralizedBackend.getReferenda();

    return {
      proposalData,
      apideriveReferendums,
      crossReferencedReferendumsData: addDescriptions(
        api,
        apideriveReferendums,
        centralizedReferendumsData,
        motions,
        true,
      ),
      crossReferencedProposalsData: addDescriptions(
        api,
        proposalsWithDeposits,
        centralizedReferendumsData,
        motions,
        false,
      ),
      apideriveReferendumsActive,
      userVotes: userVotes.toHuman(),
      centralizedReferendumsData,
      nextExternal,
    };
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(e);
    return {};
  }
};

/**
 * Votes in a referendum with all LLM the person has in the politipool.
 *
 * @param voteType 'Aye'; anything else counts as nay
 */
export const voteOnReferendum = async (walletAddress, referendumIndex, voteType) => {
  const api = await getApi();
  const voteWeight = await getPolitipooledLlm(walletAddress);
  const voteExtrinsic = api.tx.democracy.vote(referendumIndex, {
    Standard: {
      vote: {
        aye: voteType === 'Aye',
        conviction: 1,
      },
      balance: voteWeight,
    },
  });
  return submitExtrinsic(voteExtrinsic, walletAddress, api);
};

/** Lets someone else vote for this person, with all LLM the person has in the politipool. */
export const delegateDemocracy = async (delegateeAddress, walletAddress) => {
  const api = await getApi();
  const voteWeight = await getPolitipooledLlm(walletAddress);
  const delegateExtrinsic = api.tx.democracy.delegate(delegateeAddress, 'None', voteWeight);
  return submitExtrinsic(delegateExtrinsic, walletAddress, api);
};

/** Takes the delegated vote back. */
export const undelegateDemocracy = async (walletAddress) => {
  const api = await getApi();
  const undelegateExtrinsic = api.tx.democracy.undelegate();
  return submitExtrinsic(undelegateExtrinsic, walletAddress, api);
};
