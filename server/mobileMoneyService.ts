/**
 * Provider adapters are unavailable until eligibility, configuration and verified
 * sandbox integration are approved. Missing adapters must never settle payments.
 */
export class MobileMoneyService {
  async processMTNPayment(_phoneNumber: string, _amount: number, _orderId: string) {
    return { success: false, code: 'PROVIDER_UNAVAILABLE', error: 'MTN payment processing is unavailable' };
  }

  async processOrangePayment(_phoneNumber: string, _amount: number, _orderId: string) {
    return { success: false, code: 'PROVIDER_UNAVAILABLE', error: 'Orange Money payment processing is unavailable' };
  }

  async verifyPayment(_transactionId: string, _provider: 'mtn' | 'orange') {
    return { success: false, verified: false, status: 'UNAVAILABLE', code: 'PROVIDER_UNAVAILABLE', error: 'Payment verification is unavailable' };
  }

  getSupportedMethods() {
    return [
      { id: 'mtn_money', name: 'MTN Mobile Money', supported: false, reason: 'Verified provider adapter unavailable' },
      { id: 'orange_money', name: 'Orange Money', supported: false, reason: 'Verified provider adapter unavailable' },
    ];
  }
}

export const mobileMoneyService = new MobileMoneyService();
