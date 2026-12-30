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

  it('is loading until the first answer arrives', () => {
    const { result, setState } = runHook(usePendingTasks, EMPTY);
    expect(result.current.isLoading).toBe(true);

    setState({ ...EMPTY, contracts: { myContracts: [{ contractId: '1', parties: [ME] }] } });

    expect(result.current.isLoading).toBe(false);
    expect(result.current.tasks.map(({ key }) => key)).toEqual(['contract-1']);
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
    // Otherwise the panel would say "Reading…" forever.
    const running = { ...EMPTY, finances: { finances: null, loading: true } };
    const { result, setState } = runHook(useRepublicLive, running);
    expect(result.current.figuresFailed).toBe(false);

    setState(EMPTY);

    expect(result.current.figuresFailed).toBe(true);
  });

  it('hands over the figures once they arrive', () => {
    const { result, setState } = runHook(useRepublicLive, { ...EMPTY, finances: { finances: null, loading: true } });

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
