'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { describe, test } = require('node:test');
const { codeNodeNames, evaluateExpression, fakeFs, runCodeNode } = require('./run-code-node');
const emails = require('./samples/emails');

const WORKFLOW = 'kaggle-email-watcher';
const STASH = '/data/state/pending-callbacks.json';
const DAY = 24 * 60 * 60 * 1000;
const RULES = fs.readFileSync(path.join(__dirname, '..', 'rules', 'actions.json'), 'utf8');
const CONFIG = JSON.stringify({ default_chat_id: 1000 });

const run = (name, options) => runCodeNode(WORKFLOW, name, options);

test('every Code node of the workflow is tested here', () => {
  assert.deepEqual(codeNodeNames(WORKFLOW), [
    'Inject Chat ID',
    'Log (Fallback)',
    'Match Rule',
    'Parse Email',
    'Stash Pending Callback',
  ]);
});

describe('Parse Email', () => {
  const parse = async (email) => (await run('Parse Email', { input: [email] }))[0];

  test('reads a competition email with a direct link', async () => {
    assert.deepEqual(await parse(emails.directLink), {
      event_type: 'competition',
      competition_name: 'Sample Challenge',
      deadline: 'March 5, 2027',
      prize: '$50,000',
      track: 'Other',
      url: 'https://www.kaggle.com/competitions/sample-challenge',
      raw_subject: 'Competition Launch: Sample Challenge',
      email_id: 'email-direct',
    });
  });

  test('reads a hackathon email whose link is only in the Outlook comment', async () => {
    const parsed = await parse(emails.outlookCommentOnly);
    assert.equal(parsed.event_type, 'hackathon');
    assert.equal(parsed.competition_name, 'Sample Hackathon');
    assert.equal(parsed.deadline, 'March 5, 2027');
    assert.equal(parsed.url, 'https://www.kaggle.com/competitions/sample-hackathon');
  });

  test('falls back to the competitions page when there is only a c.gle redirect', async () => {
    const parsed = await parse(emails.redirectOnly);
    assert.equal(parsed.url, 'https://www.kaggle.com/competitions');
    assert.equal(parsed.competition_name, 'Sample Redirect');
  });

  test('reads the plain text when there is no HTML, and the short /c/ link', async () => {
    const parsed = await parse({
      subject: 'Competition Launch: Text Only',
      text: 'Total Prizes: $1,000 Submission Deadline: May 1 2027 https://www.kaggle.com/c/text-only',
    });
    assert.equal(parsed.prize, '$1,000');
    assert.equal(parsed.deadline, 'May 1 2027');
    assert.equal(parsed.url, 'https://www.kaggle.com/c/text-only');
  });

  test('keeps the colons of a name', async () => {
    const parsed = await parse({ subject: 'Competition Launch: Part One: The Return' });
    assert.equal(parsed.competition_name, 'Part One: The Return');
  });

  test('uses default values for an empty email', async () => {
    assert.deepEqual(await parse({}), {
      event_type: 'competition',
      competition_name: '',
      deadline: 'Unknown',
      prize: 'Not specified',
      track: 'Other',
      url: 'https://www.kaggle.com/competitions',
      raw_subject: '',
      email_id: undefined,
    });
  });

  for (const [text, track] of [
    ['A deep learning challenge', 'AI/ML'],
    ['A tabular challenge', 'Data Science'],
    ['A clinical challenge', 'Healthcare'],
    ['A wildlife challenge', 'Environment'],
    ['A healthcare challenge', 'Healthcare'],
    ['Identify birds by their song', 'Environment'],
    ['An imaging challenge', 'Other'],
  ]) {
    test(`finds the track ${track} in "${text}"`, async () => {
      assert.equal((await parse({ subject: 'Competition Launch: X', text })).track, track);
    });
  }
});

