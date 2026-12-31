/*
 * Tests utils/motions.js: names, effects and status of motions, and the roll call.
 * Run: yarn jest src/utils/__tests__/motions.test.js
 *
 * The chain is replaced by plain objects with the few methods the code uses.
 */
import {
  blocksToText,
  blocksUntil,
  countByStatus,
  describeFate,
  motionTitle,
  readMotion,
  referendumLookup,
  rollCall,
  sortMotionsNewestFirst,
  unwrapCall,
} from '../motions';

const number = (value) => ({ toNumber: () => value });
const text = (value) => ({ toString: () => value, toHuman: () => value });
const call = (section, method, ...args) => ({ section, method, args });

const LAW_ID = { year: number(2026), index: number(4) };
const HASH = { ...text('0xf0964665aaaaaaaa7f29'), eq: (other) => other === HASH };
const LOOKUP = { isLookup: true, asLookup: { hash_: HASH, len: 120 } };

const newLaw = (body = '# Settlement Act\nText') => (
  call('liberlandLegislation', 'addLegislation', text('Law'), LAW_ID, [text(body)])
);
const fromCongress = (inner) => call('councilAccount', 'execute', inner);
const scheduled = (inner) => call('scheduler', 'schedule', number(1), null, number(0), inner);
const batch = (...calls) => call('utility', 'batchAll', calls);

/** Seven members and a threshold of four, unless a test says otherwise. */
const motion = ({
  index = 1, ayes = [], nays = [], end = 1000, proposal = newLaw(),
} = {}) => ({
  proposal: text(`0x${index}`),
  proposalOf: { unwrap: () => proposal },
  voting: {
    unwrap: () => ({
      index: number(index), threshold: number(4), end: number(end), ayes: ayes.map(text), nays: nays.map(text),
    }),
  },
  membersCount: 7,
});

const statusOf = (options, currentBlock = 500) => readMotion(motion(options), currentBlock).status.key;

describe('blocksUntil', () => {
  it('counts the blocks left, and goes negative once the block has passed', () => {
    expect(blocksUntil(700, 500)).toBe(200);
    expect(blocksUntil(400, 500)).toBe(-100);
  });

  it('is unknown while either number is missing', () => {
    // Null and zero differ: zero would mean "ends now".
    expect(blocksUntil(null, 500)).toBeNull();
    expect(blocksUntil(700, null)).toBeNull();
  });
});

describe('blocksToText', () => {
  it.each([
    [1, 'under a minute'],
    [10, '1m'],
    [600, '1h'],
    [610, '1h 1m'],
    [14400, '1d'],
    [14410, '1d'], // minutes are dropped once there are whole days
    [15000, '1d 1h'],
    [432000, '30d'],
    [1000000, '69d 10h'], // longer than a month: months used to be left out
  ])('writes %i blocks as "%s"', (blocks, expected) => {
    expect(blocksToText(blocks)).toBe(expected);
  });

  it('says "ended" at zero and below', () => {
    expect(blocksToText(0)).toBe('ended');
    expect(blocksToText(-5)).toBe('ended');
  });

  it('gives nothing for an unknown number', () => {
    expect(blocksToText(null)).toBeNull();
    expect(blocksToText(NaN)).toBeNull();
  });
});

describe('unwrapCall', () => {
  it('finds the proposal through several wrappers, outermost first', () => {
    const law = newLaw();

    const result = unwrapCall(fromCongress(scheduled(batch(law))));

    expect(result.call).toBe(law);
    expect(result.wrappers).toEqual(['Congress account', 'scheduler', 'batch']);
  });

  it('tells the Senate account from the Congress account', () => {
    expect(unwrapCall(call('senateAccount', 'execute', newLaw())).wrappers).toEqual(['Senate account']);
  });

  it('leaves a batch of several calls alone', () => {
    // None of the calls is the single subject of the motion.
    const several = batch(newLaw(), newLaw());

    expect(unwrapCall(several)).toEqual({ call: several, wrappers: [] });
  });

  it('leaves an empty wrapper and a missing call alone', () => {
    const empty = call('councilAccount', 'execute');

    expect(unwrapCall(empty)).toEqual({ call: empty, wrappers: [] });
    expect(unwrapCall(null)).toEqual({ call: null, wrappers: [] });
  });

  it('stops at a limit instead of opening wrappers forever', () => {
    let deep = newLaw();
    for (let i = 0; i < 20; i += 1) deep = fromCongress(deep);

    expect(unwrapCall(deep).wrappers).toHaveLength(7);
  });
});

