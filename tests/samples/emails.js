// Invented launch emails, shaped like the real ones as the audit describes them
// (docs/audits/2026-12-24-relaunch-state-of-play.md, M3). No real email or personal data.
'use strict';

const REDIRECT = 'https://c.gle/AbCdEf123456';

const page = (button, deadlineLabel) => `<html><body>
  <h1>Sample Challenge</h1>
  <p>Predict the yield of a sample field.</p>
  ${button}
  <p><b>Total Prizes:</b> $50,000</p>
  <p><b>${deadlineLabel}:</b> March 5, 2027</p>
</body></html>`;

const outlookComment = (url) =>
  `<!--[if mso]><v:roundrect href="${url}" arcsize="10%"><center>Join</center></v:roundrect><![endif]-->`;

const link = (url) => `<a href="${url}">Join</a>`;

const directLink = {
  id: 'email-direct',
  subject: 'Competition Launch: Sample Challenge',
  html: page(link('https://www.kaggle.com/competitions/sample-challenge?utm_source=email'), 'Entry Deadline'),
};

const outlookCommentOnly = {
  id: 'email-outlook',
  subject: 'Hackathon Launch: Sample Hackathon',
  html: page(
    outlookComment('https://www.kaggle.com/competitions/sample-hackathon?utm_source=email') + link(REDIRECT),
    'Final Submission'
  ),
};

const redirectOnly = {
  id: 'email-redirect',
  subject: 'Competition Launch: Sample Redirect',
  html: page(link(REDIRECT), 'Entry Deadline'),
};

module.exports = { directLink, outlookCommentOnly, redirectOnly };
