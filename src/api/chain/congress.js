/**
 * Congress: its members, its elections and the votes on its motions.
 */
import {
  CONGRESS, closeMotion, readMotions, voteOnMotion,
} from './chamber';
import { getApi } from './connection';
import { getProfiles } from './identity';
import { submitExtrinsic } from './transactions';
import { getPolitipooledLlm } from './wallet';

// ---- Members and elections ----

export const getCongressMembers = async () => {
  const api = await getApi();
  return api.query.council.members();
};

/** Everyone who stands in the next election. */
export const getCongressCandidates = async () => {
  const api = await getApi();
  const electionsCandidates = await api.query.elections.candidates();
  return electionsCandidates.toHuman();
};

/** Those who came close in the last election. They replace a member who leaves. */
export const getRunnersUp = async () => {
  const api = await getApi();
  return api.query.elections.runnersUp();
};

/**
 * Everything the election screens need: members, candidates and runners-up with their profiles, and
 * the candidates this person votes for.
 */
export const getCongressMembersWithIdentity = async (walletAddress) => {
  const api = await getApi();
  const [members, candidates, voting, runnersUp] = await api.queryMulti([
    api.query.council.members,
    api.query.elections.candidates,
    [api.query.elections.voting, walletAddress],
    api.query.elections.runnersUp,
  ]);

  const [memberProfiles, candidateProfiles, votedForProfiles, runnerUpProfiles] = await Promise.all([
    getProfiles(members.map((member) => member.toString())),
    // Each candidate comes with their deposit, [address, deposit].
    getProfiles(candidates.map(([address]) => address.toString())),
    getProfiles(voting.isEmpty ? [] : voting.votes.map((vote) => vote.toString())),
    // Each runner-up is a map whose first entry is ['who', address].
    getProfiles(runnersUp.map(([who]) => who[1].toString())),
  ]);

  return {
    electionsInfo: await api.derive.elections.info(),
    runnersUp: runnerUpProfiles,
    currentCongressMembers: memberProfiles,
    candidates: candidateProfiles,
    currentCandidateVotesByUser: votedForProfiles,
  };
};

/** Votes for candidates in order of preference. An empty list takes the person's vote back. */
export const voteForCongress = async (listofVotes, walletAddress) => {
  const api = await getApi();
  if (listofVotes.length < 1) {
    return submitExtrinsic(api.tx.elections.removeVoter(), walletAddress, api);
  }

  const votes = listofVotes.map((vote) => vote.rawIdentity);
  const voteWeight = await getPolitipooledLlm(walletAddress);
  return submitExtrinsic(api.tx.elections.vote(votes, voteWeight), walletAddress, api);
};

/** Stands as a candidate. The chain requires the present number of candidates with it. */
export const applyForCongress = async (walletAddress) => {
  const api = await getApi();
  const electionsCandidates = await api.query.elections.candidates();
  const extrinsic = api.tx.elections.submitCandidacy(electionsCandidates.length);
  return submitExtrinsic(extrinsic, walletAddress, api);
};

/**
 * Gives up a candidacy, a place among the runners-up or a seat.
 *
 * @param userStatus 'Candidate', 'RunnerUp' or 'Member'; for 'None' nothing is sent
 */
export const renounceCandidacy = async (walletAddress, userStatus) => {
  const api = await getApi();

  if (userStatus === 'None') return null;

  const renounce = {
    // Only for a candidate does the chain ask for the number of candidates.
    [userStatus]: userStatus === 'Candidate'
      ? (await api.query.elections.candidates()).length : null,
  };
  return submitExtrinsic(api.tx.elections.renounceCandidacy(renounce), walletAddress, api);
};

// ---- Motions ----

/** Open motions of Congress, see `readMotions`. */
export const getMotions = async () => readMotions(CONGRESS);

export const voteAtMotions = async (walletAddress, proposal, index, vote) => (
  voteOnMotion(CONGRESS, walletAddress, proposal, index, vote)
);

export const closeCongressMotion = async (proposalHash, index, walletAddress) => (
  closeMotion(CONGRESS, proposalHash, index, walletAddress)
);
