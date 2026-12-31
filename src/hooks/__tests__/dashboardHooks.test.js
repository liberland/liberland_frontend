/*
 * Tests the two hooks that fetch data for the dashboard.
 * Run: yarn jest src/hooks
 *
 * The store is a plain object the test replaces. It records the requests the
 * hooks make and never answers them, so nothing reaches the network.
 */
import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import usePendingTasks from '../usePendingTasks';
import useRepublicLive from '../useRepublicLive';

// The module opens a connection to the chain when it is used for real.
jest.mock('../../api/nodeRpcCall', () => ({}));

const ME = '5Me';
const EMPTY = {
  blockchain: { userWalletAddress: ME, currentBlockNumber: 500 },
  democracy: { democracy: {}, gettingDemocracyInfo: false },
  congress: {
    motions: [], members: [], congressSpending: null, loading: false,
  },
  senate: { motions: [], members: [] },
  contracts: { myContracts: null },
  finances: { finances: null, loading: false },
};

/** Run a hook over a state. `setState` replaces the state as if an answer arrived. */
function runHook(hook, initialState) {
  const requests = [];
  const store = createStore((state, action) => {
    if (action.type === 'SET') return action.state;
    if (!action.type.startsWith('@@')) requests.push(action.type);
    return state;
  }, initialState);
  // eslint-disable-next-line react/prop-types
  const wrapper = ({ children }) => <Provider store={store}>{children}</Provider>;
  const { result } = renderHook(hook, { wrapper });
  return { result, requests, setState: (state) => act(() => { store.dispatch({ type: 'SET', state }); }) };
}

describe('usePendingTasks', () => {
  it('does not fetch motions for someone outside both chambers', () => {
    // Each motion takes a query, and this person could not act on any of them.
    const { requests } = runHook(usePendingTasks, EMPTY);

    expect(requests).toEqual([
      'GET_DEMOCRACY/call', 'GET_MEMBERS/call', 'SENATE_GET_MEMBERS/call', 'GET_MY_CONTRACTS/CALL',
    ]);
  });

  it('fetches the motions of the chamber the person sits in', () => {
    const { requests, setState } = runHook(usePendingTasks, EMPTY);

    setState({ ...EMPTY, congress: { ...EMPTY.congress, members: [{ member: ME }] } });
    expect(requests).toContain('GET_MOTIONS/call');
    expect(requests).not.toContain('SENATE_GET_MOTIONS/call');

    setState({ ...EMPTY, senate: { ...EMPTY.senate, members: [{ member: ME }] } });
    expect(requests).toContain('SENATE_GET_MOTIONS/call');
  });

  /** The state of the store after the given requests ended this way. */
  const after = (statuses, changes = {}) => ({
    ...EMPTY,
    ...changes,
    democracy: { ...EMPTY.democracy, ...changes.democracy, requests: { democracy: statuses.democracy } },
    congress: {
      ...EMPTY.congress,
      ...changes.congress,
      requests: { members: statuses.congressMembers, motions: statuses.congressMotions },
    },
    senate: { ...EMPTY.senate, requests: { members: statuses.senateMembers } },
    contracts: { ...EMPTY.contracts, ...changes.contracts, requests: { myContracts: statuses.contracts } },
  });
  const ALL_DONE = {
    democracy: 'done', congressMembers: 'done', senateMembers: 'done', contracts: 'done',
  };
  const REFERENDA = { democracy: { democracy: { democracy: { crossReferencedReferendumsData: [] } } } };

  it.each(['democracy', 'congressMembers', 'senateMembers', 'contracts'])(
    'is loading until %s has answered',
    (missing) => {
      // With one answer missing, "nothing is waiting on you" could be untrue.
      const state = after({ ...ALL_DONE, [missing]: 'loading' }, REFERENDA);

      expect(runHook(usePendingTasks, state).result.current).toMatchObject({ isLoading: true, hasFailed: false });
    },
  );

  it('is ready once everything has answered', () => {
    const { result } = runHook(usePendingTasks, after(ALL_DONE, REFERENDA));

    expect(result.current).toMatchObject({ isLoading: false, hasFailed: false, tasks: [] });
  });

  it('is loading before any request has been sent', () => {
    // The first drawing happens before the requests go out.
    expect(runHook(usePendingTasks, EMPTY).result.current.isLoading).toBe(true);
  });

  it('waits for motions of a chamber only when the person sits in it', () => {
    const asMember = { ...REFERENDA, congress: { members: [{ member: ME }] } };

    expect(runHook(usePendingTasks, after(ALL_DONE, asMember)).result.current.isLoading).toBe(true);
    expect(runHook(usePendingTasks, after({ ...ALL_DONE, congressMotions: 'done' }, asMember)).result.current.isLoading)
      .toBe(false);
  });

  it('shows known tasks while the rest is loading', () => {
    const contracts = { myContracts: [{ contractId: '1', parties: [ME] }] };

    const { result } = runHook(usePendingTasks, after({ contracts: 'done' }, { contracts }));

    expect(result.current.isLoading).toBe(true);
    expect(result.current.tasks.map(({ key }) => key)).toEqual(['contract-1']);
  });

  it('says when something could not be read', () => {
    const failed = after({ ...ALL_DONE, contracts: 'failed' }, REFERENDA);
    // A failed chain query ends as a success without the referenda.
    const withoutReferenda = after(ALL_DONE, { democracy: { democracy: { democracy: {} } } });

    expect(runHook(usePendingTasks, failed).result.current).toMatchObject({ isLoading: false, hasFailed: true });
    expect(runHook(usePendingTasks, withoutReferenda).result.current.hasFailed).toBe(true);
  });

  it('knows whether a wallet is connected', () => {
    const noWallet = { ...EMPTY, blockchain: {} };

    expect(runHook(usePendingTasks, EMPTY).result.current.isSignedIn).toBe(true);
    expect(runHook(usePendingTasks, noWallet).result.current.isSignedIn).toBe(false);
  });
});

describe('useRepublicLive', () => {
  it('fetches statistics and spending', () => {
    expect(runHook(useRepublicLive, EMPTY).requests).toEqual(['GET_FINANCES/call', 'CONGRESS_SPENDING/call']);
  });

  it('tells a failed request from one that is still running', () => {
    // Otherwise the panel would say "Reading…" forever, or "nothing" after a failure.
    const withStatus = (status) => ({
      ...EMPTY,
      democracy: { ...EMPTY.democracy, requests: { democracy: status } },
      congress: { ...EMPTY.congress, requests: { spending: status } },
      finances: { ...EMPTY.finances, requests: { finances: status } },
    });
    const { result, setState } = runHook(useRepublicLive, withStatus('loading'));
    expect(result.current).toMatchObject({ agendaFailed: false, spendingFailed: false, figuresFailed: false });

    setState(withStatus('failed'));

    expect(result.current).toMatchObject({ agendaFailed: true, spendingFailed: true, figuresFailed: true });
  });

  it('hands over the figures once they arrive', () => {
    const { result, setState } = runHook(useRepublicLive, EMPTY);

    setState({
      ...EMPTY,
      finances: { finances: { stakerApyWeeklyPayouts: 0.1 }, loading: false },
      democracy: { democracy: { democracy: { crossReferencedReferendumsData: [{}, {}] } } },
    });

    expect(result.current).toMatchObject({
      stakerApy: '10%', openReferenda: 2, hasFigures: true, figuresFailed: false,
    });
  });
});
