/*
 * Tests utils/republicLive.js: the rows of the "The republic, live" panel.
 * Run: yarn jest src/utils/__tests__/republicLive.test.js
 *
 * The chain and the middleware are replaced by plain objects.
 */
import {
  formatPercent, readFigures, readScheduledCalls, readSpending,
} from '../republicLive';

const REMARK = { section: 'llm', method: 'remark', args: [] };

describe('readScheduledCalls', () => {
  const at = (block, extra) => ({ blockNumber: { toNumber: () => block }, idx: 0, ...extra });

  it('names the call and says when it runs', () => {
    expect(readScheduledCalls([at(1100, { preimage: REMARK, sectionType: 'council' })], 500)).toEqual([{
      key: '1100-0', block: 1100, blocksLeft: 600, title: 'Treasury remark', origin: 'council', when: '1h',
    }]);
  });

  it('keeps a call that is too large to download', () => {
    // Its block is still known, and leaving it out would hide that something is coming.
    expect(readScheduledCalls([at(600)], 500)[0].title).toBe('A scheduled call');
  });

  it('sorts by block, drops what has run and stops at the limit', () => {
    const calls = [at(900), at(500), at(501), at(700)];

    expect(readScheduledCalls(calls, 500, 2).map(({ block }) => block)).toEqual([501, 700]);
  });

  it('keeps everything while the current block is unknown', () => {
    expect(readScheduledCalls([at(1)], null)).toHaveLength(1);
  });

  it('is empty before the list arrives', () => {
    expect(readScheduledCalls(undefined, 500)).toEqual([]);
  });
});

describe('readSpending', () => {
  const DATE = new Date('2026-10-01T12:00:00Z');
  const payment = (changes) => ({
    timestamp: DATE,
    recipient: '5R',
    asset: 'LLD',
    value: '4000000000000000',
    category: 'Infrastructure',
    project: 'Hosting',
    description: 'Monthly',
    amountInUsd: '240',
    ...changes,
  });
  const read = (changes) => readSpending({ data: [payment(changes)] })[0];

  it('shows the amount, its dollar value and its purpose', () => {
    expect(read()).toEqual({
      key: `${DATE.getTime()}-0`,
      date: DATE,
      amount: '4,000 LLD',
      usd: '240',
      what: 'Hosting · Infrastructure',
      recipient: '5R',
    });
  });

  it('uses the description when project and category are empty', () => {
    // The record marks an empty field with a dash.
    expect(read({ project: '-', category: '-' }).what).toBe('Monthly');
    expect(read({ project: '-', category: '-', description: '-' }).what).toBeNull();
  });

  it('cuts a long purpose at its end', () => {
    const { what } = read({ project: 'x'.repeat(60) });

    expect(what).toBe(`${'x'.repeat(43)}…`);
  });

  it('gives no amount for other assets, because their decimals are not known', () => {
    expect(read({ asset: '7' }).amount).toBeNull();
  });

  it('skips empty rows and rows without a value', () => {
    expect(readSpending([payment({ value: '-' }), null, payment()])).toHaveLength(1);
  });

  it('stops at the limit', () => {
    expect(readSpending([payment(), payment(), payment()], 2)).toHaveLength(2);
  });

  it('gives payments with the same time different keys', () => {
    const [first, second] = readSpending([payment(), payment()]);

    expect(first.key).not.toBe(second.key);
  });

  it('is empty before the record arrives', () => {
    expect(readSpending(null)).toEqual([]);
  });
});

describe('readFigures', () => {
  const valuesOf = (finances) => Object.fromEntries(readFigures(finances).map(({ key, value }) => [key, value]));

  it('writes every figure in its own unit', () => {
    // The total arrives in whole LLD, the rewards in the smallest unit.
    expect(valuesOf({
      stakerApyWeeklyPayouts: 0.1234,
      inflation: 0.07,
      totalLld: 21000000,
      lastWeekStakersRewards: '5000000000000',
      lastWeekCongressRewards: '1000000000000',
    })).toEqual({
      apy: '12.34%', inflation: '7%', total: '21,000,000', stakers: '5 LLD', congress: '1 LLD',
    });
  });

  it('leaves out what did not arrive but keeps a zero', () => {
    expect(valuesOf({ inflation: 0 })).toEqual({ inflation: '0%' });
    expect(readFigures(null)).toEqual([]);
  });
});

describe('formatPercent', () => {
  it('rounds to two decimals and leaves a missing value empty', () => {
    expect(formatPercent(0.123456)).toBe('12.35%');
    expect(formatPercent(null)).toBeNull();
  });
});
