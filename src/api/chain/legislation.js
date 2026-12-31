/**
 * Laws: reading them, the citizens' veto and the motions of Congress that change them.
 *
 * A law belongs to a tier (Constitution, Law, ...), has an id `{ year, index }` and consists of
 * sections. The chain stores every section on its own.
 */
import { CONGRESS, majorityThreshold, proposeMotion } from './chamber';
import { getApi } from './connection';
import { submitExtrinsic } from './transactions';

// ---- Read the laws ----

/** Returns the law from `{ year: { index: law } }`, adding an empty one if it is not there yet. */
const findOrAddLaw = (legislation, { year, index }) => {
  if (!legislation[year]) legislation[year] = {};
  if (!legislation[year][index]) {
    legislation[year][index] = { id: { year, index }, vetos: [], sections: [] };
  }
  return legislation[year][index];
};

/** Puts the separately stored sections together into laws. */
const groupSections = (sectionEntries) => {
  const legislation = {};
  sectionEntries.forEach(([{ args: [, id, section] }, content]) => {
    findOrAddLaw(legislation, id).sections[section.toNumber()] = { vetos: [], content };
  });
  // Close the gaps. From here on, a section after a gap has a lower number than on the chain.
  Object.values(legislation).flatMap(Object.values).forEach((law) => {
    law.sections = law.sections.filter(Boolean);
  });
  return legislation;
};

/** Adds who has vetoed a law or one of its sections. A veto of an unknown section is ignored. */
const addVetos = (legislation, vetoEntries) => {
  vetoEntries.forEach(([{ args: [, id, section, accountId] }]) => {
    const law = findOrAddLaw(legislation, id);
    if (section.isSome) {
      law.sections[section.unwrap().toNumber()]?.vetos.push(accountId);
    } else {
      law.vetos.push(accountId);
    }
  });
};

/** Hash of the call behind a proposal, or null for a short call that is stored directly. */
const readProposalHash = (proposal) => {
  if (proposal.isLookup) return proposal.asLookup.hash_.toString();
  if (proposal.isLegacy) return proposal.asLegacy.hash_.toString();
  return null;
};

/** Hashes of everything that is being decided now: motions, citizens' proposals and referenda. */
const readPendingHashes = async (api) => {
  const motions = (await api.query.council.proposals()).map((motionHash) => motionHash.toString());

  const publicProposals = (await api.query.democracy.publicProps())
    .map(([, proposal]) => readProposalHash(proposal))
    .filter(Boolean);

  const referendums = (await api.query.democracy.referendumInfoOf.entries())
    .map(([, referendum]) => referendum.unwrapOr(null))
    .filter((referendum) => referendum?.isOngoing)
    .map((referendum) => readProposalHash(referendum.asOngoing.proposal))
    .filter(Boolean);

  return { motions, publicProposals, referendums };
};

/**
 * Hashes that a repeal of each law and of each section would have.
 *
 * The sections are numbered in the order the chain returns them, which is not always their real
 * order. A repeal of a section in such a law may not be recognised.
 *
 * @param versionEntries version ("witness") of every section; a repeal has to name it
 * @returns `{ year: { index: { law: hash, sections: [{ hash }] } } }`
 */
const buildRepealHashes = (api, tier, versionEntries) => {
  const hashOf = (extrinsic) => extrinsic.method.hash.toString();
  const { repealLegislation, repealLegislationSection } = api.tx.liberlandLegislation;

  const hashes = {};
  versionEntries.forEach(([{ args: [, { year, index }] }, witness]) => {
    if (!hashes[year]) hashes[year] = {};
    if (!hashes[year][index]) {
      hashes[year][index] = {
        law: hashOf(repealLegislation(tier, { year, index }, witness)),
        sections: [],
      };
    }
    const { sections } = hashes[year][index];
    sections.push({
      hash: hashOf(repealLegislationSection(tier, { year, index }, sections.length, witness)),
    });
  });
  return hashes;
};

/** Where a repeal is being decided. Each key holds the hash, or null if it is not there. */
const findRepeal = (hash, { motions, publicProposals, referendums }) => ({
  repealMotion: motions.includes(hash) ? hash : null,
  repealReferendum: referendums.includes(hash) ? hash : null,
  repealProposal: publicProposals.includes(hash) ? hash : null,
});

