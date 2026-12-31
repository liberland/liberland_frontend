/**
 * Proposing a referendum, as a citizen or as Congress.
 *
 * The chain keeps only the call that would run. Its name, description and link to the discussion go
 * to the backend, saved under the hash of the call.
 */
import * as centralizedBackend from '../backend';
import {
  CONGRESS, buildMotion, majorityThreshold, proposeMotion,
} from './chamber';
import { getApi } from './connection';
import { buildAmendCall, buildRepealCall } from './legislation';
import { submitExtrinsic } from './transactions';

// ---- Steps shared by both ----

/**
 * Saves the name, description and link of a proposal in the backend.
 *
 * This happens before the person signs. If they refuse, the description stays there unused.
 */
const saveDescription = ({ name, description, link }, call, walletAddress) => (
  centralizedBackend.addReferendum({
    link,
    name,
    description,
    hash: call.hash,
    additionalMetadata: {},
    proposerAddress: walletAddress,
  })
);

/** How a proposal points to its call: by hash and length. */
const lookupOf = (call) => ({
  Lookup: {
    // The chain calls this field `hash`. Polkadot.js adds the underscore, because every one of its
    // objects already has a `hash`.
    hash_: call.hash,
    len: call.encodedLength,
  },
});

/** The step that stores the text of the call on the chain, or nothing if it is there already. */
const buildPreimageStep = async (api, call) => {
  const existingPreimage = await api.query.preimage.preimageFor([call.hash, call.encodedLength]);
  return existingPreimage.isNone ? [api.tx.preimage.notePreimage(call.toHex())] : [];
};

// ---- Citizens ----

/** Proposes a referendum as a citizen, with the lowest deposit the chain accepts. */
const proposeAsCitizen = async (discussion, tier, call, walletAddress) => {
  const api = await getApi();
  await saveDescription(discussion, call, walletAddress);

  // The Constitution can be changed only by a proposal with higher rights ("rich origin").
  const proposeCall = tier === 'Constitution' ? api.tx.democracy.proposeRichOrigin : api.tx.democracy.propose;
  const proposeStep = proposeCall(lookupOf(call), api.consts.democracy.minimumDeposit);

  const preimageStep = await buildPreimageStep(api, call);
  const extrinsic = preimageStep.length
    ? api.tx.utility.batchAll([...preimageStep, proposeStep])
    : proposeStep;
  return submitExtrinsic(extrinsic, walletAddress, api);
};

/** Proposes a new law. */
export const submitProposal = async (
  discussionName,
  discussionDescription,
  discussionLink,
  tier,
  year,
  index,
  sections,
  walletAddress,
) => {
  const api = await getApi();
  const discussion = { name: discussionName, description: discussionDescription, link: discussionLink };
  const { method } = api.tx.liberlandLegislation.addLegislation(tier, { year, index }, sections);
  return proposeAsCitizen(discussion, tier, method, walletAddress);
};

/** Proposes to repeal a section, or the whole law when `section` is null. */
export const citizenProposeRepealLegislation = async (
  discussionName,
  discussionDescription,
  discussionLink,
  tier,
  id,
  section,
  walletAddress,
) => {
  const discussion = { name: discussionName, description: discussionDescription, link: discussionLink };
  const { method } = await buildRepealCall(tier, id, section);
  return proposeAsCitizen(discussion, tier, method, walletAddress);
};

/** Proposes a new wording of a section. */
export const proposeAmendLegislation = async (
  discussionName,
  discussionDescription,
  discussionLink,
  tier,
  id,
  section,
  content,
  walletAddress,
) => {
  const discussion = { name: discussionName, description: discussionDescription, link: discussionLink };
  const { method } = await buildAmendCall(tier, id, section, content);
  return proposeAsCitizen(discussion, tier, method, walletAddress);
};

// ---- Congress ----

/**
 * Proposes that Congress puts a call to a referendum.
 *
 * @param timing `{ fastTrack, votingPeriod, enactmentPeriod }`, periods in blocks. They count only
 *   with `fastTrack`; without it the chain uses its usual periods.
 */
const proposeAsCongress = async (discussion, call, { fastTrack, votingPeriod, enactmentPeriod }, walletAddress) => {
  const api = await getApi();
  await saveDescription(discussion, call, walletAddress);

  const motionCall = fastTrack
    ? api.tx.utility.batchAll([
      api.tx.democracy.externalPropose(lookupOf(call)),
      api.tx.democracy.fastTrack(call.hash, votingPeriod, enactmentPeriod),
    ])
    : api.tx.democracy.externalProposeMajority(lookupOf(call));

  const threshold = await majorityThreshold(CONGRESS);
  const [propose, voteAye] = await buildMotion(CONGRESS, threshold, motionCall);
  const preimageStep = await buildPreimageStep(api, call);

  return submitExtrinsic(api.tx.utility.batchAll([
    ...preimageStep,
    propose,
    // With a threshold of one the chain runs the call at once. There is no motion left to vote on.
    ...(threshold === 1 ? [] : [voteAye]),
  ]), walletAddress, api);
};

/** Puts a new law to a referendum. */
export const congressProposeLegislationViaReferendum = async (
  discussionName,
  discussionDescription,
  discussionLink,
  tier,
  id,
  sections,
  fastTrack,
  votingPeriod,
  enactmentPeriod,
  walletAddress,
) => {
  const api = await getApi();
  const discussion = { name: discussionName, description: discussionDescription, link: discussionLink };
  const { method } = api.tx.liberlandLegislation.addLegislation(tier, id, sections);
  return proposeAsCongress(discussion, method, { fastTrack, votingPeriod, enactmentPeriod }, walletAddress);
};

/** Puts the repeal of a section, or of the whole law when `section` is null, to a referendum. */
export const congressProposeRepealLegislation = async (
  discussionName,
  discussionDescription,
  discussionLink,
  tier,
  id,
  section,
  fastTrack,
  votingPeriod,
  enactmentPeriod,
  walletAddress,
) => {
  const discussion = { name: discussionName, description: discussionDescription, link: discussionLink };
  const { method } = await buildRepealCall(tier, id, section);
  return proposeAsCongress(discussion, method, { fastTrack, votingPeriod, enactmentPeriod }, walletAddress);
};

/** Puts a new wording of a section to a referendum. */
export const congressAmendLegislationViaReferendum = async (
  discussionName,
  discussionDescription,
  discussionLink,
  tier,
  id,
  section,
  content,
  fastTrack,
  votingPeriod,
  enactmentPeriod,
  walletAddress,
) => {
  const discussion = { name: discussionName, description: discussionDescription, link: discussionLink };
  const { method } = await buildAmendCall(tier, id, section, content);
  return proposeAsCongress(discussion, method, { fastTrack, votingPeriod, enactmentPeriod }, walletAddress);
};

/**
 * Proposes that Congress blacklists a proposal: it is stopped and can never be proposed again.
 *
 * @param referendumIndex number of the referendum if it already runs, otherwise nothing
 */
export const congressDemocracyBlacklist = async (proposalHash, referendumIndex, walletAddress) => {
  const api = await getApi();
  const threshold = await majorityThreshold(CONGRESS);
  const call = api.tx.democracy.blacklist(proposalHash, referendumIndex ?? null);
  return proposeMotion(CONGRESS, threshold, call, walletAddress);
};
