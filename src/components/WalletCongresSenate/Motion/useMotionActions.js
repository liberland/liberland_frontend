import { useDispatch, useSelector } from 'react-redux';
import { blockchainSelectors } from '../../../redux/selectors';
import { walletAddress } from '../../../redux/selectors/congress';

/**
 * What the signed-in person can do with a motion, and the functions that do it.
 *
 * Shared by the Ledger and State cards, so both offer the same buttons and send
 * the same actions. It does not check membership; the cards show the buttons
 * only to members.
 *
 * @param voteMotion  action creator for voting in the right chamber
 * @param closeMotion action creator for closing in the right chamber
 */
export default function useMotionActions({
  proposal, voting, voteMotion, closeMotion, membersCount,
}) {
  const dispatch = useDispatch();
  const userAddress = useSelector(blockchainSelectors.userWalletAddressSelector);

  const threshold = voting.threshold.toNumber();
  const isClosable = voting.ayes.length >= threshold;
  const isClosableNaye = voting.nays.length > membersCount - threshold;

  // A member can still change their vote, so only the same vote again is not offered.
  const votedAye = voting.ayes.map((v) => v.toString()).includes(userAddress);
  const votedNay = voting.nays.map((v) => v.toString()).includes(userAddress);

  return {
    threshold,
    isClosable,
    isClosableNaye,
    userHasVotedAye: votedAye,
    userHasVotedNay: votedNay,
    canVoteAye: !votedAye && !isClosable,
    canVoteNay: !votedNay && !isClosable,
    vote: (aye) => dispatch(voteMotion({ proposal, index: voting.index, vote: aye })),
    closeExecute: () => dispatch(closeMotion({ proposal, index: voting.index })),
    closeRejected: () => dispatch(closeMotion({ proposal, index: voting.index, walletAddress })),
  };
}
