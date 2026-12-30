import React from 'react';
import PropTypes from 'prop-types';
import { rollCall } from '../../../utils/motions';
import CopyIconWithAddress from '../../CopyIconWithAddress';
import ColorAvatar from '../../ColorAvatar';
import styles from './styles.module.scss';

/*
 * The roll call of one motion: every member of the chamber and how they voted,
 * including those who have not voted yet.
 *
 * Shown in the motion card in both design languages. The list itself is put
 * together by `rollCall` in utils/motions.js.
 */

/** The vote is written out as well as coloured, for people who cannot tell the colours apart. */
const LABEL = {
  aye: 'Aye',
  nay: 'Nay',
  none: 'Not voted',
};

/** @param motion result of `readMotion` */
function RollCall({ motion, members, chamber }) {
  const { rows, counts } = rollCall(motion, members);

  // The members have not arrived yet and nobody has voted.
  if (!rows.length) return null;

  const house = chamber === 'senate' ? 'Senate' : 'Congress';

  return (
    <section className={styles.rollCall} data-testid="motion-roll-call">
      <div className={styles.head}>
        <h4 className={styles.title}>Roll call</h4>
        <span className={styles.caption}>
          {`${counts.aye} aye · ${counts.nay} nay · ${counts.none} not voted`}
        </span>
      </div>
      <p className={styles.note}>
        {`Every ${house} vote is recorded on the chain and public, including a seat that has not voted.`}
      </p>
      <ul className={styles.rows}>
        {rows.map((row) => (
          <li key={row.address} className={styles.row}>
            <ColorAvatar size={32} name={row.name || row.address} />
            <div className={styles.who}>
              <span className={styles.name}>
                {row.name || 'Unknown'}
                {!row.isMember && <span className={styles.former}> (no longer seated)</span>}
              </span>
              <span className={styles.address}>
                <CopyIconWithAddress isTruncate address={row.address} />
              </span>
            </div>
            <span className={`${styles.vote} ${styles[row.vote]}`}>{LABEL[row.vote]}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

RollCall.propTypes = {
  // eslint-disable-next-line react/forbid-prop-types
  motion: PropTypes.object.isRequired,
  // eslint-disable-next-line react/forbid-prop-types
  members: PropTypes.array,
  chamber: PropTypes.oneOf(['congress', 'senate']),
};

export default RollCall;
