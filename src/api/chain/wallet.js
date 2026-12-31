/**
 * A person's money: LLD (the native coin), LLM (merits) and other assets.
 *
 * LLM that takes part in politics is locked in the politipool. Its amount is the weight of a
 * person's vote.
 */
import { IndexHelper } from '../../utils/council/councilEnum';
import { getApi } from './connection';
import { submitExtrinsic } from './transactions';

// LLM is asset number 1 on the chain.
const LLM_ASSET_ID = 1;

// ---- Balances ----

/** Liquid LLM of several addresses, as `{ address: amount }`. Zero for those who hold none. */
export const getLlmBalances = async (addresses) => {
  try {
    const api = await getApi();
    const balances = await api.query.assets.account.multi(addresses.map((a) => [LLM_ASSET_ID, a]));
    return addresses.reduce((acc, addr, idx) => {
      if (balances[idx].isSome) return Object.assign(acc, { [addr]: balances[idx].unwrap().balance });
      return Object.assign(acc, { [addr]: 0 });
    }, {});
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(e);
    throw e;
  }
};

/** Free LLD of several addresses, as `{ address: amount }`. */
export const getLldBalances = async (addresses) => {
  try {
    const api = await getApi();
    const balances = await api.query.system.account.multi(addresses);
    return addresses.reduce((acc, addr, idx) => Object.assign(acc, { [addr]: balances[idx].data.free }), {});
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(e);
    throw e;
  }
};

/**
 * Every balance of one person for the wallet overview.
 *
 * @returns the balances by kind, or an empty object if the chain could not be read
 */
// TODO: Need refactor when blockchain node update
export const getBalanceByAddress = async (address) => {
  try {
    const api = await getApi();
    const [
      LLDData,
      LLMData,
      LLMPolitiPool,
      electionLock,
    ] = await api.queryMulti([
      [api.query.system.account, address],
      [api.query.assets.account, [LLM_ASSET_ID, address]],
      [api.query.llm.llmPolitics, address],
      [api.query.llm.electionlock, address],
    ]);
    const derivedLLDBalances = await api.derive.balances.all(address);
    const LLMPolitiPoolData = LLMPolitiPool.toJSON();
    const LLDWalletData = LLDData.toJSON();
    const LLMWalletData = LLMData.toJSON();

    const LLMBalance = LLMWalletData?.balance ?? '0x0';
    return {
      liberstake: {
        amount: LLMPolitiPoolData,
      },
      polkastake: {
        // Older versions of the chain call the field miscFrozen.
        amount: LLDWalletData.data.frozen ?? LLDWalletData.data.miscFrozen,
      },
      liquidMerits: {
        amount: LLMBalance,
      },
      totalAmount: {
        amount: LLDWalletData.data.free,
      },
      liquidAmount: {
        amount: derivedLLDBalances.availableBalance,
      },
      meritsTotalAmount: {
        amount: LLMBalance,
      },
      electionLock: electionLock.toJSON(),
    };
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(e);
    return {};
  }
};

/** LLM the person has locked in the politipool, which is the weight of their vote. */
export const getPolitipooledLlm = async (walletAddress) => {
  const api = await getApi();
  const politipooled = await api.query.llm.llmPolitics(walletAddress);
  return politipooled.toJSON();
};

// ---- Transfers ----

/** Sends LLD. */
export const sendTransfer = async (recipient, amount, walletAddress) => {
  const api = await getApi();
  const transferExtrinsic = api.tx.balances.transfer(recipient, amount);
  return submitExtrinsic(transferExtrinsic, walletAddress, api);
};

/** Sends an asset other than LLD and LLM. */
export const sendAssetTransfer = async (recipient, amount, walletAddress, assetData) => {
  const api = await getApi();
  const transferExtrinsic = api.tx.assets.transfer(parseInt(assetData.index), recipient, amount);
  return submitExtrinsic(transferExtrinsic, walletAddress, api);
};

/** Sends LLM. */
export const sendTransferLLM = async (recipient, amount, userWalletAddress) => {
  const api = await getApi();
  const transferExtrinsic = api.tx.llm.sendLlm(recipient, amount);
  return submitExtrinsic(transferExtrinsic, userWalletAddress, api);
};

/**
 * Builds a transfer of whichever currency the form selected.
 *
 * @param transfer `{ index, balance, recipient }`. The index is an asset number, or one of the
 *   negative codes in `IndexHelper` for LLD and for LLM that lands in the recipient's politipool.
 */
export const makeTransferExtrinsic = (api, { index, balance, recipient }) => {
  if (index === IndexHelper.LLD) {
    return api.tx.balances.transfer(recipient, balance);
  }
  if (index === IndexHelper.POLITIPOOL_LLM) {
    return api.tx.llm.sendLlmToPolitipool(recipient, balance);
  }
  return api.tx.assets.transfer(parseInt(index), recipient, balance);
};

/**
 * Sends a transfer together with an explanation.
 *
 * Uses `batch`, not `batchAll`: if the remark failed, the transfer before it would still stand.
 */
export const transferWithRemark = async (remarkInfo, transfer, walletAddress) => {
  const api = await getApi();
  const extrinsic = api.tx.utility.batch([
    makeTransferExtrinsic(api, transfer),
    api.tx.llm.remark(remarkInfo),
  ]);
  return submitExtrinsic(extrinsic, walletAddress, api);
};

// ---- Politipool ----

/** Locks LLM in the politipool, which gives the person a vote. */
export const politiPool = async (amount, walletAddress) => {
  const api = await getApi();
  const politiPoolExtrinsic = api.tx.llm.politicsLock(amount);
  return submitExtrinsic(politiPoolExtrinsic, walletAddress, api);
};

/** Starts taking LLM out of the politipool. */
export const unpool = async (walletAddress) => {
  const api = await getApi();
  const unpoolExtrinsic = api.tx.llm.politicsUnlock();
  return submitExtrinsic(unpoolExtrinsic, walletAddress, api);
};
