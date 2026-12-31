/*
 * Tests that motions of both chambers open and can be voted on.
 * Run: yarn jest senateMotions
 *
 * The two chambers deliver a motion in different shapes: Congress as the chain
 * returns it, the Senate with the call already unwrapped (see
 * `matchScheduledWithSenateMotions` in api/nodeRpcCall.js).
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Provider } from 'react-redux';
import { MemoryRouter, Route } from 'react-router-dom';
import { createStore } from 'redux';
import MotionDetail from '../MotionDetail';
import StateAssembly from '../../Congress/StateAssembly';

let mockIsStateDesign = false;
jest.mock('../../AntdProvider', () => ({ useModeContext: () => ({ isStateDesign: mockIsStateDesign }) }));
// The module opens a connection to the chain when it is used for real.
jest.mock('../../../api/nodeRpcCall', () => ({}));

const ME = '5Me';
const HASH = '0xabc';
const number = (value) => ({ toNumber: () => value });
const text = (value) => ({ toString: () => value });

/** A payment of 5 LLM from the Senate wallet, the motion that could not be opened. */
const payment = {
  section: 'senateAccount',
  method: 'execute',
  args: [{
    section: 'llm', method: 'sendLlm', args: [text('5Recipient'), '5000000000000'], toHuman: () => ({}),
  }],
  toHuman: () => ({}),
};

const congressMotion = {
  proposal: text(HASH),
  proposalOf: { unwrap: () => payment },
  voting: {
    unwrap: () => ({
      index: number(7), threshold: number(2), end: number(1000), ayes: [], nays: [],
    }),
  },
  votes: [],
  membersCount: 3,
};
const senateMotion = { ...congressMotion, proposalOf: payment };

const MEMBERS = [{ member: ME, identity: null }];

/** Draw an element over a store. Returns the actions sent, in order. */
function draw(element, { senateMotions = [] } = {}) {
  const sent = [];
  const state = {
    blockchain: { userWalletAddress: ME, currentBlockNumber: 500, preimages: {} },
    congress: { motions: [], members: [], loading: false },
    senate: { motions: senateMotions, members: MEMBERS, loading: false },
    identity: { identityMotions: {} },
    wallet: { walletInfo: { balances: {} } },
  };
  const store = createStore((current, action) => {
    sent.push(action);
    return current;
  }, state);
  render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[`/motions/${HASH}`]}>
        <Route path="/motions/:proposalHash">{element}</Route>
      </MemoryRouter>
    </Provider>,
  );
  return sent;
}

beforeAll(() => {
  // jsdom has no matchMedia, which some of the drawn components ask for.
  window.matchMedia = () => ({
    matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {},
  });
});

describe.each([['Ledger', false], ['State', true]])('%s design', (_, isStateDesign) => {
  beforeEach(() => { mockIsStateDesign = isStateDesign; });

  it.each([['Congress', congressMotion], ['Senate', senateMotion]])(
    'opens a %s motion and lets a member vote',
    async (chamber, motion) => {
      const sent = draw(
        <MotionDetail
          motions={[motion]}
          members={MEMBERS}
          userIsMember
          voteMotion={(payload) => ({ type: 'VOTE', payload })}
          closeMotion={(payload) => ({ type: 'CLOSE', payload })}
          backPath="/"
        />,
      );
      expect(screen.getByText('Send 5 LLM')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Vote aye' }));

      const { payload } = sent.find(({ type }) => type === 'VOTE');
      expect(payload).toMatchObject({ proposal: HASH, vote: true });
      expect(payload.index.toNumber()).toBe(7);
    },
  );
});

it('shows Senate motions on the State overview of both chambers', () => {
  mockIsStateDesign = true;

  draw(<StateAssembly />, { senateMotions: [senateMotion] });

  expect(screen.getByText('Send 5 LLM')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Vote aye' })).toBeInTheDocument();
});
