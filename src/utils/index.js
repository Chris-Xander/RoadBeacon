export function pesewasToGhs(amount) {
  return (Number(amount || 0) / 100).toFixed(2)
}

export function calculateFareBreakdown({
  baseFarePesewas,
  platformFeePesewas = 800,
  processingRate = 0.0195,
}) {
  const base = Number(baseFarePesewas || 0)
  const platformFee = Number(platformFeePesewas || 0)
  const net = base + platformFee
  const processingFeePesewas = Math.ceil((net * processingRate) / (1 - processingRate))
  const totalPayablePesewas = net + processingFeePesewas

  return {
    baseFarePesewas: base,
    platformFeePesewas: platformFee,
    processingFeePesewas,
    totalPayablePesewas,
    settlementPesewas: net,
    driverSharePesewas: base,
    // The processing fee is paid by the passenger but goes to Paystack.
    platformNetPesewas: platformFee,
  }
}
