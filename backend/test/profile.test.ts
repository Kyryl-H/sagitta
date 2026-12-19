import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changePasswordSchema, updateProfileSchema } from '../src/profile/profile.schemas.js';

test('profile name: trimmed, required, up to 100 characters', () => {
  assert.deepEqual(updateProfileSchema.parse({ name: '  Кирил  ' }), { name: 'Кирил' });
  assert.equal(updateProfileSchema.safeParse({ name: '   ' }).success, false);
  assert.equal(updateProfileSchema.safeParse({ name: 'a'.repeat(101) }).success, false);
});

test('password change: new one has registration rules and must differ', () => {
  assert.equal(
    changePasswordSchema.safeParse({ currentPassword: 'oldpass11', newPassword: 'newpass22' })
      .success,
    true,
  );

  const short = changePasswordSchema.safeParse({ currentPassword: 'x', newPassword: 'short1' });
  assert.equal(short.success, false);
  assert.equal(short.error.issues[0].path[0], 'newPassword');

  const same = changePasswordSchema.safeParse({
    currentPassword: 'samepass1',
    newPassword: 'samepass1',
  });
  assert.equal(same.success, false);
  assert.match(same.error.issues[0].message, /відрізнятися/);

  const missing = changePasswordSchema.safeParse({ newPassword: 'newpass22' });
  assert.equal(missing.error?.issues[0].path[0], 'currentPassword');
});
