import React from 'react';
import PropTypes from 'prop-types';
import styles from './styles.module.scss';

/**
 * Catches an error while drawing the text of one proposal.
 *
 * The components that draw a call expect its arguments in a certain shape. A call
 * they do not know can throw, and without this one such motion would blank the
 * whole page. The votes and the hash do not depend on the call, so they stay.
 */
class ProposalErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    // Surfaced for whoever is looking at the console; the screen stays up.
    // eslint-disable-next-line no-console
    console.error('Could not render a proposal body', error);
  }

  render() {
    const { failed } = this.state;
    const { children, hash } = this.props;
    if (!failed) return children;
    return (
      <p className={styles.unreadable}>
        This proposal’s contents cannot be displayed by this version of the app.
        {hash ? ' Its hash is shown below; it can be inspected on a block explorer.' : ''}
      </p>
    );
  }
}

ProposalErrorBoundary.propTypes = {
  children: PropTypes.node,
  hash: PropTypes.string,
};

export default ProposalErrorBoundary;