describe('motionTitle', () => {
  it.each([
    ['a new law by its heading', newLaw(), 'Settlement Act — new Law 2026/4'],
    ['a new law without a heading', newLaw('Plain text'), 'New legislation Law 2026/4'],
    ['a new law stored as hex', newLaw('0x232048656c6c6f'), 'Hello — new Law 2026/4'],
    ['an amendment',
      call('l', 'amendLegislation', text('Law'), LAW_ID, number(2), text('## Taxes')), 'Taxes — amends Law 2026/4 § 2'],
    ['an amendment without a heading',
      call('l', 'amendLegislation', text('Law'), LAW_ID, number(2), text('x')), 'Amend Law 2026/4 § 2'],
    ['a repeal', call('l', 'repealLegislation', text('Law'), LAW_ID), 'Repeal Law 2026/4'],
    ['a repeal of one section',
      call('l', 'repealLegislationSection', text('Law'), LAW_ID, number(3)), 'Repeal Law 2026/4 § 3'],
    ['a payment in LLD', call('balances', 'transfer', text('5A'), '4000000000000000'), 'Transfer 4,000 LLD'],
    ['a payment in LLM', call('llm', 'sendLlm', text('5A'), '5000000000000'), 'Send 5 LLM'],
    ['a Politipool payment', call('llm', 'sendLlmToPolitipool', text('5A'), '5000000000000'), 'Politipool 5 LLM'],
    ['a transfer of an asset', call('assets', 'transfer', text('7')), 'Transfer asset #7'],
    ['a referendum by its hash', call('democracy', 'externalPropose', LOOKUP), 'Put 0xf0964665…7f29 to referendum'],
    ['a blacklisted proposal', call('democracy', 'blacklist', HASH), 'Blacklist proposal 0xf0964665…7f29'],
    ['several calls by the first', batch(newLaw(), newLaw(), newLaw()), 'Settlement Act — new Law 2026/4 + 2 more'],
    ['an empty batch', batch(), 'Batch of calls'],
    ['a change of members', call('council', 'setMembers'), 'Set the chamber’s members'],
    ['an unknown call by its technical name', call('system', 'setCode'), 'system.setCode'],
    ['a transfer from an unknown module', call('nfts', 'transfer'), 'nfts.transfer'],
    ['a call without a name', {}, 'Unnamed call'],
    ['a missing call', null, 'Unreadable proposal'],
  ])('names %s', (_, proposal, expected) => {
    expect(motionTitle(proposal)).toBe(expected);
  });

  it('names a wrapped motion after what is inside', () => {
    // Otherwise every motion run from the Congress account would have the same title.
    expect(motionTitle(fromCongress(newLaw()))).toBe('Settlement Act — new Law 2026/4');
  });

  it.each([
    ['addLegislation', 'New legislation'],
    ['amendLegislation', 'Amend legislation'],
    ['repealLegislation', 'Repeal legislation'],
    ['repealLegislationSection', 'Repeal a legislation section'],
    ['externalProposeMajority', 'Put a question to referendum'],
    ['batchAll', 'Batch of calls'],
    ['schedule', 'Scheduled call'],
  ])('falls back to a general title when %s has no arguments', (method, expected) => {
    // An exception here would blank the whole list of motions.
    expect(motionTitle(call('any', method))).toBe(expected);
  });
});

describe('referendumLookup', () => {
  it.each([
    'externalPropose', 'externalProposeDefault', 'externalProposeMajority',
  ])('finds the text of %s', (method) => {
    expect(referendumLookup(call('democracy', method, LOOKUP))).toEqual({ hash: HASH, len: 120 });
  });

  it('finds it inside wrappers and in a fast-tracked pair', () => {
    const propose = call('democracy', 'externalPropose', LOOKUP);
    const fastTrack = batch(propose, call('democracy', 'fastTrack', HASH));

    expect(referendumLookup(fromCongress(propose))).toEqual({ hash: HASH, len: 120 });
    expect(referendumLookup(fastTrack)).toEqual({ hash: HASH, len: 120 });
  });

  it('gives nothing for other motions and for broken arguments', () => {
    expect(referendumLookup(newLaw())).toBeNull();
    expect(referendumLookup(call('democracy', 'externalPropose'))).toBeNull();
    expect(referendumLookup(null)).toBeNull();
  });
});

describe('describeFate', () => {
  it.each([
    ['Enacts legislation', newLaw()],
    ['Amends legislation', call('l', 'amendLegislation')],
    ['Repeals legislation', call('l', 'repealLegislation')],
    ['Repeals legislation', call('l', 'repealLegislationSection')],
    ['Public referendum', call('democracy', 'externalProposeMajority', LOOKUP)],
    ['Fast-tracked referendum',
      batch(call('democracy', 'externalPropose', LOOKUP), call('democracy', 'fastTrack', HASH))],
    ['Blacklist', call('democracy', 'blacklist', HASH)],
    ['Pays out LLD', call('balances', 'transfer')],
    ['Pays out LLM', call('llm', 'sendLlm')],
    ['Transfers an asset', call('assets', 'transfer')],
    ['On-chain remark', call('llm', 'remark')],
    ['Scheduled action', call('scheduler', 'schedule')],
    ['Executes from the treasury account', call('councilAccount', 'execute')],
    ['Direct execution', call('system', 'setCode')],
    ['Unknown', null],
  ])('says "%s" (%#)', (label, proposal) => {
    expect(describeFate(proposal).label).toBe(label);
  });

  it('describes the inner call and adds how it is carried out', () => {
    const fate = describeFate(fromCongress(scheduled(newLaw())));

    expect(fate.label).toBe('Enacts legislation');
    expect(fate.detail).toBe(
      'If it passes, the legislation is written to chain immediately. '
      + 'Carried out through the Congress account, then the scheduler.',
    );
  });
});

