/**
 * Staking: LLD bonded to secure the chain. A validator runs a node and is paid for it; a nominator
 * lends their LLD to validators and shares the reward.
 *
 * A "stash" is the account that holds the bonded money and the "controller" the one that manages it.
 */
import { addReturns, calcInflation, getBaseInfo } from '../../utils/staking';
import { decodeAndFilter } from '../../utils/identityParser';
import { getApi } from './connection';
import { submitExtrinsic } from './transactions';

// The chain asks for a proof next to the session keys. The app has always sent an empty one.
const EMPTY_PROOF = new Uint8Array();

// ---- List of validators ----

/** Preferences (commission, blocked) of one validator. */
export const getValidator = async (address) => {
  const api = await getApi();
  return api.query.staking.validators(address);
};

/** The elected and the waiting validators, and the number of all of them. */
const readValidatorSets = async (api) => {
  const [elected, waiting, validatorsKeys] = await Promise.all([
    api.derive.staking.electedInfo({
      withController: true,
      withExposure: true,
      withExposureMeta: true,
      withPrefs: true,
      withClaimedRewardsEras: true,
      withLedger: true,
    }),
    api.derive.staking.waitingInfo({ withController: true, withPrefs: true, withLedger: true }),
    api.query.staking.validators.keys(),
  ]);
  return { elected, waiting, numOfValidators: validatorsKeys.length };
};

/**
 * All validators with stake, expected return and preferences. The waiting ones come first.
 */
export const getValidators = async () => {
  const api = await getApi();
  const { elected, waiting, numOfValidators } = await readValidatorSets(api);

  // Expected returns follow from how much of all LLD is staked.
  const totalIssuance = await api.query.balances?.totalIssuance();
  const baseInfo = await getBaseInfo(api, elected, waiting);
  const inflation = calcInflation(totalIssuance, baseInfo?.totalStaked);

  // First the preferences of all validators, then the identities of all of them.
  const validatorsData = await api.queryMulti([
    ...baseInfo.validators.map(({ key }) => [api.query.staking.validators, key]),
    ...baseInfo.validators.map(({ key }) => [api.query.identity.identityOf, key]),
  ]);

  const validatorsWithBaseInfo = inflation?.stakedReturn ? addReturns(inflation, baseInfo) : baseInfo;
  const waitingAddresses = baseInfo.waitingIds.map((account) => account.toString());

  const validators = [];
  validatorsData.forEach((validatorData, index) => {
    const validatorHumanData = validatorData.toHuman();
    const data = validatorData.isSome ? validatorData.unwrap() : null;
    const decodedData = decodeAndFilter(data?.info, ['display']);
    const validatorWithBaseInfo = validatorsWithBaseInfo.validators[index];
    // Skips the whole second half of the answers, so displayName is never filled in.
    if (!validatorWithBaseInfo) return;
    const dataToAdd = {
      ...((validatorHumanData?.commission !== undefined) && { commission: validatorHumanData.commission }),
      ...((validatorHumanData?.blocked !== undefined) && { blocked: validatorHumanData.blocked }),
      ...((decodedData?.display !== undefined) && { displayName: decodedData.display }),
      ...validatorWithBaseInfo,
      isWaiting: waitingAddresses.includes(validatorWithBaseInfo.key),
    };
    validators[index % numOfValidators] = {
      ...validators[index % numOfValidators],
      ...dataToAdd,
    };
  });

  return validators.sort((a, b) => Number(b.isWaiting) - Number(a.isWaiting));
};

/** Addresses of the validators that make blocks in this session. */
export const getSessionValidators = async () => {
  const api = await getApi();
  const rawData = await api.query.session.validators();
  return rawData.map((v) => v.toString());
};

/** Addresses of the validators that will make blocks in the next session. */
export const getNextSessionValidators = async () => {
  const api = await getApi();
  const data = await api.query.session.queuedKeys();
  return data.map(([validator]) => validator.toString());
};

/** Addresses of everyone who offers to be a validator. */
export const getStakingValidators = async () => {
  const api = await getApi();
  const rawData = await api.query.staking.validators.keys();
  return rawData.map((v) => v.args[0].toString());
};

// ---- Nominate ----

