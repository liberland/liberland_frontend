import { useEffect, useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { congressActions, financesActions } from '../redux/actions';
import {
  blockchainSelectors, congressSelectors, democracySelectors, financesSelectors, requestStatus,
} from '../redux/selectors';
import {
  formatPercent, readFigures, readScheduledCalls, readSpending,
} from '../utils/republicLive';

/**
 * Fetches the data for the "The republic, live" panel and returns rows ready to draw.
 *
 * The rows are built in utils/republicLive.js. The list of scheduled calls is not
 * requested here, because usePendingTasks already asks for it on the same screen.
 */
export default function useRepublicLive() {
  const dispatch = useDispatch();
  const currentBlock = useSelector(blockchainSelectors.blockNumber);
  const democracy = useSelector(democracySelectors.selectorDemocracyInfo);
  const democracyStatus = useSelector(requestStatus('democracy', 'democracy'));
  const spending = useSelector(congressSelectors.spendingSelector);
  const spendingStatus = useSelector(requestStatus('congress', 'spending'));
  const finances = useSelector(financesSelectors.selectorFinances);
  const financesStatus = useSelector(requestStatus('finances', 'finances'));

  // 2.1 Fetch spending and statistics. Both come from the middleware, not the chain.
  useEffect(() => {
    dispatch(financesActions.getFinances.call());
    dispatch(congressActions.congressSpending.call());
  }, [dispatch]);

  // 2.2 Turn the data into rows.
  const scheduled = useMemo(
    () => readScheduledCalls(democracy?.democracy?.scheduledCalls, currentBlock),
    [democracy, currentBlock],
  );
  const payments = useMemo(() => readSpending(spending), [spending]);
  const figures = useMemo(() => readFigures(finances), [finances]);

  return {
    scheduled,
    payments,
    figures,
    // Single figures for the summary at the top of the dashboard.
    stakerApy: formatPercent(finances?.stakerApyWeeklyPayouts),
    openReferenda: democracy?.democracy?.crossReferencedReferendumsData?.length ?? null,
    // Why a list is empty: `has…` means the answer arrived, `…Failed` that it could not be read.
    hasAgenda: Boolean(democracy?.democracy),
    hasSpending: Boolean(spending),
    hasFigures: Boolean(finances),
    agendaFailed: democracyStatus === 'failed' && !democracy?.democracy,
    spendingFailed: spendingStatus === 'failed' && !spending,
    figuresFailed: financesStatus === 'failed' && !finances,
  };
}
