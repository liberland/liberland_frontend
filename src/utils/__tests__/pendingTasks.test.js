/*
 * Tests utils/pendingTasks.js: who is asked to do what on the dashboard.
 * Run: yarn jest src/utils/__tests__/pendingTasks.test.js
 *
 * The chain is replaced by plain objects with the few methods the code uses.
 */
import {
  contractTasks,
  deadlineText,
  electionTask,
  isClosingSoon,
  motionTasks,
  referendumTasks,
  sortTasks,
} from '../pendingTasks';

const ME = '5Me';
const number = (value) => ({ toNumber: () => value });
const text = (value) => ({ toString: () => value });

describe('motionTasks', () => {
  /** Seven members, threshold four, current block 500. */
  const tasksFor = ({
    ayes = [], nays = [], end = 1000, ...options
  }) => motionTasks({
    motions: [{
      proposal: text('0xabc'),
      proposalOf: { section: 'council', method: 'setMembers', args: [] },
      voting: {
        index: number(89), threshold: number(4), end: number(end), ayes: ayes.map(text), nays: nays.map(text),
      },
      membersCount: 7,
    }],
    isMember: true,
    walletAddress: ME,
    currentBlock: 500,
    chamber: 'congress',
    ...options,
  });

  it('asks a member who has not voted', () => {
    expect(tasksFor({ ayes: ['5A'], nays: ['5B'] })).toEqual([{
      key: 'congress-vote-0xabc',
      kind: 'Your vote',
      urgency: 1,
      title: 'Set the chamber’s members',
      context: 'Congress motion #89',
      detail: '1 aye · 1 nay · 4 needed',
      timeLeft: '50m',
      blocksLeft: 500,
      route: '/home/congress/motions/0xabc',
    }]);
  });

  it('asks nothing of people who are not members', () => {
    // They can neither vote nor close, so the task would lead nowhere.
    expect(tasksFor({ isMember: false })).toEqual([]);
  });

  it('does not ask again after a vote either way', () => {
    expect(tasksFor({ ayes: [ME] })).toEqual([]);
    expect(tasksFor({ nays: [ME] })).toEqual([]);
  });

  it('drops an undecided motion whose time is up', () => {
    expect(tasksFor({ end: 500 })).toEqual([]);
  });

  it('asks to close a passed motion, even someone who has voted', () => {
    // A passed motion does nothing until a member closes it.
    const [task] = tasksFor({ ayes: [ME, '5A', '5B', '5C'], end: 400 });

    expect(task).toMatchObject({ kind: 'Close & execute', urgency: 0 });
    expect(task.detail).toContain('4 of 4 ayes');
  });

  it('asks to close a rejected motion', () => {
    expect(tasksFor({ nays: ['5A', '5B', '5C', '5D'] })[0].kind).toBe('Close motion');
  });

  it('names and links the Senate', () => {
    const [task] = tasksFor({ chamber: 'senate' });

    expect(task.context).toBe('Senate motion #89');
    expect(task.route).toBe('/home/senate/motions/0xabc');
  });
});

describe('referendumTasks', () => {
  const tasksFor = ({ referendum, ...options } = {}) => referendumTasks({
    referendums: [{
      index: number(12), imageHash: text('0xref'), status: { end: number(1100) }, allAye: [], allNay: [], ...referendum,
    }],
    walletAddress: ME,
    isDelegating: false,
    currentBlock: 500,
    ...options,
  });
  const votedBy = (address) => [{ accountId: text(address) }];

  it('asks a person who has not voted', () => {
    expect(tasksFor({ referendum: { allAye: votedBy('5Other') } })).toEqual([expect.objectContaining({
      kind: 'Your vote', context: 'Referendum #12', timeLeft: '1h', route: '/home/voting/referendum/0xref',
    })]);
  });

  it('does not ask after a vote either way', () => {
    expect(tasksFor({ referendum: { allAye: votedBy(ME) } })).toEqual([]);
    expect(tasksFor({ referendum: { allNay: votedBy(ME) } })).toEqual([]);
  });

  it('does not ask someone whose vote is delegated', () => {
    expect(tasksFor({ isDelegating: true })).toEqual([]);
  });

  it('drops a referendum at its last block', () => {
    expect(tasksFor({ currentBlock: 1099 })).toHaveLength(1);
    expect(tasksFor({ currentBlock: 1100 })).toEqual([]);
  });

  it('asks nothing without a wallet or data', () => {
    expect(tasksFor({ walletAddress: null })).toEqual([]);
    expect(tasksFor({ referendums: undefined })).toEqual([]);
  });

  it('opens the list when the referendum has no hash', () => {
    expect(tasksFor({ referendum: { imageHash: null } })[0].route).toBe('/home/voting/referendum');
  });
});

