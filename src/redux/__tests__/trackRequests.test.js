/*
 * Tests redux/reducers/trackRequests.js: the state of single requests.
 * Run: yarn jest src/redux
 */
import { createActions } from 'redux-actions';
import trackRequests from '../reducers/trackRequests';

const { getA, getB } = createActions({
  GET_A: { call: undefined, success: undefined, failure: undefined },
  GET_B: { call: undefined, success: undefined, failure: undefined },
});
const counter = (state, action) => (
  action.type === getA.success.toString() ? { ...state, count: state.count + 1 } : state
);
const reducer = trackRequests(counter, { a: getA, b: getB });
const run = (...actions) => actions.reduce(reducer, { count: 0 });

it('follows a request from start to end', () => {
  expect(run(getA.call()).requests).toEqual({ a: 'loading' });
  expect(run(getA.call(), getA.success()).requests).toEqual({ a: 'done' });
  expect(run(getA.call(), getA.failure()).requests).toEqual({ a: 'failed' });
});

it('keeps requests of one slice apart', () => {
  // This is what the single `loading` flag of a slice cannot do.
  expect(run(getA.call(), getB.call(), getA.success()).requests).toEqual({ a: 'done', b: 'loading' });
});

it('lets the original reducer do its work', () => {
  expect(run(getA.success()).count).toBe(1);
});

it('returns the same state for other actions', () => {
  // A new object would make every screen redraw.
  const state = run(getA.call());

  expect(reducer(state, { type: 'OTHER' })).toBe(state);
});
