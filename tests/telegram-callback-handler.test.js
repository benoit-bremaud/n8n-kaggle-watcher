'use strict';

const assert = require('node:assert/strict');
const { describe, test } = require('node:test');
const { codeNodeNames, fakeFs, runCodeNode } = require('./run-code-node');

const WORKFLOW = 'telegram-callback-handler';
const STASH = '/data/state/pending-callbacks.json';
const ENTRY = {
  shortid: 'abc12345',
  competition_id: 'sample-challenge',
  competition_url: 'https://www.kaggle.com/competitions/sample-challenge',
  competition_name: 'Sample Challenge',
  chat_id: '1000',
  message_id: null,
  email_id: 'email-direct',
};

test('every Code node of the workflow is tested here', () => {
  assert.deepEqual(codeNodeNames(WORKFLOW), ['Parse Callback Data']);
});

describe('Parse Callback Data', () => {
  const parseBody = (body, files) =>
    runCodeNode(WORKFLOW, 'Parse Callback Data', { input: [{ body }], modules: { fs: fakeFs(files) } });
  const click = async (data, { files = { [STASH]: JSON.stringify([ENTRY]) }, ...query } = {}) => {
    const callback_query = {
      id: 'query-1',
      from: { id: 7, first_name: 'Sam' },
      message: { message_id: 55, chat: { id: 2000 } },
      data,
      ...query,
    };
    return (await parseBody({ callback_query }, files))[0];
  };

  test('finds the stored entry of a click', async () => {
    assert.deepEqual(await click('j:abc12345'), {
      action: 'join',
      competition_id: 'sample-challenge',
      competition_url: ENTRY.competition_url,
      competition_name: 'Sample Challenge',
      email_id: 'email-direct',
      chat_id: 2000,
      message_id: 55,
      callback_query_id: 'query-1',
      from_user_id: 7,
      from_first_name: 'Sam',
      raw_data: 'j:abc12345',
      stash_hit: true,
    });
  });

  test('uses the stored chat id when Telegram sends no message', async () => {
    const result = await click('s:abc12345', { message: undefined });
    assert.equal(result.action, 'skip');
    assert.equal(result.chat_id, '1000');
    assert.equal(result.message_id, null);
  });

  for (const [title, data, action, competition_id] of [
    ['a slug instead of a short id', 's:titanic', 'skip', 'titanic'],
    ['the old URL-encoded format', 'action=join&competition_id=a%20b%3Dc', 'join', 'a b=c'],
    ['the old format without an action', 'competition_id=titanic', 'unknown', 'titanic'],
    ['a short id that is no longer stored', 'j:deadbeef', 'unknown', ''],
    ['an unknown prefix', 'x:abc12345', 'unknown', 'sample-challenge'],
    ['data without a prefix', 'hello', 'unknown', ''],
    ['no data', undefined, 'unknown', ''],
  ]) {
    test(`reads ${title}`, async () => {
      const result = await click(data);
      assert.equal(result.action, action);
      assert.equal(result.competition_id, competition_id);
    });
  }

  test('treats a missing file as an empty one', async () => {
    const result = await click('j:abc12345', { files: {} });
    assert.equal(result.action, 'unknown');
    assert.equal(result.stash_hit, false);
  });

  test('fails on a corrupt file', async () => {
    await assert.rejects(click('j:abc12345', { files: { [STASH]: 'not json' } }), /stash read failed/);
  });

  for (const body of [undefined, {}, { message: {} }]) {
    test(`refuses the body ${JSON.stringify(body)}`, async () => {
      await assert.rejects(parseBody(body), /Missing callback_query/);
    });
  }
});
