import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scramVerifier } from '../scripts/new-database-password.ts';

test('the scrambled password matches the known SCRAM-SHA-256 example', () => {
  // The user "user" with password "pencil" from RFC 7677.
  const salt = Buffer.from('W22ZaJ0SNY7soEsUEjb6gQ==', 'base64');
  assert.equal(
    scramVerifier('pencil', salt, 4096),
    'SCRAM-SHA-256$4096:W22ZaJ0SNY7soEsUEjb6gQ==$WG5d8oPm3OtcPnkdi4Uo7BkeZkBFzpcXkuLmtbsT4qY=:wfPLwcE6nTWhTAmQ7tl2KeoiWGPlZqQxSrmfPwDl2dU=',
  );
});
