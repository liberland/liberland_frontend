/*
 * Tests that a failed spending request is reported as failed, from the
 * middleware up to the store.
 * Run: yarn jest src/redux
 *
 * The middleware is replaced by an answer prepared in the test.
 */
import { applyMiddleware, combineReducers, createStore } from 'redux';
import createSagaMiddleware from 'redux-saga';
import axios from 'axios';
import { congressActions, ministryFinanceActions } from '../actions';
import congress from '../reducers/congress';
import ministryFinance from '../reducers/ministryFinance';
import { congressSpendingWatcher } from '../sagas/congress';
import { ministryOfFinanceSpendingWatcher } from '../sagas/ministryFinance';
import { requestStatus } from '../selectors';

jest.mock('axios');
// The module opens a connection to the chain when it is used for real.
jest.mock('../../api/nodeRpcCall', () => ({}));

const PAYMENT = ['2026-10-01T12:00:00Z', '5R', 'LLD', '4000', 'Infrastructure', 'Hosting', '-', 'Monthly', '-', 240];

/** Ask for spending and return the store and every action sent. */
async function ask(action, answer) {
  axios.create.mockReturnValue({ get: answer });
  const sent = [];
  const sagas = createSagaMiddleware();
  const record = () => (next) => (item) => { sent.push(item.type); return next(item); };
  const blockchain = (state = { userWalletAddress: '5Me' }) => state;
  const store = createStore(
    combineReducers({ blockchain, congress, ministryFinance }),
    applyMiddleware(record, sagas),
  );
  sagas.run(congressSpendingWatcher);
  sagas.run(ministryOfFinanceSpendingWatcher);
  store.dispatch(action.call());
  await new Promise((resolve) => { setTimeout(resolve, 0); });
  return { state: store.getState(), sent };
}

describe.each([
  ['congress', congressActions.congressSpending, 'congressSpending'],
  ['ministryFinance', ministryFinanceActions.ministryFinanceSpending, 'ministryFinanceSpending'],
])('%s spending', (slice, action, field) => {
  beforeEach(() => { jest.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { jest.restoreAllMocks(); });

  it('keeps the payments, without the heading row', async () => {
    const { state } = await ask(action, async () => ({ data: [['heading'], PAYMENT] }));

    expect(requestStatus(slice, 'spending')(state)).toBe('done');
    expect(state[slice][field].data).toHaveLength(1);
    expect(state[slice][field].data[0]).toMatchObject({ recipient: '5R', project: 'Hosting', amountInUsd: 240 });
  });

  it('is marked as failed instead of empty', async () => {
    // An empty list would tell citizens that nothing was spent.
    const { state, sent } = await ask(action, async () => { throw new Error('service down'); });

    expect(requestStatus(slice, 'spending')(state)).toBe('failed');
    expect(state[slice][field]).toBeNull();
    // The page says so itself; no error window over the whole app.
    expect(sent).toEqual([action.call.toString(), action.failure.toString()]);
  });
});
