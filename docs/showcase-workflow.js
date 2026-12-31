export function createShowcaseState() {
  return {
    quantity: 8,
    observed: 5,
    status: 'ready',
    history: ['Workspace ready · synthetic inventory loaded'],
  };
}

export function transition(state, action) {
  if (action === 'detect' && state.status === 'ready') {
    return {
      ...state,
      status: 'awaiting-review',
      history: [...state.history, 'Count event received · 5 units observed', 'Reconciliation found a variance of 3 units'],
    };
  }
  if (action === 'approve' && state.status === 'awaiting-review') {
    return {
      ...state,
      status: 'approved',
      history: [...state.history, 'Reviewer approved the evidence-backed count'],
    };
  }
  if (action === 'reject' && state.status === 'awaiting-review') {
    return {
      ...state,
      status: 'rejected',
      history: [...state.history, 'Reviewer rejected the proposed correction · inventory unchanged'],
    };
  }
  if (action === 'apply' && state.status === 'approved') {
    return {
      ...state,
      quantity: state.observed,
      status: 'applied',
      history: [...state.history, 'Approved count applied · on-hand quantity is now 5'],
    };
  }
  return state;
}
