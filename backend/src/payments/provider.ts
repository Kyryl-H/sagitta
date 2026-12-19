import { WAYFORPAY_DOMAIN, WAYFORPAY_MERCHANT_ACCOUNT, WAYFORPAY_SECRET_KEY } from '../config.js';
import * as wayforpay from './wayforpay.js';

// WayForPay bound to our merchant from .env: the only place the app gets credentials from
const creds: wayforpay.Credentials = {
  account: WAYFORPAY_MERCHANT_ACCOUNT,
  secret: WAYFORPAY_SECRET_KEY,
  domain: WAYFORPAY_DOMAIN,
};

export const { classifyStatus, formatAmount } = wayforpay;
export type { CheckoutForm, ProviderPayload } from './wayforpay.js';

export const checkoutForm = (input: Parameters<typeof wayforpay.checkoutForm>[1]) =>
  wayforpay.checkoutForm(creds, input);
export const verifyPayload = (payload: wayforpay.ProviderPayload) =>
  wayforpay.verifyPayload(creds, payload);
export const acceptAnswer = (orderReference: string) =>
  wayforpay.acceptAnswer(creds.secret, orderReference);
export const checkStatus = (orderReference: string) => wayforpay.checkStatus(creds, orderReference);
export const refund = (orderReference: string, amountKop: number) =>
  wayforpay.refund(creds, orderReference, amountKop);
