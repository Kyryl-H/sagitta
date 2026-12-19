import { test } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import {
  codeChallenge,
  deriveStateKey,
  googleDisplayName,
  googleErrorPath,
  sameToken,
  signOAuthState,
  verifyOAuthState,
  type OAuthState,
} from '../src/auth/google-state.js';

const key = deriveStateKey('test-refresh-secret');
const state: OAuthState = {
  state: 's1',
  nonce: 'n1',
  verifier: 'v1',
  intent: 'register',
  role: 'venue',
  next: '/venue/5',
};

test('oauth state: signed cookie round-trips', () => {
  assert.deepEqual(verifyOAuthState(signOAuthState(state, key), key), state);
});

test('oauth state: other keys, tokens and garbage are rejected', () => {
  const token = signOAuthState(state, key);
  assert.equal(verifyOAuthState(token, deriveStateKey('other-secret')), null);
  assert.equal(verifyOAuthState(token.slice(0, -2) + 'xx', key), null);
  assert.equal(verifyOAuthState(undefined, key), null);
  // A token signed with the same key for another purpose (no audience) doesn't pass
  assert.equal(verifyOAuthState(jwt.sign({ ...state }, key), key), null);
  // Unknown role or intent
  const forged = jwt.sign({ ...state, role: 'admin' }, key, { audience: 'google-oauth-state' });
  assert.equal(verifyOAuthState(forged, key), null);
});

test('oauth state: the state key is not the raw refresh secret', () => {
  assert.notEqual(key.toString('utf8'), 'test-refresh-secret');
  assert.equal(key.length, 32);
});

test('pkce: S256 challenge from RFC 7636 example', () => {
  assert.equal(
    codeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),
    'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
  );
});

test('sameToken: equal strings only', () => {
  assert.equal(sameToken('abc', 'abc'), true);
  assert.equal(sameToken('abd', 'abc'), false);
  assert.equal(sameToken('ab', 'abc'), false);
  assert.equal(sameToken(['abc'], 'abc'), false);
});

test('display name: name, then given name, then email', () => {
  assert.equal(googleDisplayName({ name: ' Кирил Г. ' }), 'Кирил Г.');
  assert.equal(googleDisplayName({ name: '', given_name: 'Віка' }), 'Віка');
  assert.equal(googleDisplayName({ email: 'liza.test@gmail.com' }), 'liza.test');
  assert.equal(googleDisplayName({ name: 'a'.repeat(150) }).length, 100);
  assert.equal(googleDisplayName({ name: 'Bad\u0000Name' }), 'BadName');
});

test('error path: back to the page the user came from, next kept', () => {
  assert.equal(
    googleErrorPath('login', 'buyer', 'cancelled', null),
    '/login?google_error=cancelled',
  );
  assert.equal(
    googleErrorPath('register', 'venue', 'terms', '/venue'),
    '/register/venue?google_error=terms&next=%2Fvenue',
  );
  assert.equal(
    googleErrorPath('register', 'buyer', 'failed', null),
    '/register?google_error=failed',
  );
});
