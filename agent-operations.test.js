import test from 'node:test';
import assert from 'node:assert/strict';
import { mountAgentOperations } from './agent-operations.js';
import { addInventoryItem, createEmptyInventoryState, restockInventoryItem } from './inventory.js';
import { inProcessTransport } from './scripts/check-agent-api.mjs';

// Small DOM adapter exercises the actual UI controller against the actual API handler.
class Node {
  value = ''; hidden = false; disabled = false; textContent = ''; children = []; handlers = {};
  addEventListener(name, callback) { this.handlers[name] = callback; }
  replaceChildren(...children) { this.children = children; }
  append(...children) { this.children.push(...children); }
  add(child) { this.children.push(child); }
}
async function setup(t, options = {}) {
  const ids = ['agent-trigger','agent-item','agent-count','agent-stages','agent-review-form','agent-apply','agent-sample','agent-status','agent-event-form','agent-evidence','agent-audit','agent-reviewer','agent-reason'];
  const nodes = Object.fromEntries(ids.map(id => [id, new Node()]));
  const controls = ids.filter(id => !['agent-stages','agent-status','agent-evidence','agent-audit','agent-review-form','agent-event-form'].includes(id)).map(id => nodes[id]);
  const send = inProcessTransport();
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const result = await send(JSON.parse(options.body)); return { ok: result.status === 200, json: async () => result.body };
  });
  const panel = new Node(), approve = new Node();
  const priorDocument = globalThis.document, priorOption = globalThis.Option;
  globalThis.document = { getElementById: id => nodes[id], createElement: () => new Node(),
    querySelector: selector => selector === '.agent-panel' ? panel : approve, querySelectorAll: () => controls };
  globalThis.Option = class extends Node { constructor(text, value) { super(); this.textContent = text; this.value = value; } };
  t.after(() => { globalThis.document = priorDocument; globalThis.Option = priorOption; });
  let inventory = addInventoryItem(createEmptyInventoryState(), { name: 'Synthetic UI test', count: 8, location: 'Test room' });
  let failSave = false, changes = 0;
  const controller = mountAgentOperations({ onWorkflowChange() { changes++; }, getInventory: () => inventory, updateInventory(next) { if (failSave) throw new Error('Storage unavailable'); inventory = next; }, addSample() {}, ...options });
  nodes['agent-item'].value = inventory.inventoryItems[0].id; nodes['agent-count'].value = '5';
  nodes['agent-reviewer'].value = 'Test human'; nodes['agent-reason'].value = 'Synthetic count reviewed.';
  async function dispatch(id, name = 'click', outcome) {
    nodes[id].handlers[name]({ preventDefault() {}, submitter: { value: outcome } });
    await new Promise(resolve => setImmediate(resolve));
  }
  return { nodes, panel, approve, dispatch, changes: () => changes, getInventory: () => inventory, failSave: value => { failSave = value; },
    changeInventory() { inventory = restockInventoryItem(inventory, inventory.inventoryItems[0].id, 1); controller.refresh(); } };
}
test('dashboard uses real API stages and only changes inventory after explicit approval and apply', async t => {
  const ui = await setup(t);
  await ui.dispatch('agent-event-form', 'submit');
  assert.match(ui.nodes['agent-evidence'].children.map(n => n.textContent).join(' '), /differ by -3.*cause.*unknown/);
  assert.equal(ui.getInventory().inventoryItems[0].quantityOnHand, 8);
  await ui.dispatch('agent-review-form', 'submit', 'approve');
  assert.equal(ui.getInventory().inventoryItems[0].quantityOnHand, 8);
  await ui.dispatch('agent-apply');
  assert.equal(ui.getInventory().inventoryItems[0].quantityOnHand, 5);
  assert.equal(ui.getInventory().activity[0].type, 'inventory-count-adjusted');
  assert.match(ui.nodes['agent-audit'].textContent, /evidenceIds/);
  assert.equal(ui.nodes['agent-apply'].hidden, true);
});
test('dashboard rejection records decision and keeps inventory unchanged', async t => {
  const ui = await setup(t); await ui.dispatch('agent-event-form', 'submit');
  await ui.dispatch('agent-review-form', 'submit', 'reject');
  assert.equal(ui.getInventory().inventoryItems[0].quantityOnHand, 8);
  assert.match(ui.nodes['agent-audit'].textContent, /rejected/);
  assert.equal(ui.nodes['agent-apply'].hidden, true);
});
test('dashboard surfaces stale inventory instead of replacing restocked inventory', async t => {
  const ui = await setup(t); await ui.dispatch('agent-event-form', 'submit');
  await ui.dispatch('agent-review-form', 'submit', 'approve'); ui.changeInventory();
  await ui.dispatch('agent-apply');
  assert.equal(ui.getInventory().inventoryItems[0].quantityOnHand, 9);
  assert.match(ui.nodes['agent-status'].textContent, /changed since reconciliation/);
});
test('dashboard can retry saving a successful action after browser storage failure', async t => {
  const ui = await setup(t); await ui.dispatch('agent-event-form', 'submit');
  await ui.dispatch('agent-review-form', 'submit', 'approve'); ui.failSave(true);
  await ui.dispatch('agent-apply');
  assert.equal(ui.nodes['agent-apply'].hidden, false);
  assert.equal(ui.getInventory().inventoryItems[0].quantityOnHand, 8);
  ui.failSave(false); await ui.dispatch('agent-apply');
  assert.equal(ui.getInventory().inventoryItems[0].quantityOnHand, 5);
  assert.equal(ui.getInventory().activity.filter(a => a.type === 'inventory-count-adjusted').length, 1);
});


test('workflow changes refresh observers after reconciliation, review and application', async t => {
  const ui = await setup(t);
  await ui.dispatch('agent-event-form', 'submit');
  assert.equal(ui.changes(), 1);
  await ui.dispatch('agent-review-form', 'submit', 'approve');
  assert.equal(ui.changes(), 2);
  await ui.dispatch('agent-apply');
  assert.equal(ui.changes(), 3);
});


test('saved cases show evidence and permit a final review after more information was requested', async t => {
  const caseRecord = {
    caseId: 'case:saved', eventId: 'saved', status: 'needs-information', reviewRequired: true,
    review: { outcome: 'request-more-information' }, proposedAction: { type: 'set-verified-count' },
    observedFacts: [{ statement: 'Recorded stock is eight.' }], inferences: [], unknowns: ['Cause unknown.'],
  };
  const workflow = {
    cases: [caseRecord], events: [{ eventId: 'saved', evidence: [{ id: 'sheet', description: 'Counted five.' }] }],
  };
  let decision;
  const ui = await setup(t, {
    loadWorkflow: async () => workflow,
    postWorkflow: async input => {
      decision = input.decision;
      return { caseRecord: { ...caseRecord, status: 'approved', review: decision } };
    },
  });
  const [reload, label] = ui.panel.children[0].children;
  reload.handlers.click();
  await new Promise(resolve => setImmediate(resolve));
  const [select] = label.children;
  select.value = caseRecord.caseId;
  select.handlers.change();
  assert.equal(ui.nodes['agent-review-form'].hidden, false);
  assert.equal(ui.approve.disabled, false);
  assert.deepEqual(ui.nodes['agent-evidence'].children.map(node => node.textContent),
    ['Recorded stock is eight.', 'Cause unknown.', 'Evidence sheet: Counted five.']);
  await ui.dispatch('agent-review-form', 'submit', 'approve');
  assert.equal(decision.outcome, 'approve');
  assert.equal(ui.nodes['agent-review-form'].hidden, true);
});
