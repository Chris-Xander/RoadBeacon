import { describe, expect, it } from 'vitest'
import { calculateFareBreakdown, pesewasToGhs } from './index'

describe('pesewasToGhs', () => {
  it('formats pesewas as cedis', () => {
    expect(pesewasToGhs(350)).toBe('3.50')
    expect(pesewasToGhs(1500)).toBe('15.00')
    expect(pesewasToGhs()).toBe('0.00')
  })
})

describe('calculateFareBreakdown', () => {
  it('keeps the driver whole and adds platform plus processing fees', () => {
    const result = calculateFareBreakdown({ baseFarePesewas: 350 })
    expect(result.driverSharePesewas).toBe(350)
    expect(result.platformFeePesewas).toBe(80)
    expect(result.totalPayablePesewas).toBe(result.baseFarePesewas + result.platformFeePesewas + result.processingFeePesewas)
    expect(result.settlementPesewas).toBe(430)
    expect(result.platformNetPesewas).toBe(80)
  })

  it('uses the same rule for flat cab fares', () => {
    const result = calculateFareBreakdown({ baseFarePesewas: 1500 })
    expect(result.driverSharePesewas).toBe(1500)
    expect(result.platformFeePesewas).toBe(80)
    expect(result.settlementPesewas).toBe(1580)
    expect(result.totalPayablePesewas).toBe(1612)
  })
})
