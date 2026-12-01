const MESSAGES = {
  'auth/email-already-in-use': 'That email address is already in use. Try signing in instead.',
  'auth/wrong-password': 'That password is incorrect. Please try again.',
  'auth/user-not-found': 'We could not find an account for that email address.',
  'auth/invalid-credential': 'The email or password is incorrect. Please try again.',
  'auth/too-many-requests': 'Too many attempts. Please wait a moment and try again.',
  'auth/network-request-failed': 'Check your connection and try again.',
  'already-exists': 'That record already exists. Please try again.',
  'permission-denied': 'You do not have permission to do that.',
  'failed-precondition': 'This action is not available right now. Please try again.',
  unauthenticated: 'Please sign in and try again.',
  'not-found': 'We could not find what you were looking for.',
  'invalid-argument': 'Please check the details you entered and try again.',
  unavailable: 'The service is temporarily unavailable. Please try again shortly.',
  internal: 'Something went wrong on our end. Please try again.',
}

const NETWORK_MESSAGE = /failed to fetch|network|fetch|load failed/i

export function friendlyError(error) {
  console.error(
    'friendlyError',
    error?.code || error?.name || 'UNKNOWN',
    error?.message || String(error),
  )

  const rawCode = typeof error?.code === 'string' ? error.code : ''
  const code = rawCode.startsWith('functions/') ? rawCode.slice('functions/'.length) : rawCode
  const message = typeof error?.message === 'string' ? error.message : ''

  if (MESSAGES[code]) return MESSAGES[code]
  if (error?.name === 'NetworkError' || NETWORK_MESSAGE.test(message)) {
    return MESSAGES['auth/network-request-failed']
  }

  return 'Something went wrong. Please try again.'
}
