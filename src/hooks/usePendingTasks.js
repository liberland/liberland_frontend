import { useEffect, useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  congressActions, contractsActions, democracyActions, senateActions,
} from '../redux/actions';
import {
  blockchainSelectors,
  congressSelectors,
  contractsSelectors,
  democracySelectors,
  requestStatus,
  senateSelectors,
} from '../redux/selectors';
import {
  contractTasks, electionTask, motionTasks, referendumTasks, sortTasks,
} from '../utils/pendingTasks';

/**
 * Fetches everything the task list on the dashboard needs and returns the tasks.
 *
 * The rules for what counts as a task are in utils/pendingTasks.js.
 *
 * @returns `{ tasks, isLoading, hasFailed, isSignedIn }`
 *   tasks      sorted; the list grows as the answers arrive
 *   isLoading  true until every source has answered or failed
 *   hasFailed  true when a source could not be read, so tasks may be missing
 */
export default function usePendingTasks() {
  const dispatch = useDispatch();
  const walletAddress = useSelector(blockchainSelectors.userWalletAddressSelector);
  const currentBlock = useSelector(blockchainSelectors.blockNumber);
  const democracy = useSelector(democracySelectors.selectorDemocracyInfo);

  const congressMotions = useSelector(congressSelectors.motions);
  const isCongressMember = useSelector(congressSelectors.userIsMember);
  const senateMotions = useSelector(senateSelectors.motions);
  const isSenateMember = useSelector(senateSelectors.userIsMember);
  const myContracts = useSelector(contractsSelectors.selectorMyContracts);

  // 1.1 Fetch the data, again whenever the person switches wallets.
  useEffect(() => {
    dispatch(democracyActions.getDemocracy.call());
    dispatch(congressActions.getMembers.call());
    dispatch(senateActions.senateGetMembers.call());
    dispatch(contractsActions.getMyContracts.call());
  }, [dispatch, walletAddress]);

  // Motions take one query each and only members can act on them, so they are
  // fetched only after we know the person sits in the chamber.
  useEffect(() => {
    if (isCongressMember) dispatch(congressActions.getMotions.call());
  }, [dispatch, isCongressMember]);

  useEffect(() => {
    if (isSenateMember) dispatch(senateActions.senateGetMotions.call());
  }, [dispatch, isSenateMember]);

  const info = democracy?.democracy;

  // 1.2 Turn the data into tasks and 1.3 put the most pressing first.
  const tasks = useMemo(() => sortTasks([
    ...motionTasks({
      motions: congressMotions,
      isMember: isCongressMember,
      walletAddress,
      currentBlock,
      chamber: 'congress',
    }),
    ...motionTasks({
      motions: senateMotions,
      isMember: isSenateMember,
      walletAddress,
      currentBlock,
      chamber: 'senate',
    }),
    ...referendumTasks({
      referendums: info?.crossReferencedReferendumsData,
      walletAddress,
      isDelegating: Boolean(info?.userVotes?.Delegating?.target),
      currentBlock,
    }),
    ...electionTask({
      electionsInfo: info?.electionsInfo,
      candidates: info?.candidates,
      myVotes: info?.currentCandidateVotesByUser,
      currentBlock,
    }),
    ...contractTasks({ myContracts, walletAddress }),
  ]), [
    congressMotions, isCongressMember, senateMotions, isSenateMember,
    info, myContracts, walletAddress, currentBlock,
  ]);

  // "Nothing to do" may be said only after every source has answered. Motions
  // are asked for, and waited for, only in the chambers the person sits in.
  const statuses = [
    useSelector(requestStatus('democracy', 'democracy')),
    useSelector(requestStatus('contracts', 'myContracts')),
    useSelector(requestStatus('congress', 'members')),
    useSelector(requestStatus('senate', 'members')),
  ];
  const congressMotionsStatus = useSelector(requestStatus('congress', 'motions'));
  const senateMotionsStatus = useSelector(requestStatus('senate', 'motions'));
  if (isCongressMember) statuses.push(congressMotionsStatus);
  if (isSenateMember) statuses.push(senateMotionsStatus);

  const isLoading = statuses.some((status) => status !== 'done' && status !== 'failed');
  // When the chain cannot be read, the referenda request still ends well, only
  // without the referenda.
  const lacksReferenda = !info?.crossReferencedReferendumsData;

  return {
    tasks,
    isLoading,
    hasFailed: !isLoading && (statuses.includes('failed') || lacksReferenda),
    isSignedIn: Boolean(walletAddress),
  };
}
