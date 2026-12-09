import assert from 'node:assert/strict';
import test from 'node:test';
import { getRepairSelection, repairServiceHref } from '../src/lib/repair-guide.ts';

test('repair links keep the instrument and tier across the editor and customer pages', () => {
  const tenor = getRepairSelection(new URLSearchParams('instrument=tenor&service=overhaul'));
  assert.deepEqual(tenor, {instrument:'tenor', service:'overhaul'});
  assert.equal(repairServiceHref('th', tenor), '/th/repair-services?instrument=tenor#saxophone-overhaul');
  const bassoon = getRepairSelection(new URLSearchParams('instrument=bassoon&service=basic'));
  assert.deepEqual(bassoon, {instrument:'bassoon', service:'standard'});
  assert.equal(repairServiceHref('en', bassoon), '/repair-services#bassoon-standard');
  assert.equal(repairServiceHref('th', {instrument:'other',service:'basic'}), '/th/booking?instrument=other&service=basic');
  assert.deepEqual(getRepairSelection(new URLSearchParams('instrument=unknown&service=unknown')), {instrument:'alto', service:'basic'});
});
