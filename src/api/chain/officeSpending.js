/**
 * Payments from public money: the accounts of Congress, the Senate and the Ministry of Finance.
 *
 * Every payment carries a remark that explains it, and `batchAll` makes sure neither goes through
 * without the other.
 */
import { OfficeType } from '../../utils/officeTypeEnum';
import {
  CONGRESS, SENATE, buildMotion, majorityThreshold, proposeMotion,
} from './chamber';
import { getApi } from './connection';
import { submitExtrinsic } from './transactions';
import { makeTransferExtrinsic } from './wallet';

const withRemark = (api, payment, remarkInfo) => (
  api.tx.utility.batchAll([payment, api.tx.llm.remark(remarkInfo)])
);

/**
 * Plans payments from the Congress account for a later block. Until then the Senate can cancel
 * them, see `senateProposeCancel`.
 *
 * The two fixed values are the scheduler's: do not repeat (null), highest priority (0).
 */
const scheduleFromCongress = (api, executionBlock, payments) => (
  api.tx.councilAccount.execute(api.tx.scheduler.schedule(executionBlock, null, 0, payments))
);

// ---- How each office spends ----

/** Congress votes on the payment, which then waits for its block. */
const congressProposeSpend = async ({
  walletAddress, spendProposal, remarkInfo, executionBlock,
}) => {
  const api = await getApi();
  const threshold = await majorityThreshold(CONGRESS);
  const motion = scheduleFromCongress(api, executionBlock, withRemark(api, spendProposal, remarkInfo));
  return proposeMotion(CONGRESS, threshold, motion, walletAddress);
};

/** The Senate votes on the payment, which is made as soon as the motion is closed. */
const senateProposeSpend = async ({ walletAddress, spendProposal, remarkInfo }) => {
  const api = await getApi();
  const motion = api.tx.senateAccount.execute(withRemark(api, spendProposal, remarkInfo));
  const threshold = await majorityThreshold(SENATE);
  return proposeMotion(SENATE, threshold, motion, walletAddress);
};

/** A clerk of the ministry pays at once, without a vote. */
const ministryFinanceSpend = async ({ walletAddress, spendProposal, remarkInfo }) => {
  const api = await getApi();
  const extrinsic = api.tx.ministryOfFinanceOffice.execute(withRemark(api, spendProposal, remarkInfo));
  return submitExtrinsic(extrinsic, walletAddress, api);
};

const SPEND_BY_OFFICE = {
  [OfficeType.CONGRESS]: congressProposeSpend,
  [OfficeType.SENATE]: senateProposeSpend,
  [OfficeType.MINISTRY_FINANCE]: ministryFinanceSpend,
};

/** Hands a payment to the office that makes it. Throws for an unknown office. */
const spendFromOffice = async ({
  walletAddress, remarkInfo, executionBlock, officeType,
}, spendProposal) => {
  const proposeSend = SPEND_BY_OFFICE[officeType];
  return proposeSend({
    walletAddress, spendProposal, remarkInfo, executionBlock,
  });
};

// ---- One payment ----
//
// All four take the same object: { walletAddress, transferToAddress, transferAmount, remarkInfo,
// executionBlock, officeType }. Only Congress uses the execution block.

export const congressSenateSendLlm = async (payment) => {
  const api = await getApi();
  return spendFromOffice(payment, api.tx.llm.sendLlm(payment.transferToAddress, payment.transferAmount));
};

export const congressSenateSendLld = async (payment) => {
  const api = await getApi();
  return spendFromOffice(payment, api.tx.balances.transfer(payment.transferToAddress, payment.transferAmount));
};

/** Sends LLM that lands locked in the recipient's politipool. */
export const congressSenateSendLlmToPolitipool = async (payment) => {
  const api = await getApi();
  return spendFromOffice(
    payment,
    api.tx.llm.sendLlmToPolitipool(payment.transferToAddress, payment.transferAmount),
  );
};

/** Sends any other asset, given by `payment.assetData.index`. */
export const congressSenateSendAssets = async (payment) => {
  const api = await getApi();
  return spendFromOffice(payment, api.tx.assets.transfer(
    parseInt(payment.assetData.index),
    payment.transferToAddress,
    payment.transferAmount,
  ));
};

// ---- Many payments at once ----

/**
 * Proposes a whole list of payments from the Congress account as one motion.
 *
 * Unlike `proposeMotion`, it always sends the vote too, even when Congress has a single member and
 * the motion is carried out without one.
 *
 * @param itemsCouncilPropose list of `{ transfer: { index, balance, recipient }, remark }`
 */
export const congressProposeBudget = async ({
  walletAddress, itemsCouncilPropose, executionBlock,
}) => {
  const api = await getApi();
  const payments = api.tx.utility.batchAll(itemsCouncilPropose.flatMap(({ transfer, remark }) => [
    makeTransferExtrinsic(api, transfer),
    api.tx.llm.remark(remark),
  ]));
  const threshold = await majorityThreshold(CONGRESS);
  const motion = await buildMotion(CONGRESS, threshold, scheduleFromCongress(api, executionBlock, payments));
  return submitExtrinsic(api.tx.utility.batchAll(motion), walletAddress, api);
};

// ---- Ministry of Finance ----

/** Addresses of the clerks who may spend for the ministry, or null if there are none. */
export const getClerksMinistryFinance = async () => {
  const api = await getApi();
  const keys = await api.query.ministryOfFinanceOffice.clerks.keys();
  if (keys.length < 1) {
    return null;
  }
  return keys.map((item) => item.args.toString());
};
