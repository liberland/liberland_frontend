/**
 * Adds the state of chosen requests to a reducer: `requests: { members: 'loading' }`.
 *
 * A slice has one `loading` flag for all its requests, so it cannot say which of
 * them has finished, or whether it failed. A screen that must not confuse "nothing
 * there" with "not known yet" needs both.
 *
 * @param reducer  the reducer of the slice
 * @param requests name of each request and its actions, e.g. `{ members: congressActions.getMembers }`
 * @returns a reducer that also keeps 'loading', 'done' or 'failed' for each request;
 *   a request that has never been sent is missing
 */
export default function trackRequests(reducer, requests) {
  const statusByAction = {};
  Object.entries(requests).forEach(([name, { call, success, failure }]) => {
    statusByAction[call.toString()] = [name, 'loading'];
    statusByAction[success.toString()] = [name, 'done'];
    statusByAction[failure.toString()] = [name, 'failed'];
  });

  return (state, action) => {
    const nextState = reducer(state, action);
    if (!statusByAction[action.type]) return nextState;

    const [name, status] = statusByAction[action.type];
    return { ...nextState, requests: { ...nextState.requests, [name]: status } };
  };
}
