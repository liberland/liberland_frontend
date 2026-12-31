/*
 * Reads motions of Congress and the Senate into what the screens show.
 *
 * The chain stores a motion as a hash, a proposed call and a list of votes. It
 * does not store a title, a status or the effect of passing it. Those are
 * worked out here, in one place, so every screen gives the same answer.
 *
 * "Call" means an operation on the chain: `section` is the module, `method` the
 * operation and `args` its arguments, in the order the chain defines them.
 *
 * Nothing here fetches or changes anything. The numbered sections follow
 * "Motions" in the README.
 */
import {
  isAddLegislation,
  isAmendLegislation,
  isBlacklist,
  isCouncilSenateExecute,
  isExternalProposeMajority,
  isFastTrackProposal,
  isRemark,
  isRepealLegislation,
  isRepealLegislationSection,
  isScheduler,
  isTransferAssets,
  isTransferLLD,
  isTransferLLM,
} from '../components/Proposal/predicates';
import { blockDurationMilis } from '../components/Congress/MotionCountDown/constants';
import { formatDollars, formatMerits } from './walletHelpers';
import { tryParseMaybeHexFromHuman } from './legislation';

/** Wrappers are opened at most this many levels deep, so that a malformed call cannot recurse forever. */
const MAX_WRAPPER_DEPTH = 6;

const MINUTE_MILIS = 60 * 1000;
const MINUTES_PER_DAY = 24 * 60;

/** Every status a motion can have. `hint` is the tooltip. */
export const MOTION_STATUS = {
  passing: {
    key: 'passing',
    label: 'Passing',
    hint: 'Enough ayes to close and execute',
  },
  rejecting: {
    key: 'rejecting',
    label: 'Rejected',
    hint: 'Enough nays that the threshold can no longer be met',
  },
  voting: {
    key: 'voting',
    label: 'Voting',
    hint: 'Still open, neither side decisive',
  },
  expired: {
    key: 'expired',
    label: 'Expired',
    hint: 'The voting period ended without a decision',
  },
};

/** Filter buttons above the list of motions, in the order they are shown. */
export const MOTION_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'voting', label: 'Voting' },
  { key: 'passing', label: 'Passing' },
  { key: 'rejecting', label: 'Rejected' },
  { key: 'expired', label: 'Expired' },
];

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/** Blocks from now until `block`; negative when it has passed. Null when either number is unknown. */
export function blocksUntil(block, currentBlock) {
  if (block == null || currentBlock == null) return null;
  return block - Number(currentBlock);
}

/** A number of blocks as time: "69d 10h", "2h 5m", "under a minute" or "ended". Null stays null. */
export function blocksToText(blocks) {
  if (blocks == null || Number.isNaN(blocks)) return null;
  if (blocks <= 0) return 'ended';

  const totalMinutes = Math.floor((blocks * blockDurationMilis) / MINUTE_MILIS);
  const days = Math.floor(totalMinutes / MINUTES_PER_DAY);
  const hours = Math.floor((totalMinutes % MINUTES_PER_DAY) / 60);
  const minutes = totalMinutes % 60;

  const parts = [];
  if (days) parts.push(`${days}d`);
  if (hours) parts.push(`${hours}h`);
  // Minutes no longer matter once there are whole days.
  if (!days && minutes) parts.push(`${minutes}m`);
  return parts.length ? parts.join(' ') : 'under a minute';
}

/**
 * The value inside an optional value from the chain, or the value itself when it
 * is already unwrapped. Congress motions arrive the first way, Senate motions
 * the second, and both are shown by the same components.
 */
export const unwrapIfNeeded = (value) => (value?.unwrap ? value.unwrap() : value);

/** An address as text. The chain library gives an object, other sources give text. */
const addressOf = (entry) => entry?.toString?.() ?? String(entry);

/** The start and the end of a hash, so that it fits in a title. */
const shortHash = (hash) => {
  const text = hash?.toString?.() ?? String(hash ?? '');
  return text.length > 14 ? `${text.slice(0, 10)}…${text.slice(-4)}` : text;
};

// ---------------------------------------------------------------------------
// 1.1 Take off the procedural wrappers
// ---------------------------------------------------------------------------

/** The call inside a wrapper and the wrapper's name, or null when the call is not a wrapper. */
function openWrapper({ section, method, args }) {
  if (method === 'execute' && section === 'councilAccount') {
    return { inner: args?.[0], name: 'Congress account' };
  }
  if (method === 'execute' && section === 'senateAccount') {
    return { inner: args?.[0], name: 'Senate account' };
  }
  if (method === 'schedule' && section === 'scheduler') {
    // The arguments are: when, how often, priority, call.
    return { inner: args?.[3], name: 'scheduler' };
  }
  // A batch of several calls is not a wrapper, because no single one of them is the subject.
  if ((method === 'batchAll' || method === 'batch') && args?.[0]?.length === 1) {
    return { inner: args[0][0], name: 'batch' };
  }
  return null;
}

