/*
 * Tests of staking: rewards that can be claimed, withdrawing and becoming a validator.
 * Run: yarn jest src/api/chain
 *
 * The chain is replaced by fakeChain.js and the wallet by one that signs everything.
 */
// Array.flatten comes from this library in the app too, see webpack.config.js.
import 'babel-polyfill';
import { getApi } from '../connection';
import {
  bondAndValidate, getNominatorTargets, getStakersRewards, getValidators, stakeToPolkaBondAndExtra,
  stakingWithdrawUnbonded,
} from '../staking';
import {
  createFakeChain, none, number, plain, sentCall, some,
} from './fakeChain';

jest.mock('../connection', () => ({ getApi: jest.fn() }));
jest.mock('@polkadot/extension-dapp', () => ({ web3FromAddress: async () => ({ signer: 'wallet' }) }));

beforeEach(() => {
  // Results and errors are also written to the console; here they would only hide the outcome.
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const connectTo = (...args) => {
  const chain = createFakeChain(...args);
  getApi.mockResolvedValue(chain.api);
  return chain;
};

describe('getValidators', () => {
  const validator = (address) => ({
    accountId: address, stakingLedger: { total: some(number(20)) }, validatorPrefs: { commission: some(number(0)) },
  });

  test('puts waiting validators first and adds their conditions', async () => {
    const amount = (value) => Object.assign(number(value), { unwrap: () => number(value) });
    connectTo({
      'derive.staking.electedInfo': { info: [validator('5Elected')] },
      'derive.staking.waitingInfo': { info: [validator('5Waiting')] },
      'staking.validators.keys': ['5Elected', '5Waiting'],
      'balances.totalIssuance': number(1000),
      'staking.activeEra': some({ index: number(5) }),
      'staking.erasStakers': { own: amount(10), total: amount(100) },
      'staking.nominators.entries': [],
      'staking.validators': (address) => plain({ commission: address === '5Elected' ? '5%' : '9%', blocked: false }),
      'identity.identityOf': { ...none, toHuman: () => null },
    });

    const validators = await getValidators();

    expect(validators.map(({ key, isWaiting, commission }) => [key, isWaiting, commission])).toEqual([
      ['5Waiting', true, '9%'], ['5Elected', false, '5%'],
    ]);
  });
});

describe('getNominatorTargets', () => {
  test.each([
    ['the nominated validators', { targets: ['5V'] }, ['5V']],
    ['an empty list for someone who nominates nobody', null, []],
  ])('returns %s', async (_, nominations, expected) => {
    connectTo({ 'staking.nominators': plain(nominations) });

    expect(await getNominatorTargets('5Me')).toEqual(expected);
  });
});

describe('getStakersRewards', () => {
  test('leaves out rewards from validators that are gone', async () => {
    // Such a reward cannot be claimed. One of them in a payout would make the whole payout fail.
    connectTo({
      'derive.staking.stakerRewardsMulti': [[
        { era: 1, validators: { '5Good': 10, '5NoController': 20 } },
        { era: 2, validators: { '5NoLedger': 30 } },
      ]],
      'staking.bonded': (address) => (address === '5NoController' ? none : some(`controller of ${address}`)),
      'staking.ledger': (controller) => (controller === 'controller of 5NoLedger' ? none : some('ledger')),
    });

    expect(await getStakersRewards(['5Me'])).toEqual([[{ era: 1, validators: { '5Good': 10 } }]]);
  });
});

describe('stakeToPolkaBondAndExtra', () => {
  test.each([
    // The chain refuses a second bond, and it refuses to add to a bond that does not exist.
    ['adds to an existing stake', true, ['staking.bondExtra', '5']],
    ['opens a new stake', false, ['staking.bond', '5', 'Staked']],
  ])('%s', async (_, hasStake, call) => {
    const chain = connectTo();

    await stakeToPolkaBondAndExtra('5', hasStake, '5Me');

    expect(sentCall(chain)).toEqual(call);
  });
});

describe('stakingWithdrawUnbonded', () => {
  const LEDGER = { 'staking.ledger': some({ stash: '5Stash' }) };

  test.each([
    ['no penalty periods', none, 0],
    // Two past ones and the current one.
    ['two past penalty periods', some({ prior: [1, 2] }), 3],
  ])('with %s tells the chain their number', async (_, spans, count) => {
    const chain = connectTo({ ...LEDGER, 'staking.slashingSpans': spans });

    await stakingWithdrawUnbonded('5Me');

    expect(sentCall(chain)).toEqual(['staking.withdrawUnbonded', count]);
  });

  test('explains the problem to someone who does not manage a stash', async () => {
    connectTo({ 'staking.ledger': none });

    await expect(stakingWithdrawUnbonded('5Me')).rejects.toThrow("Account isn't a stash controller!");
  });
});

describe('bondAndValidate', () => {
  test('bonds first, then sets the keys, then offers itself', async () => {
    // The chain accepts neither keys nor a validator without a bond.
    const chain = connectTo();

    await bondAndValidate('9', 'Staked', 5, false, '0xkeys', '5Me');

    expect(sentCall(chain)).toEqual(['utility.batchAll', [
      ['staking.bond', '9', 'Staked'],
      ['session.setKeys', '0xkeys', new Uint8Array()],
      ['staking.validate', { commission: 5, blocked: false }],
    ]]);
  });
});
