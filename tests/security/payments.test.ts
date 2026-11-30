import test from 'node:test';
import assert from 'node:assert/strict';
import { MobileMoneyService } from '../../server/mobileMoneyService';

test('unimplemented MTN and Orange adapters cannot report successful payment', async () => {
  const service = new MobileMoneyService();
  for (const result of await Promise.all([
    service.processMTNPayment('SYNTHETIC-NONROUTABLE', 1, 'SYNTHETIC-ORDER'),
    service.processOrangePayment('SYNTHETIC-NONROUTABLE', 1, 'SYNTHETIC-ORDER'),
  ])) {
    assert.equal(result.success, false);
    assert.equal(result.code, 'PROVIDER_UNAVAILABLE');
    assert.ok(!('data' in result));
  }
});
test('arbitrary references cannot be marked verified by an unavailable adapter', async () => {
  for (const provider of ['mtn', 'orange'] as const) {
    const result = await new MobileMoneyService().verifyPayment('SYNTHETIC-NOT-A-PROVIDER-TRANSACTION', provider);
    assert.equal(result.success, false);
    assert.equal(result.verified, false);
    assert.equal(result.status, 'UNAVAILABLE');
  }
});
test('unavailable providers are not advertised as supported payment integrations', () => {
  assert.ok(new MobileMoneyService().getSupportedMethods().every(method => !method.supported));
});
