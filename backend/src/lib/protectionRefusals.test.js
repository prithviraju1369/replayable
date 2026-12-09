import { test } from 'node:test';
import assert from 'node:assert/strict';
import { protectionRefusals } from './runAi.js';

const akamai = `<HTML><HEAD>\n<TITLE>Access Denied</TITLE>\n</HEAD><BODY>\n<H1>Access Denied</H1>\n \nYou don't have permission to access "http&#58;&#47;&#47;www&#46;example&#46;com&#47;mi&#47;auth&#47;v1&#47;loginWithCredentials" on this server.<P>\nReference&#32;&#35;18&#46;46bdc17&#46;1794628412&#46;21c3a827\n<P>https&#58;&#47;&#47;errors&#46;edgesuite&#46;net&#47;18&#46;46bdc17&#46;1794628412&#46;21c3a827</P>\n</BODY>\n</HTML>`;

test('every request the protection refused is listed, at whatever step, and nothing else', () => {
  const log = { entries: [
    { method: 'GET', url: 'https://www.example.com/', status: 200, type: 'document', step: 1 },
    { method: 'POST', url: 'https://www.example.com/mi/auth/v1/loginWithCredentials', status: 403, type: 'fetch', step: 5, responseBody: akamai },
    { method: 'POST', url: 'https://www.example.com/api/login', status: 401, type: 'fetch', step: 5, responseBody: '{"error":"Access denied","message":"Wrong password"}' },
    { method: 'GET', url: 'https://www.example.com/api/rates', status: 403, type: 'xhr', step: 7, responseBody: akamai },
  ] };
  const out = protectionRefusals(log);
  assert.equal(out.length, 2);
  assert.deepEqual(out.map(o => [o.method, o.address, o.status, o.step, o.vendor]), [
    ['POST', 'www.example.com/mi/auth/v1/loginWithCredentials', 403, 5, 'Akamai Bot Manager'],
    ['GET', 'www.example.com/api/rates', 403, 7, 'Akamai Bot Manager'],
  ]);
  assert.equal(out[0].reference, '18.46bdc17.1794628412.21c3a827');
  assert.deepEqual(protectionRefusals(null), []);
});
