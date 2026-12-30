import React from 'react';
import PropTypes from 'prop-types';
import { useHistory } from 'react-router-dom';
import { deadlineText, isClosingSoon } from '../../utils/pendingTasks';
import styles from './styles.module.scss';

/*
 * The task list on the dashboard.
 *
 * It only draws. The tasks come from hooks/usePendingTasks.js, and the heading
 * belongs to the screen that shows the list. Colours and fonts come from the
 * design tokens, so it fits both design languages.
 */

/** One task. The whole row works as a link, with the mouse and with Enter or Space. */
function TaskRow({ task, onOpen }) {
  const when = deadlineText(task);
  const soon = isClosingSoon(task);

  return (
    <div
      className={styles.task}
      role="link"
      tabIndex={0}
      aria-label={`${task.kind}: ${task.title}`}
      data-testid={`pending-task-${task.key}`}
      onClick={() => onOpen(task.route)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen(task.route);
        }
      }}
    >
      <div className={styles.head}>
        <span className={styles.kind}>{task.kind}</span>
        <span className={styles.context}>{task.context}</span>
        {when && (
          <span className={soon ? `${styles.when} ${styles.whenSoon}` : styles.when}>
            {when}
          </span>
        )}
      </div>
      <h3 className={styles.title}>{task.title}</h3>
      {task.detail && <p className={styles.detail}>{task.detail}</p>}
    </div>
  );
}

TaskRow.propTypes = {
  // eslint-disable-next-line react/forbid-prop-types
  task: PropTypes.object.isRequired,
  onOpen: PropTypes.func.isRequired,
};

/**
 * @param isLoading true while no data has arrived yet
 * @param limit     how many tasks to show; the rest are only counted
 */
function PendingTasks({
  tasks, isLoading, isSignedIn, limit,
}) {
  const history = useHistory();
  const open = (route) => history.push(route);

  if (!isSignedIn) {
    return (
      <p className={styles.quiet}>
        Connect a wallet to see what is waiting for your vote or signature.
      </p>
    );
  }

  // Tasks that are already known are shown even while others are still loading.
  if (isLoading && !tasks.length) {
    return <p className={styles.quiet} data-testid="pending-tasks-loading">Checking the chain…</p>;
  }

  if (!tasks.length) {
    return (
      <p className={styles.quiet} data-testid="pending-tasks-empty">
        Nothing is waiting on you. Every vote, closure and signature you owe is done.
      </p>
    );
  }

  const shown = limit ? tasks.slice(0, limit) : tasks;
  const hidden = tasks.length - shown.length;

  return (
    <div className={styles.list} data-testid="pending-tasks">
      {shown.map((task) => (
        <TaskRow key={task.key} task={task} onOpen={open} />
      ))}
      {hidden > 0 && (
        <p className={styles.more}>
          {`and ${hidden} more`}
        </p>
      )}
    </div>
  );
}

PendingTasks.propTypes = {
  // eslint-disable-next-line react/forbid-prop-types
  tasks: PropTypes.array,
  isLoading: PropTypes.bool,
  isSignedIn: PropTypes.bool,
  limit: PropTypes.number,
};

PendingTasks.defaultProps = {
  tasks: [],
};

export default PendingTasks;
