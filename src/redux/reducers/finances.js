import { handleActions, combineActions } from 'redux-actions';
import { financesActions } from '../actions';
import trackRequests from './trackRequests';

const initialState = {
  loading: false,
  finances: null,
};

const financesReducer = handleActions(
  {
    // The old figures are dropped, so a failed request leaves none behind.
    [financesActions.getFinances.call]: (state) => ({
      ...state,
      loading: true,
      finances: null,
    }),

    [combineActions(
      financesActions.getFinances.success,
      financesActions.getFinances.failure,
    )]: (state) => ({
      ...state,
      loading: initialState.loading,
    }),

    [financesActions.getFinances.success]: (state, action) => ({
      ...state,
      finances: action.payload,
    }),
  },
  initialState,
);

export default trackRequests(financesReducer, {
  finances: financesActions.getFinances,
});
