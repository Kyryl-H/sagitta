import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  acceptAnswer,
  checkoutForm,
  classifyStatus,
  formatAmount,
  sign,
  verifyPayload,
  type ProviderPayload,
} from '../src/payments/wayforpay.js';
import {
  commissionKop,
  createReservationSchema,
  pickupCodeSchema,
} from '../src/reservations/reservation.schemas.js';

const creds = { account: 'test_merch_n1', secret: 'test-secret', domain: 'izhyk.onrender.com' };

function signedCallback(overrides: Partial<ProviderPayload> = {}): ProviderPayload {
  const payload: ProviderPayload = {
    merchantAccount: creds.account,
    orderReference: 'izhyk-42',
    amount: 50,
    currency: 'UAH',
    authCode: '541963',
    cardPan: '41****8217',
    transactionStatus: 'Approved',
    reasonCode: 1100,
    ...overrides,
  };
  payload.merchantSignature = sign(
    [
      payload.merchantAccount,
      payload.orderReference,
      payload.amount,
      payload.currency,
      payload.authCode,
      payload.cardPan,
      payload.transactionStatus,
      payload.reasonCode,
    ] as (string | number)[],
    creds.secret,
  );
  return payload;
}

test('wayforpay sign: HMAC-MD5 over values joined with ";"', () => {
  const expected = createHmac('md5', 'key').update('a;b;25', 'utf8').digest('hex');
  assert.equal(sign(['a', 'b', 25], 'key'), expected);
  assert.equal(formatAmount(2500), '25');
  assert.equal(formatAmount(2550), '25.5');
  assert.equal(formatAmount(2505), '25.05');
});

test('wayforpay checkout form: signed in the documented field order', () => {
  const form = checkoutForm(creds, {
    orderReference: 'izhyk-42',
    orderDate: 1797700000,
    amountKop: 5000,
    productName: 'Круасани з маслом',
    productCount: 2,
    productPriceKop: 2500,
    timeoutSeconds: 900,
    returnUrl: 'https://izhyk.onrender.com/payments/wayforpay/return?reservation=42',
    serviceUrl: 'https://izhyk.onrender.com/api/payments/wayforpay/callback',
  });
  const field = (name: string) => form.fields.find((f) => f.name === name)?.value;
  const expected = sign(
    [
      'test_merch_n1',
      'izhyk.onrender.com',
      'izhyk-42',
      1797700000,
      '50',
      'UAH',
      'Круасани з маслом',
      '2',
      '25',
    ],
    creds.secret,
  );
  assert.equal(form.action, 'https://secure.wayforpay.com/pay');
  assert.equal(field('merchantSignature'), expected);
  assert.equal(field('amount'), '50');
  assert.equal(field('productPrice[]'), '25');
  assert.equal(field('orderTimeout'), '900');
});

test('wayforpay callback: valid signature passes, any change or another merchant fails', () => {
  const good = signedCallback();
  assert.equal(verifyPayload(creds, good), true);
  assert.equal(verifyPayload(creds, { ...good, amount: 1 }), false);
  assert.equal(verifyPayload(creds, { ...good, transactionStatus: 'Declined' }), false);
  assert.equal(verifyPayload({ ...creds, account: 'other' }, good), false);
  assert.equal(verifyPayload(creds, { ...good, merchantSignature: undefined }), false);
  // Without configured credentials nothing is trusted
  assert.equal(
    verifyPayload({ account: '', secret: '', domain: '' }, { ...good, merchantAccount: '' }),
    false,
  );
});

test('wayforpay accept answer and statuses', () => {
  const answer = acceptAnswer(creds.secret, 'izhyk-42', 1415379863);
  assert.deepEqual(answer, {
    orderReference: 'izhyk-42',
    status: 'accept',
    time: 1415379863,
    signature: sign(['izhyk-42', 'accept', 1415379863], creds.secret),
  });
  assert.equal(classifyStatus('Approved'), 'succeeded');
  assert.equal(classifyStatus('Declined'), 'failed');
  assert.equal(classifyStatus('Expired'), 'failed');
  assert.equal(classifyStatus('Refunded'), 'refunded');
  assert.equal(classifyStatus('Voided'), 'refunded');
  assert.equal(classifyStatus('InProcessing'), 'pending');
  assert.equal(classifyStatus(undefined), 'pending');
});

test('commission: 10%, at least 5 UAH, never more than the order', () => {
  assert.equal(commissionKop(20000), 2000); // 200 UAH -> 20 UAH
  assert.equal(commissionKop(3000), 500); // 30 UAH -> minimum 5 UAH
  assert.equal(commissionKop(300), 300); // 3 UAH order -> 3 UAH, not 5
  assert.equal(commissionKop(12345), 1235); // rounded to a kopeck
});

test('booking input: quantity 1-20, offer id digits, code exactly 4 digits', () => {
  assert.deepEqual(createReservationSchema.parse({ offerId: 7, quantity: '2' }), {
    offerId: '7',
    quantity: 2,
  });
  assert.equal(createReservationSchema.safeParse({ offerId: '7', quantity: 0 }).success, false);
  assert.equal(createReservationSchema.safeParse({ offerId: '7', quantity: 21 }).success, false);
  assert.equal(createReservationSchema.safeParse({ offerId: '7', quantity: 1.5 }).success, false);
  assert.equal(
    createReservationSchema.safeParse({ offerId: '7; DROP', quantity: 1 }).success,
    false,
  );
  assert.equal(pickupCodeSchema.parse({ code: ' 0427 ' }).code, '0427');
  assert.equal(pickupCodeSchema.safeParse({ code: '427' }).success, false);
  assert.equal(pickupCodeSchema.safeParse({ code: 'abcd' }).success, false);
});
