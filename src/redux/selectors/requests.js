/**
 * Selector for the state of one request: 'loading', 'done', 'failed', or undefined
 * when it has not been sent. Works for slices wrapped in `trackRequests`.
 *
 * @param slice name of the slice, e.g. 'congress'
 * @param name  name of the request given to `trackRequests`
 */
// eslint-disable-next-line import/prefer-default-export
export const requestStatus = (slice, name) => (state) => state[slice].requests?.[name];
