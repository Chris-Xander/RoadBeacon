import { describe, expect, it } from 'vitest'
import { computeFareBreakdown, verifyPaystackSignature } from './paystack'
import { createHmac } from 'node:crypto'

describe('computeFareBreakdown', () => {
  it('grosses up the fee so settlement covers fare plus platform fee', () => {
    const result = computeFareBreakdown(350, 800, 0.0195)
    expect(result.settlementPesewas).toBe(1150)
    expect(result.driverSharePesewas).toBe(350)
    expect(result.platformNetPesewas).toBe(800)
    expect(result.totalPayablePesewas).toBeGreaterThan(1150)
    expect(result.totalPayablePesewas - result.processingFeePesewas).toBe(1150)
  })
})

describe('verifyPaystackSignature', () => {
  it('accepts a valid signature and rejects tampering', () => {
    const body = JSON.stringify({ event: 'charge.success' })
    const secret = 'roadbeacon_test_secret'
    const signature = createHmac('sha512', secret).update(body).digest('hex')

    expect(verifyPaystackSignature(body, signature, secret)).toBe(true)
    expect(verifyPaystackSignature(`${body}x`, signature, secret)).toBe(false)
    expect(verifyPaystackSignature(body, 'bad', secret)).toBe(false)
  })
})
