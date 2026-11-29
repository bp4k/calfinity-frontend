import { createApiClient } from './client'

export { ApiError, createApiClient } from './client'
export type { RequestOptions } from './client'
export { createEventApi } from './events'
export type {
  ApiErrorResponseDto,
  CalendarSystem,
  CreateEventRequestDto,
  EventModel,
  EventRequestOptions,
  EventResponseDto,
  RecurrenceFrequency,
  RecurrenceRuleDto,
  SourceDateDto,
  UpdateEventRequestDto,
} from './events'

export const api = createApiClient(
  import.meta.env.VITE_API_BASE_URL || '/api/v1',
)
