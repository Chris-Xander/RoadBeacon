import { httpsCallable } from 'firebase/functions'
import { functions } from '../firebase/config'

function call(name, payload) {
  const callable = httpsCallable(functions, name)
  return callable(payload).then((result) => result.data)
}

export function getRideQuote(rideId) {
  return call('getRideQuote', { rideId })
}

export function initiatePayment(quoteId) {
  return call('initiatePayment', { quoteId })
}

export function createDriverSubaccount(payload) {
  return call('createDriverSubaccount', payload)
}

export function refreshDriverSubaccount(uid) {
  return call('refreshDriverSubaccount', { uid })
}

export function createBoardingToken(rideId) {
  return call('createBoardingToken', { rideId })
}

export function recordScan(token) {
  return call('recordScan', { token })
}

export function confirmBoarding(rideId) {
  return call('confirmBoarding', { rideId })
}

export function markCashBoarding(rideId) {
  return call('markCashBoarding', { rideId })
}

export function requestRefund(payload) {
  return call('requestRefund', payload)
}

export function approveRefund(refundId) {
  return call('approveRefund', { refundId })
}

export function overrideRefundDecision(payload) {
  return call('overrideRefundDecision', payload)
}
