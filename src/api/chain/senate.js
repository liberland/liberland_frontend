/**
 * The Senate: its members and motions. It can also stop calls that are planned for a
 * later block, for example payments that Congress has approved.
 */
import {
  SENATE, closeMotion, majorityThreshold, proposeMotion, readMotions, voteOnMotion,
} from './chamber';
import { getApi } from './connection';
import { getScheduledCalls } from './scheduledCalls';

export const getSenateMembers = async () => {
  const api = await getApi();
  return api.query.senate.members();
};

/** Open motions of the Senate, see `readMotions`. Each also carries the hash of its call. */
export const getSenateMotions = async () => {
  const motions = await readMotions(SENATE);
  return motions.map((motion) => ({ ...motion, hash: motion.proposalOf.hash.toHex() }));
};

/**
 * Open motions of the Senate, where a motion to cancel shows what it would cancel.
 *
 * On the chain such a motion only says "cancel the call planned for block N". The planned call is
 * looked up and put in its place. If several are planned for that block, the first one is taken.
 *
 * Unlike in `getMotions`, `proposalOf` is already taken out of its Option.
 */
export const matchScheduledWithSenateMotions = async () => {
  const [senateMotions, scheduledCalls] = await Promise.all([getSenateMotions(), getScheduledCalls()]);

  return senateMotions.map((motion) => {
    const call = motion.proposalOf.unwrap();
    const isCancel = call.method === 'cancel' && call.section === 'scheduler';
    if (!isCancel) return { ...motion, proposalOf: call };

    const blockNumber = call.args[0].toString();
    const cancelled = scheduledCalls.find((scheduled) => scheduled.blockNumber.toString() === blockNumber);
    // Nothing is planned for that block, for example because it has already run.
    if (!cancelled) return { ...motion, proposalOf: call };

    return {
      ...motion,
      proposalOf: {
        method: call.method,
        section: call.section,
        args: cancelled.preimage || cancelled.proposal,
      },
    };
  });
};

/** Proposes to cancel a planned call, given by its block and its position in that block. */
export const senateProposeCancel = async (walletAddress, idx, executionBlock) => {
  const api = await getApi();
  const threshold = await majorityThreshold(SENATE);
  return proposeMotion(SENATE, threshold, api.tx.scheduler.cancel(executionBlock, idx), walletAddress);
};

export const senateVoteAtMotions = async (walletAddress, proposal, index, vote) => (
  voteOnMotion(SENATE, walletAddress, proposal, index, vote)
);

export const closeSenateMotion = async (proposalHash, index, walletAddress) => (
  closeMotion(SENATE, proposalHash, index, walletAddress)
);
