import React from 'react';
import PropTypes from 'prop-types';
import { format } from 'date-fns';
import { useHistory } from 'react-router-dom';
import router from '../../router';
import styles from './styles.module.scss';

/*
 * The "The republic, live" panel on the dashboard: what will take effect soon,
 * where the money went and the weekly figures.
 *
 * It only draws. The rows come from hooks/useRepublicLive.js. Colours and fonts
 * come from the design tokens, so it fits both design languages.
 */

/**
 * The sentence shown instead of an empty list. It says which of three things
 * happened: the answer was empty, the request failed, or it is still running.
 */
function emptyMessage({
  hasAnswer, failed, nothingThere, subject,
}) {
  if (hasAnswer) return nothingThere;
  if (failed) return `${subject.charAt(0).toUpperCase()}${subject.slice(1)} could not be read just now.`;
  return `Reading ${subject}…`;
}

/** One titled part of the panel. Shows `message` when it has no content. */
function Block({
  title, caption, message, children,
}) {
  return (
    <section className={styles.block}>
      <div className={styles.blockHead}>
        <h3 className={styles.blockTitle}>{title}</h3>
        <span className={styles.caption}>{caption}</span>
      </div>
      {children || <p className={styles.quiet}>{message}</p>}
    </section>
  );
}

Block.propTypes = {
  title: PropTypes.string.isRequired,
  caption: PropTypes.string.isRequired,
  message: PropTypes.string.isRequired,
  children: PropTypes.node,
};

/** A list row that opens a page when clicked. */
function LinkRow({ route, main, meta }) {
  const history = useHistory();
  return (
    <li>
      <button type="button" className={styles.row} onClick={() => history.push(route)}>
        <span className={styles.rowMain}>{main}</span>
        <span className={styles.rowMeta}>{meta}</span>
      </button>
    </li>
  );
}

LinkRow.propTypes = {
  route: PropTypes.string.isRequired,
  main: PropTypes.node.isRequired,
  meta: PropTypes.node.isRequired,
};

/** One call the scheduler will run, with the time left. */
function ScheduledRow({ item }) {
  return (
    <LinkRow
      route={router.voting.referendum}
      main={item.title}
      meta={(
        <>
          {item.when ? `in ${item.when}` : 'next block'}
          <span className={styles.dim}>{` · block #${item.block.toLocaleString()}`}</span>
        </>
      )}
    />
  );
}

/** One payment. The dollar value stands in for the amount when that is not known. */
function PaymentRow({ item }) {
  return (
    <LinkRow
      route={router.congress.wallet}
      main={(
        <>
          {item.amount || (item.usd && `$${item.usd}`) || 'Payment'}
          {item.what && <span className={styles.dim}>{` — ${item.what}`}</span>}
        </>
      )}
      meta={(
        <>
          {item.date ? format(item.date, 'd MMM yyyy') : ''}
          {item.amount && item.usd && <span className={styles.dim}>{` · $${item.usd}`}</span>}
        </>
      )}
    />
  );
}

/* eslint-disable react/forbid-prop-types */
ScheduledRow.propTypes = { item: PropTypes.object.isRequired };
PaymentRow.propTypes = { item: PropTypes.object.isRequired };
/* eslint-enable react/forbid-prop-types */

/**
 * @param layout 'column' stacks the three parts (State dashboard), 'wide' puts
 *   them side by side across the page (Ledger dashboard)
 */
function RepublicLive({
  scheduled, payments, figures, layout,
  hasAgenda, hasSpending, hasFigures,
  agendaFailed, spendingFailed, figuresFailed,
}) {
  return (
    <div className={layout === 'wide' ? `${styles.live} ${styles.wide}` : styles.live}>
      <Block
        title="Coming into force"
        caption="From the chain’s own agenda"
        message={emptyMessage({
          hasAnswer: hasAgenda,
          failed: agendaFailed,
          nothingThere: 'Nothing is scheduled to execute.',
          subject: 'the agenda',
        })}
      >
        {scheduled.length > 0 && (
          <ul className={styles.rows} data-testid="republic-agenda">
            {scheduled.map((item) => <ScheduledRow key={item.key} item={item} />)}
          </ul>
        )}
      </Block>

      <Block
        title="Where the money went"
        caption="Congress treasury"
        message={emptyMessage({
          hasAnswer: hasSpending,
          failed: spendingFailed,
          nothingThere: 'No spending has been recorded.',
          subject: 'the treasury record',
        })}
      >
        {payments.length > 0 && (
          <ul className={styles.rows} data-testid="republic-spending">
            {payments.map((item) => <PaymentRow key={item.key} item={item} />)}
          </ul>
        )}
      </Block>

      <Block
        title="The republic in figures"
        caption="Last week"
        message={emptyMessage({
          hasAnswer: hasFigures,
          failed: figuresFailed,
          nothingThere: 'No figures were reported.',
          subject: 'the statistics',
        })}
      >
        {figures.length > 0 && (
          <dl className={styles.figures} data-testid="republic-figures">
            {figures.map((figure) => (
              <div key={figure.key} className={styles.figure}>
                <dt className={styles.figureLabel}>{figure.label}</dt>
                <dd className={styles.figureValue}>{figure.value}</dd>
                <dd className={styles.figureNote}>{figure.note}</dd>
              </div>
            ))}
          </dl>
        )}
      </Block>
    </div>
  );
}

RepublicLive.propTypes = {
  // eslint-disable-next-line react/forbid-prop-types
  scheduled: PropTypes.array,
  // eslint-disable-next-line react/forbid-prop-types
  payments: PropTypes.array,
  // eslint-disable-next-line react/forbid-prop-types
  figures: PropTypes.array,
  hasAgenda: PropTypes.bool,
  hasSpending: PropTypes.bool,
  hasFigures: PropTypes.bool,
  agendaFailed: PropTypes.bool,
  spendingFailed: PropTypes.bool,
  figuresFailed: PropTypes.bool,
  layout: PropTypes.oneOf(['column', 'wide']),
};

RepublicLive.defaultProps = {
  layout: 'column',
  scheduled: [],
  payments: [],
  figures: [],
};

export default RepublicLive;