/** All nominators with their targets, as storage entries. */
export const getNominators = async () => {
  const api = await getApi();
  return api.query.staking.nominators.entries();
};

/** Validators the person nominates, or an empty list. */
export const getNominatorTargets = async (walletId) => {
  const api = await getApi();
  const nominations = await api.query.staking.nominators(walletId);
  return nominations?.toHuman()?.targets || [];
};

/** Replaces the list of validators the person nominates. */
export const setNominatorTargets = async (payload) => {
  const { newNominatorTargets, walletAddress } = payload;
  const api = await getApi();
  const setNewTargets = await api.tx.staking.nominate(newNominatorTargets);
  return submitExtrinsic(setNewTargets, walletAddress, api);
};

// ---- Read one person's staking ----

/** Bonded amount and what is being unbonded, together with the progress of the current session. */
export const getStakingData = async (walletAddress) => {
  const api = await getApi();
  const [stakingInfo, sessionProgress] = await Promise.all([
    api.derive.staking?.account(walletAddress),
    api.derive.session.progress(),
  ]);

  return { stakingInfo, sessionProgress };
};

/** The staking ledger of a controller account. */
export const getStakingLedger = async (controller) => {
  const api = await getApi();
  return api.query.staking.ledger(controller);
};

/** Where the rewards of a stash are paid. */
export const getStakingPayee = async (stash) => {
  const api = await getApi();

  return api.query.staking.payee(stash);
};

/** How many eras unbonded LLD stays locked. */
export const getStakingBondingDuration = async () => {
  const api = await getApi();
  return api.consts.staking.bondingDuration;
};

/**
 * Calls back with the current era now and on every change.
 *
 * @returns a function that ends the subscription, or null if it could not start
 */
export const subscribeActiveEra = async (onNewEra) => {
  try {
    const api = await getApi();
    const unsub = await api.query.staking.activeEra(onNewEra);
    return unsub;
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('error', e);
  }
  return null;
};

// ---- Rewards and slashes ----

/**
 * Finds validators that have given up staking since they earned the reward.
 *
 * @param validators stash addresses
 */
const findFormerValidators = async (api, validators) => {
  // No controller attached: it is not a stash any more.
  const controllers = await api.query.staking.bonded.multi(validators);
  const withoutController = validators.filter((_, index) => controllers[index].isNone);

  // A controller without a ledger: likewise.
  const withController = validators.filter((_, index) => controllers[index].isSome);
  const ledgers = await api.query.staking.ledger.multi(
    controllers.filter((controller) => controller.isSome).map((controller) => controller.unwrap()),
  );
  const withoutLedger = withController.filter((_, index) => ledgers[index].isNone);

  return [...withoutController, ...withoutLedger];
};

/**
 * Rewards that can still be claimed.
 *
 * The chain may also list rewards from validators that no longer have a stash. Those cannot be
 * claimed and are lost either way, so they are left out.
 *
 * @returns for each account a list of eras, `{ era, validators: { address: reward } }`
 */
export const getStakersRewards = async (accounts) => {
  const api = await getApi();
  const allRewards = await api.derive.staking.stakerRewardsMulti(accounts, false);

  // `flatten` is not standard JavaScript. It comes from babel-polyfill, loaded first in webpack.config.js.
  const rewardingValidators = Array.from(new Set(
    allRewards.flatten().map(({ validators }) => Object.keys(validators)).flatten(),
  ));
  const formerValidators = await findFormerValidators(api, rewardingValidators);

  return allRewards.map((accountRewards) => accountRewards
    .map((eraRewards) => ({
      ...eraRewards,
      validators: Object.fromEntries(
        Object.entries(eraRewards.validators).filter(([validator]) => !formerValidators.includes(validator)),
      ),
    }))
    .filter((eraRewards) => Object.keys(eraRewards.validators).length > 0));
};

/** Claims several rewards at once, each given as `{ validator, era }`. */
export const batchPayoutStakers = async (targets, walletAddress) => {
  const api = await getApi();
  const calls = targets.map(({ validator, era }) => api.tx.staking.payoutStakers(validator, era));
  const extrinsic = api.tx.utility.batch(calls);
  return submitExtrinsic(extrinsic, walletAddress, api);
};

