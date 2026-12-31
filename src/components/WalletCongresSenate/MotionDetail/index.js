import React from 'react';
import PropTypes from 'prop-types';
import { useHistory, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import Spin from 'antd/es/spin';
import { blockchainSelectors } from '../../../redux/selectors';
import { readMotion, unwrapIfNeeded } from '../../../utils/motions';
import Motion from '../Motion';
import Button from '../../Button/Button';
import EmptyState from '../../EmptyState';
import styles from './styles.module.scss';

/**
 * The page of one motion, found by the hash in the address.
 *
 * It draws the same card as the State overview and adds a way back and the block
 * at which voting ends.
 *
 * @param loading true while the chamber's motions are being fetched
 */
function MotionDetail({
  motions, loading, userIsMember, voteMotion, closeMotion, backPath, backLabel,
  members, chamber,
}) {
  const { proposalHash } = useParams();
  const history = useHistory();
  const currentBlock = useSelector(blockchainSelectors.blockNumber);

  const found = (motions || []).find(
    (motion) => motion.proposal?.toString?.() === proposalHash,
  );

  const back = (
    <Button className={styles.back} onClick={() => history.push(backPath)} data-testid="motion-back">
      {backLabel}
    </Button>
  );

  // The list is empty before it loads, so while loading a missing motion is not reported as gone.
  if (!found) {
    return (
      <div className={styles.page}>
        {back}
        {loading || !motions ? <Spin /> : (
          <EmptyState
            title="This motion is no longer open"
            description={'A motion leaves the chain once it has been closed and executed, or closed '
              + 'as rejected. If you followed a link to it, the vote has already been settled.'}
          />
        )}
      </div>
    );
  }

  const read = readMotion(found, currentBlock);

  return (
    <div className={styles.page}>
      {back}
      <Motion
        userIsMember={userIsMember}
        members={members}
        chamber={chamber}
        membersCount={found.membersCount}
        proposal={found.proposal.toString()}
        proposalOf={unwrapIfNeeded(found.proposalOf)}
        voting={unwrapIfNeeded(found.voting)}
        voteMotion={voteMotion}
        closeMotion={closeMotion}
      />
      {read.endBlock != null && (
        <p className={styles.endNote}>
          {`Voting ends at block #${read.endBlock.toLocaleString()}`}
          {read.hasExpired ? ' — the period has already ended.' : `, about ${read.timeLeft} from now.`}
        </p>
      )}
    </div>
  );
}

MotionDetail.propTypes = {
  // eslint-disable-next-line react/forbid-prop-types
  motions: PropTypes.array,
  loading: PropTypes.bool,
  userIsMember: PropTypes.bool,
  voteMotion: PropTypes.func.isRequired,
  closeMotion: PropTypes.func.isRequired,
  backPath: PropTypes.string.isRequired,
  backLabel: PropTypes.string,
  // eslint-disable-next-line react/forbid-prop-types
  members: PropTypes.array,
  chamber: PropTypes.oneOf(['congress', 'senate']),
};

MotionDetail.defaultProps = {
  backLabel: 'All motions',
};

export default MotionDetail;
