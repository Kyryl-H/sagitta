import { createHmac, timingSafeEqual } from 'node:crypto';

// WayForPay adapter: everything provider-specific lives here, the rest of the app
// only sees our own payment statuses (see classifyStatus). Pure functions with the
// credentials passed in, so tests don't need .env; provider.ts binds them to config.
// Docs: Purchase https://wiki.wayforpay.com/en/view/852102,
// Check status https://wiki.wayforpay.com/en/view/852117

export const PAY_URL = 'https://secure.wayforpay.com/pay';
const API_URL = 'https://api.wayforpay.com/api';
const API_TIMEOUT_MS = 8000;
// reasonCode for "Ok" in API answers
const REASON_OK = 1100;

export type Credentials = { account: string; secret: string; domain: string };

// HMAC-MD5 over the values joined with ";" (the format WayForPay signs everything with)
export function sign(parts: (string | number)[], secret: string): string {
  return createHmac('md5', secret).update(parts.join(';'), 'utf8').digest('hex');
}

function sameSignature(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}

// Kopecks -> "25" / "25.5" / "25.05": the same string goes into the form and the signature
export function formatAmount(kop: number): string {
  return String(Math.round(kop) / 100);
}

export type CheckoutForm = {
  action: string;
  method: 'POST';
  // Ordered name/value pairs; "productName[]" etc. repeat for every product line
  fields: { name: string; value: string }[];
};

type CheckoutInput = {
  orderReference: string;
  orderDate: number; // unix seconds, must stay the same for the whole life of the order
  amountKop: number;
  productName: string;
  productCount: number;
  productPriceKop: number;
  timeoutSeconds: number;
  returnUrl: string;
  serviceUrl: string;
};

// Signed form the browser POSTs to WayForPay (the buyer pays on their page)
export function checkoutForm(creds: Credentials, input: CheckoutInput): CheckoutForm {
  const amount = formatAmount(input.amountKop);
  const price = formatAmount(input.productPriceKop);
  const count = String(input.productCount);
  const signature = sign(
    [
      creds.account,
      creds.domain,
      input.orderReference,
      input.orderDate,
      amount,
      'UAH',
      input.productName,
      count,
      price,
    ],
    creds.secret,
  );
  const fields: [string, string][] = [
    ['merchantAccount', creds.account],
    ['merchantAuthType', 'SimpleSignature'],
    ['merchantDomainName', creds.domain],
    ['merchantTransactionSecureType', 'AUTO'],
    ['merchantSignature', signature],
    ['orderReference', input.orderReference],
    ['orderDate', String(input.orderDate)],
    ['amount', amount],
    ['currency', 'UAH'],
    ['productName[]', input.productName],
    ['productCount[]', count],
    ['productPrice[]', price],
    ['orderTimeout', String(Math.max(60, Math.floor(input.timeoutSeconds)))],
    ['language', 'UA'],
    ['returnUrl', input.returnUrl],
    ['serviceUrl', input.serviceUrl],
  ];
  return {
    action: PAY_URL,
    method: 'POST',
    fields: fields.map(([name, value]) => ({ name, value })),
  };
}

// Fields of a serviceUrl callback / CHECK_STATUS answer we rely on
export type ProviderPayload = {
  merchantAccount?: string;
  orderReference?: string;
  merchantSignature?: string;
  amount?: number | string;
  currency?: string;
  authCode?: string;
  cardPan?: string;
  transactionStatus?: string;
  reasonCode?: number | string;
  reason?: string;
};

const value = (v: unknown) => (v === undefined || v === null ? '' : String(v));

// Signature of a callback and of a CHECK_STATUS answer (same field order)
export function verifyPayload(creds: Credentials, payload: ProviderPayload): boolean {
  if (!payload.merchantSignature || !creds.account || payload.merchantAccount !== creds.account) {
    return false;
  }
  const expected = sign(
    [
      value(payload.merchantAccount),
      value(payload.orderReference),
      value(payload.amount),
      value(payload.currency),
      value(payload.authCode),
      value(payload.cardPan),
      value(payload.transactionStatus),
      value(payload.reasonCode),
    ],
    creds.secret,
  );
  return sameSignature(expected, String(payload.merchantSignature));
}

// What we must answer to a callback, otherwise WayForPay keeps resending it for days
export function acceptAnswer(
  secret: string,
  orderReference: string,
  now = Math.floor(Date.now() / 1000),
) {
  return {
    orderReference,
    status: 'accept',
    time: now,
    signature: sign([orderReference, 'accept', now], secret),
  };
}

export type OurPaymentEvent = 'succeeded' | 'failed' | 'refunded' | 'pending';

// WayForPay transactionStatus -> what it means for us
export function classifyStatus(status: string | undefined): OurPaymentEvent {
  switch (status) {
    case 'Approved':
      return 'succeeded';
    case 'Declined':
    case 'Expired':
      return 'failed';
    case 'Refunded':
    case 'Voided':
      return 'refunded';
    default:
      // InProcessing, WaitingAuthComplete, Pending, RefundInProcessing: not final yet
      return 'pending';
  }
}

async function callApi(
  body: Record<string, unknown>,
): Promise<ProviderPayload & Record<string, unknown>> {
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`WayForPay API answered ${res.status}`);
  return (await res.json()) as ProviderPayload & Record<string, unknown>;
}

// Ask WayForPay about an order (used when the buyer comes back, the callback may still be on its way)
export async function checkStatus(
  creds: Credentials,
  orderReference: string,
): Promise<ProviderPayload | null> {
  const answer = await callApi({
    transactionType: 'CHECK_STATUS',
    merchantAccount: creds.account,
    orderReference,
    merchantSignature: sign([creds.account, orderReference], creds.secret),
    apiVersion: 1,
  });
  // An unknown order comes back without a signature: nothing to apply
  return verifyPayload(creds, answer) ? answer : null;
}

export type RefundResult = { ok: true; final: boolean } | { ok: false; error: string };

// Full refund of an order. final = money is back (Refunded/Voided), not final = still in processing
export async function refund(
  creds: Credentials,
  orderReference: string,
  amountKop: number,
): Promise<RefundResult> {
  const amount = formatAmount(amountKop);
  const answer = await callApi({
    transactionType: 'REFUND',
    merchantAccount: creds.account,
    orderReference,
    amount,
    currency: 'UAH',
    comment: 'Повернення коштів за бронь Їжик',
    merchantSignature: sign([creds.account, orderReference, amount, 'UAH'], creds.secret),
    apiVersion: 1,
  });
  const status = String(answer.transactionStatus ?? '');
  if (
    Number(answer.reasonCode) === REASON_OK ||
    ['Refunded', 'Voided', 'RefundInProcessing'].includes(status)
  ) {
    return { ok: true, final: status === 'Refunded' || status === 'Voided' };
  }
  return {
    ok: false,
    error: `${status || 'error'}: ${String(answer.reason ?? answer.reasonCode ?? '')}`.slice(
      0,
      300,
    ),
  };
}