describe('electionTask', () => {
  const tasksFor = (options) => electionTask({
    electionsInfo: { termDuration: number(1000) }, candidates: [{}, {}], myVotes: [], currentBlock: 2400, ...options,
  });

  it('asks until the end of the current term', () => {
    expect(tasksFor()).toEqual([expect.objectContaining({ context: '2 candidates standing', blocksLeft: 600 })]);
  });

  it('writes a single candidate in the singular', () => {
    expect(tasksFor({ candidates: [{}] })[0].context).toBe('1 candidate standing');
  });

  it('asks nothing after voting, without candidates or without the term', () => {
    expect(tasksFor({ myVotes: [{}] })).toEqual([]);
    expect(tasksFor({ candidates: [] })).toEqual([]);
    expect(tasksFor({ electionsInfo: undefined })).toEqual([]);
    expect(tasksFor({ currentBlock: null })).toEqual([]);
  });
});

describe('contractTasks', () => {
  const tasksFor = (parties, partiesSignaturesList) => contractTasks({
    myContracts: [{ contractId: '41', parties, partiesSignaturesList }], walletAddress: ME,
  });

  it('asks a party who has not signed', () => {
    const [task] = tasksFor([ME, '5B'], ['5B']);

    expect(task.detail).toBe('Yours is the last signature it needs');
    expect(task.route).toBe('/home/contracts/overview/browser/41');
  });

  it('counts the missing signatures', () => {
    expect(tasksFor([ME, '5B', '5C'], [])[0].detail).toBe('3 parties have still to sign');
  });

  it('asks nothing of those who signed or are not a party', () => {
    // The list also holds contracts the person only created.
    expect(tasksFor([ME, '5B'], [ME])).toEqual([]);
    expect(tasksFor(['5B'], [])).toEqual([]);
    expect(tasksFor(null, null)).toEqual([]);
  });
});

describe('sortTasks', () => {
  it('sorts by urgency, then by the nearest deadline, with no deadline last', () => {
    const tasks = [
      { key: 'sign', urgency: 2, blocksLeft: null },
      { key: 'unknown', urgency: 1, blocksLeft: null },
      { key: 'far', urgency: 1, blocksLeft: 900 },
      { key: 'near', urgency: 1, blocksLeft: 5 },
      { key: 'close', urgency: 0, blocksLeft: 9000 },
    ];

    const expected = ['close', 'near', 'far', 'unknown', 'sign'];
    expect(sortTasks(tasks).map(({ key }) => key)).toEqual(expected);
    // The order the tasks arrive in must not matter.
    expect(sortTasks([...tasks].reverse()).map(({ key }) => key)).toEqual(expected);
    // React compares the old list with the new one, so the input must stay as it was.
    expect(tasks[0].key).toBe('sign');
  });
});

describe('deadlines', () => {
  it('writes the time left', () => {
    expect(deadlineText({ blocksLeft: 600 })).toBe('1h left');
    expect(deadlineText({ blocksLeft: 0 })).toBe('Time is up');
    expect(deadlineText({ blocksLeft: null })).toBeNull();
  });

  it('highlights the last day only', () => {
    expect(isClosingSoon({ blocksLeft: 14401 })).toBe(false);
    expect(isClosingSoon({ blocksLeft: 14400 })).toBe(true);
    expect(isClosingSoon({ blocksLeft: 0 })).toBe(false);
    expect(isClosingSoon({ blocksLeft: null })).toBe(false);
  });
});
