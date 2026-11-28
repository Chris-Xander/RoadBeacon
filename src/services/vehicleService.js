import { httpsCallable } from 'firebase/functions'
import { functions } from '../firebase/config'

export async function setDriverOnline({ vehicleId, online }) {
  const callable = httpsCallable(functions, 'setDriverOnline')
  const result = await callable({ vehicleId, online })
  return result.data
}
