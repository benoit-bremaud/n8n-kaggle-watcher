'use strict';

const assert = require('node:assert/strict');
const { describe, test } = require('node:test');
const { codeNodeNames, runCodeNode } = require('./run-code-node');

const WORKFLOW = 'error-handler';

test('every Code node of the workflow is tested here', () => {
  assert.deepEqual(codeNodeNames(WORKFLOW), ['Code in JavaScript']);
});

describe('Code in JavaScript', () => {
  const alert = async (error, config = '{"default_chat_id": 1000}') =>
    (await runCodeNode(WORKFLOW, 'Code in JavaScript', { nodes: { 'Error Trigger': [error] }, file: config }))[0];
  const failure = (error) => ({
    workflow: { name: 'Watcher' },
    execution: { lastNodeExecuted: 'Send', error },
  });
  const detail = async (raw) =>
    (await alert(failure({ message: 'Bad', messages: [raw] }))).text.match(/\*Detail:\* (.*)/)?.[1];

  test('writes the alert, with the time in Paris', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-01-31T08:00:00Z') });
    assert.deepEqual(await alert(failure({ message: 'Bad request' })), {
      chat_id: '1000',
      text:
        '⚠️ *Workflow error*\n\n*Workflow:* Watcher\n*Node:* Send\n*Error:* Bad request\n\n_31/01/2027 09:00:00_',
    });
  });

  test('escapes the Markdown characters', async () => {
    assert.ok((await alert(failure({ message: 'a_b*c`d[e' }))).text.includes('a\\_b\\*c\\`d\\[e'));
  });

  test('adds the code and the description of the API response', async () => {
    assert.equal(await detail('400 - {"error_code":400,"description":"chat not found"}'), '\\[400] chat not found');
  });

  for (const raw of ['plain text', '400 - {broken']) {
    test(`keeps the detail "${raw}" as it is`, async () => {
      assert.equal(await detail(raw), raw);
    });
  }

  test('cuts a long detail', async () => {
    assert.equal(await detail('x'.repeat(400)), 'x'.repeat(400));
    assert.equal(await detail('x'.repeat(401)), `${'x'.repeat(397)}…`);
  });

  test('still writes an alert when the error has no field', async () => {
    const { chat_id, text } = await alert({}, '{}');
    assert.equal(chat_id, '');
    assert.match(text, /\*Workflow:\* \n\*Node:\* \n\*Error:\* \n/);
  });

  test('fails on a config file that is not JSON', async () => {
    await assert.rejects(alert({}, 'not json'), SyntaxError);
  });
});