/**
 * Find what a motion is really about.
 *
 * Many motions only say who runs a call or when, and carry the real proposal
 * inside.
 *
 * @returns `{ call, wrappers }`: the innermost call and the names of the
 *   wrappers around it, outermost first
 */
export function unwrapCall(call, depth = 0) {
  if (!call || depth > MAX_WRAPPER_DEPTH) return { call, wrappers: [] };

  let wrapper = null;
  try {
    wrapper = openWrapper(call);
  } catch (_) {
    // Arguments of an unexpected shape: treat the call as the subject itself.
  }
  if (!wrapper?.inner) return { call, wrappers: [] };

  const rest = unwrapCall(wrapper.inner, depth + 1);
  return { call: rest.call, wrappers: [wrapper.name, ...rest.wrappers] };
}

// ---------------------------------------------------------------------------
// 1.2 Name it
// ---------------------------------------------------------------------------

/** The first markdown heading in the text of a law, or null. */
function headingOf(section) {
  const text = tryParseMaybeHexFromHuman(section);
  if (!text) return null;
  const headingLine = text.split('\n').map((line) => line.trim()).find((line) => line.startsWith('#'));
  return headingLine?.replace(/^#+\s*/, '').trim() || null;
}

/** How a law is cited, e.g. "Law 2026/4". */
const legislationRef = (call) => {
  const tier = call.args[0].toString();
  const { year, index } = call.args[1];
  return `${tier} ${year.toNumber()}/${index.toNumber()}`;
};

/** How one section of a law is cited, e.g. "Law 2026/4 § 2". */
const legislationSectionRef = (call) => `${legislationRef(call)} § ${call.args[2].toNumber()}`;

function newLegislationTitle(call) {
  const heading = headingOf(call.args[2]?.[0]);
  const ref = legislationRef(call);
  return heading ? `${heading} — new ${ref}` : `New legislation ${ref}`;
}

function amendmentTitle(call) {
  const heading = headingOf(call.args[3]);
  const ref = legislationSectionRef(call);
  return heading ? `${heading} — amends ${ref}` : `Amend ${ref}`;
}

/**
 * The title a function writes, or the fallback when the arguments have an
 * unexpected shape. A general title is better than an error that would take
 * down the whole list.
 */
function titleOr(fallback, writeTitle) {
  try {
    return writeTitle() || fallback;
  } catch (_) {
    return fallback;
  }
}

/** What a motion is about, in one line. Never throws. */
export function motionTitle(outerCall) {
  if (!outerCall) return 'Unreadable proposal';

  const { call } = unwrapCall(outerCall);
  const { section, method, args } = call;
  const technicalName = section && method ? `${section}.${method}` : 'Unnamed call';

  switch (method) {
    // Legislation
    case 'addLegislation':
      return titleOr('New legislation', () => newLegislationTitle(call));
    case 'amendLegislation':
      return titleOr('Amend legislation', () => amendmentTitle(call));
    case 'repealLegislation':
      return titleOr('Repeal legislation', () => `Repeal ${legislationRef(call)}`);
    case 'repealLegislationSection':
      return titleOr('Repeal a legislation section', () => `Repeal ${legislationSectionRef(call)}`);

    // Payments. `transfer` exists in more than one module.
    case 'transfer':
      if (section === 'balances') {
        return titleOr('Transfer LLD', () => `Transfer ${formatDollars(args[1])} LLD`);
      }
      if (section === 'assets') {
        return titleOr('Transfer an asset', () => `Transfer asset #${args[0].toString()}`);
      }
      return technicalName;
    case 'sendLlmToPolitipool':
      return titleOr('Politipool LLM', () => `Politipool ${formatMerits(args[1])} LLM`);
    case 'sendLlm':
      return titleOr('Send LLM', () => `Send ${formatMerits(args[1])} LLM`);
    case 'remark':
      return 'Treasury remark';

    // Referenda. The call holds only a hash; useMotionTitle fetches the text behind it.
    case 'blacklist':
      return titleOr('Blacklist a proposal', () => `Blacklist proposal ${shortHash(args[0])}`);
    case 'externalPropose':
    case 'externalProposeDefault':
    case 'externalProposeMajority':
      return titleOr(
        'Put a question to referendum',
        () => `Put ${shortHash(args[0].asLookup.hash_)} to referendum`,
      );

    // Wrappers get here only when unwrapCall found nothing inside.
    case 'schedule':
      return 'Scheduled call';
    case 'execute':
      if (section === 'councilAccount') return 'Call from the Congress account';
      if (section === 'senateAccount') return 'Call from the Senate account';
      return technicalName;

    // Several calls in one motion: name the first and count the others.
    case 'batchAll':
    case 'batch':
      if (!args?.[0]?.length) return 'Batch of calls';
      return titleOr('Batch of calls', () => `${motionTitle(args[0][0])} + ${args[0].length - 1} more`);

    case 'setMembers':
      return 'Set the chamber’s members';
    default:
      return technicalName;
  }
}

/** Calls that start a referendum and hold only the hash of its text. */
const REFERENDUM_METHODS = new Set(['externalProposeMajority', 'externalPropose', 'externalProposeDefault']);

/**
 * Where the text of a referendum is stored on the chain.
 *
 * @returns `{ hash, len }` for fetching it, or null when the motion does not
 *   start a referendum
 */
export function referendumLookup(outerCall) {
  const { call } = unwrapCall(outerCall);
  try {
    let proposeCall = null;
    if (call?.section === 'democracy' && REFERENDUM_METHODS.has(call.method)) proposeCall = call;
    // Fast track is a batch of two calls: the proposal and its shorter timetable.
    else if (isFastTrackProposal(call)) [[proposeCall]] = call.args;
    if (!proposeCall) return null;

    const { hash_: hash, len } = proposeCall.args[0].asLookup;
    return { hash, len };
  } catch (_) {
    // Arguments of an unexpected shape: the title stays without the text.
    return null;
  }
}

// ---------------------------------------------------------------------------
// 1.3 Say what passing it would do
// ---------------------------------------------------------------------------

/** Shown when there is no call to read. */
const UNKNOWN_EFFECT = { label: 'Unknown', detail: 'The proposal could not be read.' };

const REPEAL_EFFECT = {
  label: 'Repeals legislation',
  detail: 'If it passes, the legislation is repealed immediately.',
};

/** What each kind of call does: a test and the text to show. The first test that matches wins. */
const EFFECTS = [
  // In these two the citizens decide. Congress only decides whether to ask them.
  [isFastTrackProposal, {
    label: 'Fast-tracked referendum',
    detail: 'If it passes, this goes straight to a public referendum on a shortened '
      + 'timetable. Citizens cast the deciding vote, not Congress.',
  }],
  [isExternalProposeMajority, {
    label: 'Public referendum',
    detail: 'If it passes, this becomes a public referendum decided by simple majority. '
      + 'Congress is deciding whether to put the question, not settling it.',
  }],
  [isBlacklist, {
    label: 'Blacklist',
    detail: 'If it passes, the named proposal is blocked and any referendum on it is cancelled.',
  }],
  [isAddLegislation, {
    label: 'Enacts legislation',
    detail: 'If it passes, the legislation is written to chain immediately.',
  }],
  [isAmendLegislation, {
    label: 'Amends legislation',
    detail: 'If it passes, the existing legislation is amended immediately.',
  }],
  [isRepealLegislation, REPEAL_EFFECT],
  [isRepealLegislationSection, REPEAL_EFFECT],
  [isScheduler, {
    label: 'Scheduled action',
    detail: 'If it passes, the call is scheduled to run at a future block rather than at once.',
  }],
  [isTransferLLD, {
    label: 'Pays out LLD',
    detail: 'If it passes, the transfer is made immediately.',
  }],
  [isTransferLLM, {
    label: 'Pays out LLM',
    detail: 'If it passes, the transfer is made immediately.',
  }],
  [isTransferAssets, {
    label: 'Transfers an asset',
    detail: 'If it passes, the transfer is made immediately.',
  }],
  [isCouncilSenateExecute, {
    label: 'Executes from the treasury account',
    detail: 'If it passes, the inner call runs with the chamber’s own account as the origin.',
  }],
  [isRemark, {
    label: 'On-chain remark',
    detail: 'If it passes, a remark is recorded. Nothing else changes.',
  }],
];

/** True when the test matches. A test that throws on an unexpected shape counts as no match. */
function matches(test, call) {
  try {
    return test(call);
  } catch (_) {
    return false;
  }
}

/** The effect of a call without its wrappers, as `{ label, detail }`. */
function describeEffect(call) {
  const known = EFFECTS.find(([test]) => matches(test, call));
  if (known) return known[1];

  const section = call.section ? `${call.section}.` : '';
  return {
    label: 'Direct execution',
    detail: `If it passes, ${section}${call.method || 'the call'} runs immediately.`,
  };
}

/** What happens if the motion passes, as `{ label, detail }`. The wrappers are named at the end. */
export function describeFate(outerCall) {
  if (!outerCall) return UNKNOWN_EFFECT;

  const { call, wrappers } = unwrapCall(outerCall);
  const effect = describeEffect(call);
  if (!wrappers.length) return effect;
  return {
    ...effect,
    detail: `${effect.detail} Carried out through the ${wrappers.join(', then the ')}.`,
  };
}

// ---------------------------------------------------------------------------
// 1.4 Work out where the vote stands
// ---------------------------------------------------------------------------

/**
 * Read one motion into everything the screens need.
 *
 * @param motion       `{ proposal, proposalOf, voting, membersCount }`, with
 *   `proposalOf` and `voting` either as the chain returns them or already unwrapped
 * @param currentBlock current block number, or null when not known yet
 */
export function readMotion(motion, currentBlock) {
  const { proposal, proposalOf, voting } = motion;
  const call = unwrapIfNeeded(proposalOf);
  const tally = unwrapIfNeeded(voting);

  const ayes = tally?.ayes ?? [];
  const nays = tally?.nays ?? [];
  const threshold = tally?.threshold?.toNumber?.() ?? 0;
  const seats = motion.membersCount ?? 0;
  const endBlock = tally?.end?.toNumber?.() ?? null;
  const blocksLeft = blocksUntil(endBlock, currentBlock);

  const isClosable = ayes.length >= threshold;
  // So many nays that the members who are left can no longer reach the threshold.
  const isClosableNaye = nays.length > seats - threshold;
  const hasExpired = blocksLeft != null && blocksLeft <= 0;

  // A decided motion stays decided after its voting period, so expiry is checked last.
  let status = MOTION_STATUS.voting;
  if (isClosable) status = MOTION_STATUS.passing;
  else if (isClosableNaye) status = MOTION_STATUS.rejecting;
  else if (hasExpired) status = MOTION_STATUS.expired;

  return {
    raw: motion,
    call,
    tally,
    hash: proposal?.toString?.() ?? String(proposal ?? ''),
    index: tally?.index?.toNumber?.() ?? 0,
    ayes,
    nays,
    threshold,
    seats,
    endBlock,
    blocksLeft,
    timeLeft: blocksToText(blocksLeft),
    hasExpired,
    isClosable,
    isClosableNaye,
    status,
    title: motionTitle(call),
    fate: describeFate(call),
  };
}

// ---------------------------------------------------------------------------
// 2. List them, newest first
// ---------------------------------------------------------------------------

/** Raw motions, read and sorted by the chain's own motion number, highest first. */
export function sortMotionsNewestFirst(motions, currentBlock) {
  return (motions || [])
    .map((motion) => readMotion(motion, currentBlock))
    .sort((a, b) => b.index - a.index);
}

/** How many motions have each status, plus `all`. A status that no motion has is left out. */
export function countByStatus(readMotions) {
  return (readMotions || []).reduce((counts, motion) => {
    counts[motion.status.key] = (counts[motion.status.key] || 0) + 1;
    counts.all = (counts.all || 0) + 1;
    return counts;
  }, {});
}

// ---------------------------------------------------------------------------
// 3. Show how each member voted
// ---------------------------------------------------------------------------

/** Order of the groups in a roll call: in favour, against, not voted. */
export const VOTE_ORDER = ['aye', 'nay', 'none'];

/** By vote, then named members before unnamed ones, then alphabetically. */
function compareRollCallRows(a, b) {
  const byVote = VOTE_ORDER.indexOf(a.vote) - VOTE_ORDER.indexOf(b.vote);
  if (byVote) return byVote;
  if (Boolean(a.name) !== Boolean(b.name)) return a.name ? -1 : 1;
  return (a.name || a.address).localeCompare(b.name || b.address);
}

/**
 * Every member of the chamber and how they voted, including those who have not.
 *
 * @param motion  result of `readMotion`
 * @param members `{ member, identity }` entries from the store
 * @returns `{ rows, counts }`; the counts are per vote
 */
export function rollCall(motion, members) {
  const ayes = new Set((motion?.ayes || []).map(addressOf));
  const nays = new Set((motion?.nays || []).map(addressOf));

  const voteOf = (address) => {
    if (ayes.has(address)) return 'aye';
    if (nays.has(address)) return 'nay';
    return 'none';
  };

  const memberRows = (members || []).map(({ member, identity }) => ({
    address: member,
    name: identity?.identity?.legal || identity?.identity?.name || null,
    vote: voteOf(member),
    isMember: true,
  }));

  // Votes and members are fetched separately, so for a moment a vote can belong
  // to someone missing from the member list. Keep it, or the counts here would
  // not match the vote bar above.
  const memberAddresses = new Set(memberRows.map((row) => row.address));
  const otherRows = [...ayes, ...nays]
    .filter((address) => !memberAddresses.has(address))
    .map((address) => ({
      address, name: null, vote: voteOf(address), isMember: false,
    }));

  const rows = [...memberRows, ...otherRows].sort(compareRollCallRows);
  const countOf = (vote) => rows.filter((row) => row.vote === vote).length;
  return {
    rows,
    counts: { aye: countOf('aye'), nay: countOf('nay'), none: countOf('none') },
  };
}
