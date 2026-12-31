import React from 'react';
import styles from './styles.module.scss';

/*
 * One line of links to the documentation, at the bottom of the dashboard.
 */

const GUIDES = [
  { label: 'Get LLD', href: 'https://docs.liberland.org/blockchain/ecosystem/how-to-acquire-lld' },
  { label: 'Staking', href: 'https://docs.liberland.org/blockchain/for-citizens/staking' },
  { label: 'Bridging', href: 'https://docs.liberland.org/blockchain/cross-chain-bridge' },
  { label: 'Congress', href: 'https://docs.liberland.org/primers/congress' },
  { label: 'Documentation', href: 'https://docs.liberland.org' },
];

export default function Guides() {
  return (
    <nav className={styles.guides} aria-label="Guides">
      <span className={styles.label}>Guides</span>
      {GUIDES.map(({ label, href }) => (
        <a
          key={label}
          className={styles.link}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
        >
          {label}
        </a>
      ))}
    </nav>
  );
}
