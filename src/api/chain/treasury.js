/**
 * The treasury: requests for public money that Congress approves, paid out once per spend period.
 */
import { CONGRESS, majorityThreshold, proposeMotion } from './chamber';
import { getApi } from './connection';

// Address of the treasury. It belongs to no person; the chain itself controls it.
const TREASURY_ADDRESS = '5EYCAe5ijiYfyeZ2JJCGq56LmPyNRAKzpG4QkoQkkQNB5e6Z';

// ---- Read ----

/** Requests that wait for approval and those already approved. */
export const getTreasurySpendProposals = async () => {
  const api = await getApi();
  return api.derive.treasury.proposals();
};

/** Number of blocks between two payouts. */
export const getTreasurySpendPeriod = async () => {
  const api = await getApi();
  return api.consts.treasury.spendPeriod;
};

/** Free LLD in the treasury. */
export const getTreasuryBudget = async () => {
  const api = await getApi();
  const balances = await api.derive.balances.account(TREASURY_ADDRESS);
  return balances.freeBalance;
};

// ---- Motions of Congress about the treasury ----

/** Proposes to approve a request. */
export const congressApproveTreasurySpend = async (proposalId, walletAddress) => {
  const api = await getApi();
  const threshold = await majorityThreshold(CONGRESS);
  return proposeMotion(CONGRESS, threshold, api.tx.treasury.approveProposal(proposalId), walletAddress);
};

/** Proposes to take an approval back before the money is paid out. */
export const congressUnapproveTreasurySpend = async (proposalId, walletAddress) => {
  const api = await getApi();
  const threshold = await majorityThreshold(CONGRESS);
  return proposeMotion(CONGRESS, threshold, api.tx.treasury.removeApproval(proposalId), walletAddress);
};

/** Proposes to pay LLD from the treasury without a prior request. */
export const congressSendTreasuryLld = async (transferToAddress, transferAmount, walletAddress) => {
  const api = await getApi();
  const threshold = await majorityThreshold(CONGRESS);
  const spend = api.tx.treasury.spend(transferAmount, transferToAddress);
  return proposeMotion(CONGRESS, threshold, spend, walletAddress);
};
