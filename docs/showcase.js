import { createShowcaseState, transition } from './showcase-workflow.js';

const demo = document.querySelector('#demo');
const quantity = document.querySelector('#quantity');
const caseStatus = document.querySelector('#case-status');
const detectAction = document.querySelector('#detect-action');
const reviewActions = document.querySelector('#review-actions');
const applyAction = document.querySelector('#apply-action');
const history = document.querySelector('#audit-history');
let state = createShowcaseState();

function render() {
  quantity.textContent = String(state.quantity);
  caseStatus.textContent = ({
    ready: 'No open case',
    'awaiting-review': 'Awaiting human review',
    approved: 'Approved · ready to apply',
    rejected: 'Rejected · stock unchanged',
    applied: 'Correction applied',
  })[state.status];
  caseStatus.dataset.state = state.status;
  detectAction.hidden = state.status !== 'ready';
  reviewActions.hidden = state.status !== 'awaiting-review';
  applyAction.hidden = state.status !== 'approved';
  history.replaceChildren(...state.history.map(entry => {
    const item = document.createElement('li');
    item.textContent = entry;
    return item;
  }));
}

demo.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  state = button.dataset.action === 'reset'
    ? createShowcaseState()
    : transition(state, button.dataset.action);
  render();
});

render();
