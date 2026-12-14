// Node 24+, no network or production credentials required.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { stripTypeScriptTypes } = require('node:module');
const { readFileSync } = require('node:fs');
function load(file, name, deps) {
  const src = readFileSync('src/' + file + '.ts', 'utf8').replace(/^import .*$/gm, '').replace(/^export /gm, '');
  return Function(...Object.keys(deps), stripTypeScriptTypes(src) + '\nreturn ' + name)(...Object.values(deps));
}

test('PayPhone declines, simultaneous approvals and page reloads', async () => {
  let saved = { status: 'awaiting_payment', orderNumber: 'TEST' }, alerts = 0;
  const Order = {
    findOne: async () => ({ ...saved }), findById: async () => saved,
    findOneAndUpdate: async (query, update) => {
      if (saved.status === query.status.$ne) return null;
      return saved = { ...saved, ...update.$set };
    }
  };
  const data = { statusCode: 2, transactionStatus: 'Canceled' };
  const noop = () => {};
  const confirm = load('controllers/store.controller', 'confirmPayphonePayment', {
    Order, axios: { post: async () => ({data}) }, inBackground: noop, sendPaymentConfirmedEmail: noop,
    sendPurchaseToMeta: noop, flushSales: () => alerts++
  });
  const run = () => confirm({body:{id:1,clientTransactionId:'TEST'}}, {json: value => assert.equal(value.approved, saved.status === 'paid')}, e => { throw e });
  await run();
  assert.equal(alerts, 0);
  assert.equal(saved.alertDue, undefined);
  Object.assign(data, { statusCode: 3, transactionStatus: 'Approved' });
  await Promise.all([run(), run()]);
  await run();
  assert.equal(alerts, 1);
  assert.ok(saved.alertDue instanceof Date);
});

test('retry with identical key, no customer details', async () => {
  const calls = [];
  let pending = { items:[{quantity:2,name:'Rosa'}], customer:{email:'private'}, total:42, orderNumber:'TEST' };
  class Resend {
    emails = {send: async (...args) => calls.push(args) === 1 ? {error:true} : {data:{id:'ok'}}};
  }
  const flush = load('services/sales.service', 'flushSales', {
    Order: {findOneAndUpdate: async () => pending, updateOne: async () => pending = null},
    process:{env:{RESEND_API_KEY:'test', SALE_ALERT_TO:'a@example.org,b@example.org'}},
    Resend, storeUrl: () => 'https://example.org', setTimeout: fn => fn()
  });
  await flush();
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(calls[0][1].idempotencyKey, 'sale/TEST');
  assert.deepEqual(calls[0][0].to, ['a@example.org','b@example.org']);
  assert.doesNotMatch(calls[0][0].text,/private/);
});

test('daily cutoff in Guayaquil and minimum distinct order count', async () => {
  const times = [];
  const rank = load('services/gifts.service','giftRanking',{
    model: () => ({findOne: ({cutoff}) => ({lean: () => { times.push(cutoff.toISOString()); }}),
      findOneAndUpdate: (_, change) => change.$setOnInsert}),
    Schema: class {}, Order:{aggregate: pipeline => {
      assert.equal(pipeline[0].$match.status, 'paid');
      return {option: () => [{_id:'RP40',orders:3},{_id:'BV0500',orders:2}]};
    }}
  });
  const eight = Date.parse('2026-12-15T08:00:00-05:00');
  await rank(eight-1);
  assert.deepEqual(await rank(eight),['RP40']);
  await rank(eight+1);
  assert.deepEqual(times,['2026-12-14T13:00:00.000Z','2026-12-15T13:00:00.000Z']);
});

test('a new payment takes priority over older failed notifications', async () => {
  let filter;
  const flush = load('services/sales.service', 'flushSales', {
    Order: {findOneAndUpdate: async query => {filter = query; return null;}},
    process:{env:{RESEND_API_KEY:'test', SALE_ALERT_TO:'a@example.org'}},
    Resend: class {}
  });
  await flush('BRV-NEW');
  assert.equal(filter.orderNumber, 'BRV-NEW');
  assert.equal(filter.status, 'paid');
});

test('scheduled retry continues when an earlier email fails', async () => {
  const queue = ['older', 'next'].map(orderNumber => ({orderNumber, items:[], total:20}));
  const sent = [];
  class Resend {
    emails = {send: async ({subject}) => subject.endsWith('older') ? {error:true} : {data:{id:'ok'}}};
  }
  const flush = load('services/sales.service', 'flushSales', {
    Order: {findOneAndUpdate: async () => queue.shift(), updateOne: async (_, op) => sent.push(op.$set.alertId)},
    process:{env:{RESEND_API_KEY:'test', SALE_ALERT_TO:'a@example.org'}},
    Resend, storeUrl: () => 'https://example.org', setTimeout: fn => fn()
  });
  await assert.rejects(flush(), /pending: older/);
  assert.deepEqual(sent, ['ok']);
});