describe('Match Rule', () => {
  const email = {
    event_type: 'competition',
    competition_name: 'Sample Challenge',
    track: 'AI/ML',
    url: 'https://www.kaggle.com/competitions/sample-challenge/overview?x=1',
  };
  const match = (changes = {}, rules = RULES) =>
    run('Match Rule', { nodes: { 'Parse Email': [{ ...email, ...changes }] }, file: rules });
  const rulesFile = (...rules) => JSON.stringify({ default_action: 'log_only', rules });

  for (const [event_type, track, rule] of [
    ['competition', 'AI/ML', 'AI/ML Competitions'],
    ['competition', 'Data Science', 'Data Science Competitions'],
    ['competition', 'Other', 'All other competitions'],
    ['hackathon', 'AI/ML', 'AI/ML Hackathons'],
    ['hackathon', 'Other', 'All other hackathons'],
  ]) {
    test(`applies "${rule}" to a ${event_type} of track ${track}`, async () => {
      const [item, ...others] = await match({ event_type, track });
      assert.equal(others.length, 0);
      assert.equal(item.matched_rule, rule);
      assert.equal(item.action_type, 'telegram');
    });
  }

  for (const [url, slug] of [
    ['https://www.kaggle.com/competitions/sample-challenge/overview?x=1', 'sample-challenge'],
    ['https://www.kaggle.com/c/sample-challenge', 'sample-challenge'],
    ['https://www.kaggle.com/competitions', ''],
    ['', ''],
  ]) {
    test(`takes the slug "${slug}" from the URL "${url}"`, async () => {
      assert.equal((await match({ url }))[0].slug, slug);
    });
  }

  test('outputs one item per action of the rule', async () => {
    const actions = [{ type: 'telegram', config: { chat_id: '42' } }, { type: 'discord' }];
    const items = await match({}, rulesFile({ name: 'Two', match: { track: ['*'] }, actions }));
    assert.deepEqual(
      items.map((item) => [item.action_type, item.action_config]),
      [
        ['telegram', { chat_id: '42' }],
        ['discord', { chat_id: '' }],
      ]
    );
  });

  test('filters on the keywords of the name, whatever the case', async () => {
    const rule = { name: 'Named', match: { track: ['*'], keyword_in_name: ['SAMPLE'] }, actions: [{ type: 'telegram' }] };
    assert.equal((await match({}, rulesFile(rule)))[0].matched_rule, 'Named');
    assert.equal((await match({ competition_name: 'Else' }, rulesFile(rule)))[0].matched_rule, 'Default Action');
  });

  test('uses the default action when no rule matches', async () => {
    const [item] = await match({}, rulesFile());
    assert.equal(item.matched_rule, 'Default Action');
    assert.equal(item.action_type, 'log_only');
  });

  test('fails on a rules file that is not JSON', async () => {
    await assert.rejects(match({}, 'not json'), SyntaxError);
  });
});

describe('Inject Chat ID', () => {
  const inject = (chat_id, config = CONFIG) =>
    run('Inject Chat ID', {
      nodes: { 'Match Rule': [{ slug: 'sample', action_config: { chat_id, message_template: 'Hi' } }] },
      file: config,
    });

  test('uses the default chat id, as text, and keeps the other fields', async () => {
    assert.deepEqual(await inject(''), [
      { slug: 'sample', action_config: { chat_id: '1000', message_template: 'Hi' } },
    ]);
  });

  test('prefers the chat id of the rule', async () => {
    assert.equal((await inject('42'))[0].action_config.chat_id, '42');
  });

  test('gives an empty chat id when none is configured', async () => {
    assert.equal((await inject('', '{}'))[0].action_config.chat_id, '');
  });

  test('fails on a config file that is not JSON', async () => {
    await assert.rejects(inject('', 'not json'), SyntaxError);
  });
});

describe('Stash Pending Callback', () => {
  const NOW = Date.parse('2027-01-31T08:00:00.000Z');
  const item = {
    slug: 'sample-challenge',
    url: 'https://www.kaggle.com/competitions/sample-challenge',
    competition_name: 'Sample Challenge',
    email_id: 'email-direct',
    action_config: { chat_id: '1000' },
  };

  async function stash(t, files, changes = {}) {
    t.mock.timers.enable({ apis: ['Date'], now: NOW });
    const modules = { fs: fakeFs(files), crypto };
    const [output] = await run('Stash Pending Callback', { input: [{ ...item, ...changes }], modules });
    return { output, saved: JSON.parse(files[STASH]) };
  }

  test('creates the file with the entry of the notification', async (t) => {
    const { output, saved } = await stash(t, {});
    assert.match(output.shortid, /^[0-9a-f]{8}$/);
    assert.equal(output.pending_callback_size, 1);
    assert.equal(output.slug, item.slug);
    assert.deepEqual(saved, [
      {
        shortid: output.shortid,
        competition_id: 'sample-challenge',
        competition_url: item.url,
        competition_name: 'Sample Challenge',
        chat_id: '1000',
        message_id: null,
        email_id: 'email-direct',
        ts: '2027-01-31T08:00:00.000Z',
      },
    ]);
  });

  test('keeps the entries of the last 30 days and drops the others', async (t) => {
    const entry = (shortid, age) => ({ shortid, ts: new Date(NOW - age).toISOString() });
    const files = {
      [STASH]: JSON.stringify([
        entry('recent', DAY),
        entry('limit', 30 * DAY),
        entry('expired', 30 * DAY + 1),
        { shortid: 'no-date' },
      ]),
    };
    const { output, saved } = await stash(t, files);
    assert.deepEqual(saved.map((e) => e.shortid), ['recent', 'limit', output.shortid]);
  });

  test('writes one entry per notification, with distinct ids at the same instant', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: NOW });
    const files = {};
    const output = await run('Stash Pending Callback', { input: [item, item], modules: { fs: fakeFs(files), crypto } });
    const saved = JSON.parse(files[STASH]);
    assert.deepEqual(saved.map((e) => e.shortid), output.map((o) => o.shortid));
    assert.equal(new Set(saved.map((e) => e.shortid)).size, 2);
  });

  test('stores "unknown" when the email had no direct Kaggle link', async (t) => {
    assert.equal((await stash(t, {}, { slug: '' })).saved[0].competition_id, 'unknown');
  });

  for (const content of ['not json', '{}']) {
    test(`starts a new list when the file holds "${content}"`, async (t) => {
      assert.equal((await stash(t, { [STASH]: content })).saved.length, 1);
    });
  }

  test('fails when the file cannot be read, without writing', async () => {
    const denied = () => {
      throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
    };
    const files = {};
    const modules = { fs: { ...fakeFs(files), readFileSync: denied }, crypto };
    await assert.rejects(run('Stash Pending Callback', { input: [item], modules }), /EACCES/);
    assert.deepEqual(files, {});
  });
});

