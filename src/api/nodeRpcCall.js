/**
 * The door to the chain. Screens and sagas import every function that reads the blockchain or sends
 * a transaction from this file.
 *
 * The work is done in `chain/`, one file per area. The README draws how they fit together under "How
 * the program works: the chain layer".
 *
 * What holds everywhere:
 * - Functions that read return data and never ask for a signature.
 * - Functions that change something send a transaction. The person confirms it in their wallet, and
 *   the promise settles as described at `submitExtrinsic` in chain/transactions.js.
 * - Amounts are whole numbers in the smallest unit of the currency.
 *
 * Tests replace this whole file with a fake, so its path and names must stay as they are.
 */

// ---- The chain itself ----
export {
  subscribeBestBlockNumber,
  getBlockEvents,
  getPalletIds,
} from './chain/blocks';

// ---- People ----
export {
  getIdentity,
  getIdentities,
  getIdentitiesNames,
  fetchPendingIdentities,
  getUserRoleRpc,
  getCitizenCount,
  setIdentity,
  provideJudgementAndAssets,
} from './chain/identity';

// ---- Money ----
export {
  getLlmBalances,
  getLldBalances,
  getBalanceByAddress,
  sendTransfer,
  sendAssetTransfer,
  sendTransferLLM,
  transferWithRemark,
  politiPool,
  unpool,
} from './chain/wallet';
export {
  encodeRemarkUser,
  encodeRemark,
  decodeRemark,
} from './chain/remarks';
export {
  getAssetData,
  getAssetDetails,
  getAdditionalAssets,
  createOrUpdateAsset,
  mintAsset,
} from './chain/assets';

// ---- Companies ----
export {
  getOfficialRegistryEntries,
  getCompanyRequest,
  getCompanyRegistration,
  getOfficialUserRegistryEntries,
  fetchCompanyRequests,
  requestCompanyRegistration,
  requestEditCompanyRegistration,
  requestUnregisterCompanyRegistration,
  cancelCompanyRequest,
  registerCompany,
  unregisterCompany,
  setRegisteredCompanyData,
} from './chain/companies';

// ---- Staking ----
export {
  getValidator,
  getValidators,
  getSessionValidators,
  getNextSessionValidators,
  getStakingValidators,
  getNominators,
  getNominatorTargets,
  setNominatorTargets,
  getStakingData,
  getStakingLedger,
  getStakingPayee,
  getStakingBondingDuration,
  subscribeActiveEra,
  getStakersRewards,
  batchPayoutStakers,
  getAppliedSlashes,
  getUnappliedSlashes,
  stakeToPolkaBondAndExtra,
  stakingBond,
  stakingBondExtra,
  stakingUnbond,
  stakingWithdrawUnbonded,
  setStakingPayee,
  setSessionKeys,
  stakingValidate,
  bondAndValidate,
  updateValidate,
  stakingChill,
} from './chain/staking';

// ---- Referenda and laws ----
export {
  getDemocracyReferendums,
  voteOnReferendum,
  delegateDemocracy,
  undelegateDemocracy,
} from './chain/democracy';
export {
  getLegislation,
  castVetoForLegislation,
  revertVetoForLegislation,
  congressProposeLegislation,
  congressRepealLegislation,
  congressAmendLegislation,
} from './chain/legislation';
export {
  submitProposal,
  citizenProposeRepealLegislation,
  proposeAmendLegislation,
  congressProposeLegislationViaReferendum,
  congressProposeRepealLegislation,
  congressAmendLegislationViaReferendum,
  congressDemocracyBlacklist,
} from './chain/referendumProposals';
export {
  fetchPreimage,
  decodeCall,
  getPreImage,
  getScheduledCalls,
} from './chain/scheduledCalls';

// ---- Congress, Senate and public money ----
export {
  getCongressMembers,
  getCongressCandidates,
  getRunnersUp,
  getCongressMembersWithIdentity,
  voteForCongress,
  applyForCongress,
  renounceCandidacy,
  getMotions,
  voteAtMotions,
  closeCongressMotion,
} from './chain/congress';
export {
  getSenateMembers,
  getSenateMotions,
  matchScheduledWithSenateMotions,
  senateProposeCancel,
  senateVoteAtMotions,
  closeSenateMotion,
} from './chain/senate';
export {
  congressSenateSendLlm,
  congressSenateSendLld,
  congressSenateSendLlmToPolitipool,
  congressSenateSendAssets,
  congressProposeBudget,
  getClerksMinistryFinance,
} from './chain/officeSpending';
export {
  getTreasurySpendProposals,
  getTreasurySpendPeriod,
  getTreasuryBudget,
  congressApproveTreasurySpend,
  congressUnapproveTreasurySpend,
  congressSendTreasuryLld,
} from './chain/treasury';

// ---- Exchange ----
// The circle with dexFormatter is explained in chain/dex.js.
// eslint-disable-next-line import/no-cycle
export {
  getSwapPriceExactTokensForTokens,
  getSwapPriceTokensForExactTokens,
  getDexReserves,
  getLiquidityWithdrawalFee,
  getLpTokensOwnedByAddress,
  getDexPools,
  getDexPoolsExtendData,
  swapExactTokensForTokens,
  swapTokensForExactTokens,
  createNewPool,
  addLiquidity,
  removeLiquidity,
} from './chain/dex';

// ---- Contracts ----
export {
  getSignaturesForContracts,
  getSingleContract,
  getAllContracts,
  getAllJudges,
  getIsUserJudges,
  createContract,
  signContractAsParty,
  signContractAsJudge,
  removeContract,
} from './chain/contracts';

// ---- NFTs and land ----
export {
  getAllNfts,
  getUserNfts,
  getUserCollection,
  createCollectionNfts,
  mintNFT,
  setMetadataNFT,
  setAttributes,
  destroyNFT,
  sellNFT,
  bidNFT,
  transferNFT,
} from './chain/nfts';
export {
  getLandNFTMetadataJson,
  setLandNFTMetadata,
} from './chain/land';
