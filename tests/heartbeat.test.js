'use strict';

const assert = require('node:assert/strict');
const { describe, test } = require('node:test');
const { codeNodeNames, fakeFs, runCodeNode } = require('./run-code-node');

const WORKFLOW = 'heartbeat';

test('every Code node of the workflow is tested here', () => {
  assert.deepEqual(codeNodeNames(WORKFLOW), ['Inject Chat ID', 'Write Heartbeat Marker']);
});

describe('Inject Chat ID', () => {
  const inject = (file) => runCodeNode(WORKFLOW, 'Inject Chat ID', { file });

  test('gives the chat id as text', async () => {
    assert.deepEqual(await inject('{"default_chat_id": 1000}'), [{ chat_id: '1000' }]);
  });

  test('gives an empty chat id when none is configured', async () => {
    assert.deepEqual(await inject('{}'), [{ chat_id: '' }]);
  });

  test('fails on a config file that is not JSON', async () => {
    await assert.rejects(inject('not json'), SyntaxError);
  });
});

describe('Write Heartbeat Marker', () => {
  const NOW = '2027-01-31T07:55:00.000Z';

  test('writes the time and passes every item on', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse(NOW) });
    const fs = fakeFs();
    const input = [{ ok: 1 }, { ok: 2 }];
    assert.deepEqual(await runCodeNode(WORKFLOW, 'Write Heartbeat Marker', { input, modules: { fs } }), input);
    assert.deepEqual(fs.files, { '/data/state/last-heartbeat': NOW });
  });

  test('fails when the marker cannot be written', async () => {
    const fs = {
      writeFileSync: () => {
        throw new Error('EACCES');
      },
    };
    await assert.rejects(runCodeNode(WORKFLOW, 'Write Heartbeat Marker', { modules: { fs } }), /EACCES/);
  });
});
