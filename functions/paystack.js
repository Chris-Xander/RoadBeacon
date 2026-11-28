'use strict';

const crypto = require('crypto');

const PAYSTACK_BASE_URL = 'https://api.paystack.co';

async function paystackRequest(path, { secret, method = 'GET', body } = {}) {
  if (!secret) {
    throw new Error('ROADBEACON_PAYSTACK_SECRET_KEY is not configured.');
  }

  const response = await fetch(`${PAYSTACK_BASE_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const payload = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, ...payload };
}

function verifyPaystackSignature(rawBody, signature, secret) {
  if (!rawBody || !signature || !secret) return false;
  const expected = crypto
    .createHmac('sha512', secret)
    .update(rawBody)
    .digest('hex');
  const received = Array.isArray(signature) ? signature[0] : String(signature);
  if (expected.length !== received.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(received, 'utf8'));
}

// The passenger pays the Paystack fee so the platform settles exactly
// base fare + platform fee. The fee is grossed up with ceil to avoid a shortfall.
function computeFareBreakdown(baseFarePesewas, platformFeePesewas, processingRate) {
  const base = Math.max(0, Math.round(Number(baseFarePesewas) || 0));
  const platformFee = Math.max(0, Math.round(Number(platformFeePesewas) || 0));
  const rate = Number(processingRate) || 0;
  const settlement = base + platformFee;
  const processingFee = Math.ceil((settlement * rate) / (1 - rate));

  return {
    baseFarePesewas: base,
    platformFeePesewas: platformFee,
    processingFeePesewas: processingFee,
    totalPayablePesewas: settlement + processingFee,
    settlementPesewas: settlement,
    driverSharePesewas: base,
    platformNetPesewas: platformFee,
  };
}

module.exports = {
  paystackRequest,
  verifyPaystackSignature,
  computeFareBreakdown,
};