describe('readMotion', () => {
  it('passes exactly at the threshold, not one vote below', () => {
    expect(statusOf({ ayes: ['a', 'b', 'c'] })).toBe('voting');
    expect(statusOf({ ayes: ['a', 'b', 'c', 'd'] })).toBe('passing');
  });

  it('is rejected once the remaining members cannot reach the threshold', () => {
    // Seven members, four needed: with three against, the other four still can.
    expect(statusOf({ nays: ['a', 'b', 'c'] })).toBe('voting');
    expect(statusOf({ nays: ['a', 'b', 'c', 'd'] })).toBe('rejecting');
  });

  it('expires at its last block', () => {
    expect(statusOf({ end: 501 })).toBe('voting');
    expect(statusOf({ end: 500 })).toBe('expired');
  });

  it('stays decided after the voting period ends', () => {
    // Someone still has to close it, so it must not be shown as merely expired.
    expect(statusOf({ ayes: ['a', 'b', 'c', 'd'], end: 400 })).toBe('passing');
  });

  it('does not call a motion expired before the current block is known', () => {
    const result = readMotion(motion({ end: 400 }), null);

    expect(result.status.key).toBe('voting');
    expect(result.timeLeft).toBeNull();
  });

  it('accepts a call and votes that are already unwrapped', () => {
    const raw = motion({ index: 9, ayes: ['a'] });

    const result = readMotion({
      ...raw, proposalOf: raw.proposalOf.unwrap(), voting: raw.voting.unwrap(),
    }, 500);

    expect(result).toMatchObject({
      hash: '0x9', index: 9, threshold: 4, seats: 7, blocksLeft: 500, title: 'Settlement Act — new Law 2026/4',
    });
  });
});

describe('lists of motions', () => {
  it('puts the highest motion number first', () => {
    // The chain returns motions in storage order, which is not chronological.
    const sorted = sortMotionsNewestFirst([motion({ index: 3 }), motion({ index: 11 }), motion({ index: 7 })], 500);

    expect(sorted.map(({ index }) => index)).toEqual([11, 7, 3]);
  });

  it('counts motions by status and in total', () => {
    const read = sortMotionsNewestFirst([motion(), motion({ end: 1 }), motion({ end: 2 })], 500);

    expect(countByStatus(read)).toEqual({ voting: 1, expired: 2, all: 3 });
  });

  it('copes with no motions', () => {
    expect(sortMotionsNewestFirst(undefined, 500)).toEqual([]);
    expect(countByStatus([])).toEqual({});
  });
});

describe('rollCall', () => {
  const MEMBERS = [
    { member: '5Zed', identity: null },
    { member: '5Bob', identity: { identity: { name: 'bob' } } },
    { member: '5Ada', identity: { identity: { legal: 'Ada L.', name: 'ada' } } },
    { member: '5Cid', identity: { identity: { legal: 'Cid H.' } } },
  ];
  const votes = (ayes, nays) => ({ ayes: ayes.map(text), nays: nays.map(text) });

  it('lists everyone, grouped by vote, including those who have not voted', () => {
    const { rows, counts } = rollCall(votes(['5Cid'], ['5Bob']), MEMBERS);

    expect(rows.map(({ address, vote }) => [address, vote])).toEqual([
      ['5Cid', 'aye'], ['5Bob', 'nay'], ['5Ada', 'none'], ['5Zed', 'none'],
    ]);
    expect(counts).toEqual({ aye: 1, nay: 1, none: 2 });
  });

  it('prefers the legal name and leaves an unknown name empty', () => {
    const { rows } = rollCall(votes([], []), MEMBERS);

    expect(rows.map(({ name }) => name)).toEqual(['Ada L.', 'bob', 'Cid H.', null]);
  });

  it('keeps a vote of someone missing from the member list', () => {
    // Dropping it would make the counts differ from the vote bar on the same card.
    const { rows, counts } = rollCall(votes(['5Gone'], []), MEMBERS);

    expect(counts.aye).toBe(1);
    expect(rows[0]).toEqual({
      address: '5Gone', name: null, vote: 'aye', isMember: false,
    });
  });

  it('is empty until members or votes arrive', () => {
    expect(rollCall(null, undefined).rows).toEqual([]);
  });
});