describe('Send Telegram', () => {
  const text = (json) => evaluateExpression(WORKFLOW, 'Send Telegram', 'text', json);
  const item = { event_type: 'competition', competition_name: 'Sample', action_config: {} };

  test('fills every placeholder of the template', () => {
    const message_template = '{event_type}|{competition_name}|{track}|{deadline}|{prize}|{url}';
    const values = { track: 'Other', deadline: 'March 5, 2027', prize: '$50,000', url: 'https://www.kaggle.com/c/x' };
    assert.equal(
      text({ ...item, ...values, action_config: { message_template } }),
      'competition|Sample|Other|March 5, 2027|$50,000|https://www.kaggle.com/c/x'
    );
  });

  test('escapes the Markdown characters of the values, not those of the template', () => {
    assert.equal(
      text({ ...item, competition_name: 'a_b *c* [d] `e` $&', action_config: { message_template: '*Name:* {competition_name}' } }),
      '*Name:* a\\_b \\*c\\* \\[d] \\`e\\` $&'
    );
  });

  test('has a default message when the rule has no template', () => {
    assert.equal(text(item), '🔔 New competition: Sample');
  });
});

describe('Log (Fallback)', () => {
  test('logs the action and passes the item on', async () => {
    const lines = [];
    const item = { action_type: 'discord', competition_name: 'Sample', matched_rule: 'Two' };
    const output = await run('Log (Fallback)', {
      input: [item],
      console: { log: (...parts) => lines.push(parts.join(' ')) },
    });
    assert.deepEqual(output, [item]);
    assert.deepEqual(lines, ['Unhandled action type: discord', 'Competition: Sample', 'Matched rule: Two']);
  });
});

describe('from the emails to the notifications', () => {
  // Same order as the workflow. What reaches the end is what Send Telegram sends.
  async function notify(...input) {
    const parsed = await run('Parse Email', { input });
    const matched = await run('Match Rule', { input: parsed, nodes: { 'Parse Email': parsed }, file: RULES });
    const addressed = await run('Inject Chat ID', { input: matched, nodes: { 'Match Rule': matched }, file: CONFIG });
    return run('Stash Pending Callback', { input: addressed, modules: { fs: fakeFs(), crypto } });
  }
  const names = (items) => items.map((item) => item.competition_name);

  test('one email gives one notification', async () => {
    const [item, ...others] = await notify(emails.directLink);
    assert.equal(others.length, 0);
    assert.equal(item.competition_name, 'Sample Challenge');
    assert.equal(item.action_config.chat_id, '1000');
  });

  test('two emails in one poll give two notifications', async () => {
    const items = await notify(emails.directLink, emails.outlookCommentOnly);
    assert.deepEqual(names(items), ['Sample Challenge', 'Sample Hackathon']);
    assert.deepEqual(items.map((item) => item.matched_rule), ['All other competitions', 'All other hackathons']);
    assert.equal(new Set(items.map((item) => item.shortid)).size, 2);
  });

  test('an email without a Kaggle link still gives a notification', async () => {
    assert.deepEqual(names(await notify(emails.redirectOnly)), ['Sample Redirect']);
  });
});
