import { createApiClient } from './client'

export { ApiError, createApiClient } from './client'
export type { RequestOptions } from './client'

export const api = createApiClient(
  import.meta.env.VITE_API_BASE_URL || '/api/v1',
)
