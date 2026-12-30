import {
  useEffect, useMemo, useRef, useState,
} from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { congressActions, financesActions } from '../redux/actions';
import {
  blockchainSelectors, congressSelectors, democracySelectors, financesSelectors,
} from '../redux/selectors';
import {
  formatPercent, readFigures, readScheduledCalls, readSpending,
} from '../utils/republicLive';

/**
 * True once a request has finished, whether it succeeded or not.
 *
 * Without it, a request that failed would look the same as one still running,
 * and the panel would say "Reading…" forever.
 */
function useSettled(isLoading) {
  const [settled, setSettled] = useState(false);
  const wasLoading = useRef(false);

  useEffect(() => {
    if (wasLoading.current && !isLoading) setSettled(true);
    wasLoading.current = Boolean(isLoading);
  }, [isLoading]);

  return settled;
}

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
  const democracyLoading = useSelector(democracySelectors.selectorGettingDemocracyInfo);
  const spending = useSelector(congressSelectors.spendingSelector);
  const spendingLoading = useSelector(congressSelectors.isLoading);
  const finances = useSelector(financesSelectors.selectorFinances);
  const financesLoading = useSelector(financesSelectors.selectorIsLoading);

  // 2.1 Fetch spending and statistics. Both come from the middleware, not the chain.
  useEffect(() => {
    dispatch(financesActions.getFinances.call());
    dispatch(congressActions.congressSpending.call());
  }, [dispatch]);

  // The Congress flag covers every Congress request, not only spending.
  const democracySettled = useSettled(democracyLoading);
  const spendingSettled = useSettled(spendingLoading);
  const financesSettled = useSettled(financesLoading);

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
    // Why a list is empty: `has…` means the answer arrived, `…Failed` that it never will.
    hasAgenda: Boolean(democracy?.democracy),
    hasSpending: Boolean(spending),
    hasFigures: Boolean(finances),
    agendaFailed: democracySettled && !democracy?.democracy,
    spendingFailed: spendingSettled && !spending,
    figuresFailed: financesSettled && !finances,
  };
}
