/*
 * The "The republic, live" panel on the dashboard: turns raw data into rows ready to draw.
 *
 * Three readings: what the scheduler will run next, what the Congress treasury
 * paid out, and the weekly figures. Used by hooks/useRepublicLive.js, which
 * fetches the data. Nothing here fetches or changes anything.
 */
import { blocksToText, blocksUntil, motionTitle } from './motions';
import { formatAssets, formatCustom, formatDollars } from './walletHelpers';

/** What the spending record contains where nothing was filled in. */
const NOT_RECORDED = '-';

/** Decimal places of LLD and LLM: one coin is 10^12 of the smallest unit. */
const COIN_DECIMALS = 12;

/** Longest payment description, in characters, that still fits on one row. */
const DESCRIPTION_LENGTH = 44;

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/**
 * Cut a sentence from its end.
 * The shared `truncate` cuts from the middle. That suits addresses, but here it
 * would drop the words that carry the meaning.
 */
const shorten = (text, max) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);

/** The value, or null when the spending record has nothing filled in. */
const recorded = (value) => (value && value !== NOT_RECORDED ? value : null);

/** A fraction as a percentage with at most two decimals: 0.1234 -> "12.34%". Null stays null. */
export function formatPercent(value) {
  if (value == null) return null;
  return `${Math.round(10000 * value) / 100}%`;
}

/** An amount in the smallest unit as "5,120 LLD". Null when the figure did not arrive. */
const formatReward = (amount) => (amount != null ? `${formatDollars(amount)} LLD` : null);

// ---------------------------------------------------------------------------
// 2.2 Turn the data into rows: calls the scheduler will run
// ---------------------------------------------------------------------------

/**
 * Calls the scheduler has yet to run, soonest first.
 *
 * @param scheduledCalls list from `getScheduledCalls`, or nothing while it loads
 * @param currentBlock   current block number, or null when not known yet
 * @param limit          how many rows to return at most
 */
export function readScheduledCalls(scheduledCalls, currentBlock, limit = 5) {
  if (!scheduledCalls?.length) return [];

  return scheduledCalls
    .map((item) => {
      const block = item.blockNumber?.toNumber?.() ?? Number(item.blockNumber);
      const blocksLeft = Number.isFinite(block) ? blocksUntil(block, currentBlock) : null;

      // Large calls are not downloaded with the list, so there may be nothing
      // to take a name from. The row stays, because its block is still known.
      const call = item.preimage || item.proposal || null;

      return {
        key: `${block}-${item.idx ?? 0}`,
        block,
        blocksLeft,
        title: call ? motionTitle(call) : 'A scheduled call',
        origin: item.sectionType || null,
        when: blocksLeft != null && blocksLeft > 0 ? blocksToText(blocksLeft) : null,
      };
    })
    // Drop what has already run. Without a current block we cannot tell, so keep it.
    .filter((item) => item.blocksLeft == null || item.blocksLeft > 0)
    .sort((a, b) => a.block - b.block)
    .slice(0, limit);
}

// ---------------------------------------------------------------------------
// 2.2 Turn the data into rows: payments from the Congress treasury
// ---------------------------------------------------------------------------

/** What a payment was for: project and category, or else its description. Null when none is filled in. */
function describePayment(payment) {
  const purpose = [payment.project, payment.category].filter(recorded).join(' · ');
  const text = purpose || recorded(payment.description);
  return text ? shorten(text, DESCRIPTION_LENGTH) : null;
}

/** An amount such as "4,000 LLD", or null for other assets, whose decimals are not known here. */
function paymentAmount({ asset, value }) {
  if (asset !== 'LLD' && asset !== 'LLM') return null;
  return `${formatAssets(value, COIN_DECIMALS)} ${asset}`;
}

/**
 * The first payments of the spending record, in the order the service sent them.
 * They are not sorted here.
 *
 * @param spending `{ data: rows }` as the store keeps it, or the rows themselves
 * @param limit    how many rows to return at most
 */
export function readSpending(spending, limit = 5) {
  const payments = spending?.data || spending;
  if (!payments?.length) return [];

  return payments
    .filter((payment) => payment && payment.value !== NOT_RECORDED)
    .slice(0, limit)
    .map((payment, position) => {
      const date = payment.timestamp instanceof Date ? payment.timestamp : null;
      return {
        // Several payments can share one timestamp, so the position is part of the key.
        key: `${date ? date.getTime() : position}-${position}`,
        date,
        amount: paymentAmount(payment),
        usd: recorded(payment.amountInUsd),
        what: describePayment(payment),
        recipient: payment.recipient !== NOT_RECORDED ? payment.recipient : null,
      };
    });
}

// ---------------------------------------------------------------------------
// 2.2 Turn the data into rows: weekly figures
// ---------------------------------------------------------------------------

/**
 * The weekly figures. One that did not arrive is left out, so the panel never
 * shows an empty figure. Zero is a real value and stays.
 *
 * @param finances answer of the middleware's `/v1/lld-stats`, or null
 */
export function readFigures(finances) {
  if (!finances) return [];

  return [
    {
      key: 'apy',
      label: 'Staker APY',
      value: formatPercent(finances.stakerApyWeeklyPayouts),
      note: 'From last week’s payouts',
    },
    {
      key: 'inflation',
      label: 'Inflation',
      value: formatPercent(finances.inflation),
      note: 'Annualised',
    },
    {
      key: 'total',
      label: 'Total LLD',
      // Zero decimals: the service sends whole LLD here, unlike the rewards below.
      value: finances.totalLld != null ? formatCustom(finances.totalLld, 0) : null,
      note: 'In existence',
    },
    {
      key: 'stakers',
      label: 'Paid to stakers',
      value: formatReward(finances.lastWeekStakersRewards),
      note: 'Last week',
    },
    {
      key: 'congress',
      label: 'Paid to Congress',
      value: formatReward(finances.lastWeekCongressRewards),
      note: 'Last week',
    },
  ].filter((figure) => figure.value != null);
}