/** Marks laws and sections whose repeal is being decided. */
const addRepeals = (legislation, repealHashes, pendingHashes) => {
  Object.entries(legislation).forEach(([year, laws]) => {
    Object.entries(laws).forEach(([index, law]) => {
      const hashes = repealHashes[year][index];
      Object.assign(law, findRepeal(hashes.law, pendingHashes));
      law.sections.forEach((section, sectionNumber) => {
        // A section without content has been repealed already.
        if (section.content.isNone) return;
        Object.assign(section, findRepeal(hashes.sections[sectionNumber].hash, pendingHashes));
      });
    });
  });
};

/**
 * All laws of one tier with their vetoes and pending repeals.
 *
 * A proposal on the chain is only a hash. To learn whether someone proposes a repeal, the app builds
 * the same repeal itself and compares the hashes.
 *
 * @returns `{ year: { index: { id, sections, vetos, repealMotion, repealReferendum, repealProposal } } }`
 */
export const getLegislation = async (tier) => {
  const api = await getApi();
  const { liberlandLegislation } = api.query;

  const legislation = groupSections(await liberlandLegislation.legislation.entries(tier));
  addVetos(legislation, await liberlandLegislation.vetos.entries(tier));

  const pendingHashes = await readPendingHashes(api);
  const versions = await liberlandLegislation.legislationVersion.entries(tier);
  addRepeals(legislation, buildRepealHashes(api, tier, versions), pendingHashes);

  return legislation;
};

// ---- Citizens' veto ----

/** Vetoes a law, or one section of it. `section` is null for the whole law. */
export const castVetoForLegislation = async (tier, id, section, walletAddress) => {
  const api = await getApi();
  const vetoExtrinsic = api.tx.liberlandLegislation.submitVeto(tier, id, section);
  return submitExtrinsic(vetoExtrinsic, walletAddress, api);
};

/** Takes the veto back. */
export const revertVetoForLegislation = async (tier, id, section, walletAddress) => {
  const api = await getApi();
  const vetoExtrinsic = api.tx.liberlandLegislation.revertVeto(tier, id, section);
  return submitExtrinsic(vetoExtrinsic, walletAddress, api);
};

// ---- Calls that change a law ----
//
// Both calls name the version of the text they are about ("witness"). If the text changes before
// the call runs, the chain refuses it, so nobody votes on one wording and changes another.

/** Builds the repeal of one section, or of the whole law when `section` is null. */
export const buildRepealCall = async (tier, id, section) => {
  const api = await getApi();
  const witness = await api.query.liberlandLegislation.legislationVersion(tier, id, section);
  return section !== null
    ? api.tx.liberlandLegislation.repealLegislationSection(tier, id, section, witness)
    : api.tx.liberlandLegislation.repealLegislation(tier, id, witness);
};

/** Builds a new wording of one section. */
export const buildAmendCall = async (tier, id, section, content) => {
  const api = await getApi();
  const witness = await api.query.liberlandLegislation.legislationVersion(tier, id, section);
  return api.tx.liberlandLegislation.amendLegislation(tier, id, section, content, witness);
};

// ---- Motions of Congress, without a referendum ----

export const congressProposeLegislation = async (tier, id, sections, walletAddress) => {
  const api = await getApi();
  const threshold = await majorityThreshold(CONGRESS);
  const call = api.tx.liberlandLegislation.addLegislation(tier, id, sections);
  return proposeMotion(CONGRESS, threshold, call, walletAddress);
};

export const congressRepealLegislation = async (tier, id, section, walletAddress) => {
  const threshold = await majorityThreshold(CONGRESS);
  const call = await buildRepealCall(tier, id, section);
  return proposeMotion(CONGRESS, threshold, call, walletAddress);
};

export const congressAmendLegislation = async (tier, id, section, content, walletAddress) => {
  const threshold = await majorityThreshold(CONGRESS);
  const call = await buildAmendCall(tier, id, section, content);
  return proposeMotion(CONGRESS, threshold, call, walletAddress);
};
