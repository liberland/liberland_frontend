/*
 * The task list on the dashboard: what is waiting for this person.
 *
 * Each function below looks at one kind of data and returns a list of tasks.
 * A task is listed only if the person can act on it and has not done so yet.
 * Used by hooks/usePendingTasks.js, which fetches the data. Nothing here
 * fetches or changes anything.
 *
 * A task is a plain object:
 *   key        unique id for React
 *   kind       what is asked of the person, e.g. "Your vote"
 *   urgency    one of URGENCY, used for sorting
 *   title      what it is about
 *   context    where it comes from, e.g. "Congress motion #89"
 *   detail     one more sentence
 *   timeLeft   time to the deadline as text, or null
 *   blocksLeft blocks to the deadline, or null when there is none or it is unknown
 *   route      page that opens when the row is clicked
 */
import {
  blocksToText, blocksUntil, motionTitle, readMotion,
} from './motions';
import router from '../router';

/** Sorting groups. The lowest number is shown first. */
export const URGENCY = {
  closing: 0, // the vote is decided, someone has to close it
  vote: 1, // the vote is open and this person has not voted
  sign: 2, // a signature is missing; the chain sets no deadline for it
};

/** Blocks in one day at six seconds per block. A nearer deadline is highlighted. */
const SOON_BLOCKS = 14400;

/** How each chamber is named and where its motions are. */
const CHAMBERS = {
  congress: { name: 'Congress', motionsRoute: router.congress.motions },
  senate: { name: 'Senate', motionsRoute: router.senate.motions },
};

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/** An address as text. The chain library gives an object, other sources give text. */
const addressOf = (entry) => entry?.toString?.() ?? String(entry ?? '');

/** A number from the chain library's object or from a plain number, otherwise null. */
const numberOf = (value) => value?.toNumber?.() ?? (typeof value === 'number' ? value : null);

/** True when the address is in the list. */
const includesAddress = (accounts, address) => accounts.some((account) => addressOf(account) === address);

// ---------------------------------------------------------------------------
// 1.2 Turn the data into tasks: motions
// ---------------------------------------------------------------------------

/** The task for a decided motion. It has no effect on the chain until a member closes it. */
function closeMotionTask(motion, chamber) {
  const { name, motionsRoute } = CHAMBERS[chamber];
  const passed = motion.isClosable;
  return {
    key: `${chamber}-close-${motion.hash}`,
    kind: passed ? 'Close & execute' : 'Close motion',
    urgency: URGENCY.closing,
    title: motion.title,
    context: `${name} motion #${motion.index}`,
    detail: passed
      ? `${motion.ayes.length} of ${motion.threshold} ayes reached — nothing happens until it is closed`
      : 'Rejected by enough members — close it to clear the board',
    timeLeft: motion.timeLeft,
    blocksLeft: motion.blocksLeft,
    route: `${motionsRoute}/${motion.hash}`,
  };
}

/** The task for an open motion this member has not voted on. */
function voteOnMotionTask(motion, chamber) {
  const { name, motionsRoute } = CHAMBERS[chamber];
  return {
    key: `${chamber}-vote-${motion.hash}`,
    kind: 'Your vote',
    urgency: URGENCY.vote,
    title: motion.title,
    context: `${name} motion #${motion.index}`,
    detail: `${motion.ayes.length} aye · ${motion.nays.length} nay · ${motion.threshold} needed`,
    timeLeft: motion.timeLeft,
    blocksLeft: motion.blocksLeft,
    route: `${motionsRoute}/${motion.hash}`,
  };
}

/**
 * Tasks from the motions of one chamber. Only its members can vote or close, so
 * anyone else gets an empty list.
 *
 * @param motions raw motions from the store
 * @param chamber 'congress' or 'senate'
 */
export function motionTasks({
  motions, isMember, walletAddress, currentBlock, chamber,
}) {
  if (!isMember || !motions?.length) return [];

  return motions
    .map((raw) => readMotion(raw, currentBlock))
    .map((motion) => {
      // Decided comes first: closing is wanted even from a member who has voted.
      if (motion.isClosable || motion.isClosableNaye) return closeMotionTask(motion, chamber);

      const hasVoted = includesAddress([...motion.ayes, ...motion.nays], walletAddress);
      if (motion.hasExpired || hasVoted) return null;

      return voteOnMotionTask(motion, chamber);
    })
    .filter(Boolean);
}

// ---------------------------------------------------------------------------
// 1.2 Turn the data into tasks: referenda
// ---------------------------------------------------------------------------

/**
 * One task for each open referendum the person has not voted in.
 *
 * @param isDelegating true when someone else votes on this person's behalf.
 *   They are then not asked to vote at all.
 */
