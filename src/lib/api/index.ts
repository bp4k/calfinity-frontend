import { createApiClient } from './client'

export { ApiError, createApiClient } from './client'
export type { RequestOptions } from './client'
export { exportCalendar } from './calendar-export'
export type { ExportRange } from './calendar-export'
export { createSharingApi } from './sharing'
export type { MemberRole, Membership } from './sharing'
export { createCalendarApi } from './calendars'
export type {
  Calendar,
  CalendarRole,
  CalendarType,
  CreateCalendarRequest,
  UpdateCalendarRequest,
} from './calendars'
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