/** Penalties already taken from validators and nominators. */
export const getAppliedSlashes = async () => {
  const api = await getApi();

  return {
    validator: await api.query.staking.validatorSlashInEra.entries(),
    nominator: await api.query.staking.nominatorSlashInEra.entries(),
  };
};

/** Penalties that are decided but not taken yet. */
export const getUnappliedSlashes = async () => {
  const api = await getApi();
  return api.query.staking.unappliedSlashes.entries();
};

// ---- Bond and unbond ----

/** Bonds LLD for the first time. Rewards are added to the stake. */
export const stakingBond = async (value, walletAddress) => {
  const api = await getApi();
  const extrinsic = api.tx.staking.bond(value, 'Staked');
  return submitExtrinsic(extrinsic, walletAddress, api);
};

/** Adds LLD to an existing bond. */
export const stakingBondExtra = async (value, walletAddress) => {
  const api = await getApi();
  const extrinsic = api.tx.staking.bondExtra(value);
  return submitExtrinsic(extrinsic, walletAddress, api);
};

/** Bonds LLD, or adds to what the person has bonded already. */
export const stakeToPolkaBondAndExtra = async (amount, isUserHavePolkaStake, walletAddress) => (
  isUserHavePolkaStake
    ? stakingBondExtra(amount, walletAddress)
    : stakingBond(amount, walletAddress)
);

/** Starts releasing bonded LLD. It becomes available after the bonding duration. */
export const stakingUnbond = async (value, walletAddress) => {
  const api = await getApi();
  return submitExtrinsic(api.tx.staking.unbond(value), walletAddress, api);
};

/**
 * Takes out LLD whose waiting time is over. Throws if the account has no staking ledger.
 */
export const stakingWithdrawUnbonded = async (walletAddress) => {
  const api = await getApi();
  const ledger = await api.query.staking.ledger(walletAddress);
  if (ledger.isNone) throw new Error("Account isn't a stash controller!");

  // The chain wants to know how many penalty periods the account has, the current one included.
  const spans = await api.query.staking.slashingSpans(ledger.unwrap().stash);
  const spanCount = spans.isSome ? spans.unwrap().prior.length + 1 : 0;

  return submitExtrinsic(api.tx.staking.withdrawUnbonded(spanCount), walletAddress, api);
};

/** Changes where rewards are paid. */
export const setStakingPayee = async (destination, walletAddress) => {
  const api = await getApi();
  const extrinsic = api.tx.staking.setPayee(destination);
  return submitExtrinsic(extrinsic, walletAddress, api);
};

// ---- Run a validator ----

/** Tells the chain which node keys belong to this validator. */
export const setSessionKeys = async (keys, walletAddress) => {
  const api = await getApi();
  const extrinsic = api.tx.session.setKeys(keys, EMPTY_PROOF);
  return submitExtrinsic(extrinsic, walletAddress, api);
};

/** Becomes a validator: sets the node keys and the conditions for nominators in one transaction. */
export const stakingValidate = async (commission, blocked, keys, walletAddress) => {
  const api = await getApi();
  const extrinsic = api.tx.utility.batchAll([
    api.tx.session.setKeys(keys, EMPTY_PROOF),
    api.tx.staking.validate({ commission, blocked }),
  ]);
  return submitExtrinsic(extrinsic, walletAddress, api);
};

/** Same as `stakingValidate` for someone who has nothing bonded yet. */
export const bondAndValidate = async (bondValue, payee, commission, blocked, keys, walletAddress) => {
  const api = await getApi();
  const extrinsic = api.tx.utility.batchAll([
    api.tx.staking.bond(bondValue, payee),
    api.tx.session.setKeys(keys, EMPTY_PROOF),
    api.tx.staking.validate({ commission, blocked }),
  ]);
  return submitExtrinsic(extrinsic, walletAddress, api);
};

/** Changes the commission, or whether new nominators are accepted. */
export const updateValidate = async (commission, blocked, walletAddress) => {
  const api = await getApi();
  const validate = api.tx.staking.validate({ commission, blocked });
  return submitExtrinsic(validate, walletAddress, api);
};

/** Stops validating or nominating. The LLD stays bonded. */
export const stakingChill = async (walletAddress) => {
  const api = await getApi();
  const extrinsic = api.tx.staking.chill();
  return submitExtrinsic(extrinsic, walletAddress, api);
};