export function referendumTasks({
  referendums, walletAddress, isDelegating, currentBlock,
}) {
  if (isDelegating || !referendums?.length || !walletAddress) return [];

  return referendums
    .map((referendum) => {
      const voters = [...(referendum.allAye || []), ...(referendum.allNay || [])]
        .map(({ accountId }) => accountId);
      if (includesAddress(voters, walletAddress)) return null;

      const blocksLeft = blocksUntil(numberOf(referendum.status?.end), currentBlock);
      if (blocksLeft != null && blocksLeft <= 0) return null;

      const hash = referendum.imageHash?.toString?.() ?? '';
      const number = numberOf(referendum.index);
      return {
        key: `referendum-${hash || number}`,
        kind: 'Your vote',
        urgency: URGENCY.vote,
        title: motionTitle(referendum.image?.proposal),
        context: `Referendum #${number ?? '?'}`,
        detail: 'Open to every citizen — your merits decide it',
        timeLeft: blocksToText(blocksLeft),
        blocksLeft,
        // The page of a single referendum is found by hash. Without one, open the list.
        route: hash
          ? router.voting.referendumItem.replace(':referendumHash', hash)
          : router.voting.referendum,
      };
    })
    .filter(Boolean);
}

// ---------------------------------------------------------------------------
// 1.2 Turn the data into tasks: the Congress election
// ---------------------------------------------------------------------------

/**
 * A list with the election task, or an empty list when someone has already
 * ranked candidates, nobody is standing, or the end of the term is not known.
 *
 * @param myVotes candidates this person has ranked
 */
export function electionTask({
  electionsInfo, candidates, myVotes, currentBlock,
}) {
  const termDuration = numberOf(electionsInfo?.termDuration);
  if (!termDuration || currentBlock == null) return [];
  if (myVotes?.length || !candidates?.length) return [];

  // The chain counts the votes at every multiple of the term length.
  const blocksLeft = termDuration - (Number(currentBlock) % termDuration);
  return [{
    key: 'congress-election',
    kind: 'Your vote',
    urgency: URGENCY.vote,
    title: 'Congress election',
    context: `${candidates.length} candidate${candidates.length === 1 ? '' : 's'} standing`,
    detail: 'You have not ranked any candidates for this term',
    timeLeft: blocksToText(blocksLeft),
    blocksLeft,
    route: router.voting.candidates,
  }];
}

// ---------------------------------------------------------------------------
// 1.2 Turn the data into tasks: contracts
// ---------------------------------------------------------------------------

/** One task for each contract the person is a party to and has not signed. */
export function contractTasks({ myContracts, walletAddress }) {
  if (!myContracts?.length || !walletAddress) return [];

  return myContracts
    .map((contract) => {
      const { contractId } = contract;
      const parties = contract.parties || [];
      const signed = contract.partiesSignaturesList || [];
      // The list also holds contracts the person only created, and for judges all contracts.
      if (!parties.includes(walletAddress) || signed.includes(walletAddress)) return null;

      const missing = parties.length - signed.length;
      return {
        key: `contract-${contractId}`,
        kind: 'Your signature',
        urgency: URGENCY.sign,
        title: `Contract #${contractId}`,
        context: 'You are a party to it',
        detail: missing > 1
          ? `${missing} parties have still to sign`
          : 'Yours is the last signature it needs',
        timeLeft: null,
        blocksLeft: null,
        route: router.contracts.item.replace(':id', contractId),
      };
    })
    .filter(Boolean);
}

// ---------------------------------------------------------------------------
// 1.3 Put the most pressing first
// ---------------------------------------------------------------------------

/**
 * Tasks sorted by urgency and then by the nearest deadline. Tasks without a
 * deadline come last in their group. Returns a new list.
 */
export function sortTasks(tasks) {
  return [...(tasks || [])].sort((a, b) => {
    if (a.urgency !== b.urgency) return a.urgency - b.urgency;
    if (a.blocksLeft == null && b.blocksLeft == null) return 0;
    if (a.blocksLeft == null) return 1;
    if (b.blocksLeft == null) return -1;
    return a.blocksLeft - b.blocksLeft;
  });
}

// ---------------------------------------------------------------------------
// 3. Draw: texts used by the PendingTasks component
// ---------------------------------------------------------------------------

/** The deadline as text, e.g. "1d 9h left". Null when the task has none. */
export function deadlineText(task) {
  if (task?.blocksLeft == null) return null;
  if (task.blocksLeft <= 0) return 'Time is up';
  return `${blocksToText(task.blocksLeft)} left`;
}

/** True when the deadline is still ahead but less than a day away. */
export function isClosingSoon(task) {
  return task.blocksLeft != null && task.blocksLeft > 0 && task.blocksLeft <= SOON_BLOCKS;
}
