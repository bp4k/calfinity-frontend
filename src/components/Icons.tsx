import {
  ArrowClockwise,
  ArrowRepeat,
  BoxArrowRight,
  CalendarEvent,
  CheckLg,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  GeoAlt,
  Gear,
  Link45deg,
  List,
  Pencil,
  People,
  PlusLg,
  TextLeft,
  ThreeDotsVertical,
  Trash3,
  XLg,
} from 'react-bootstrap-icons'
import type { IconProps } from 'react-bootstrap-icons'

/** The app's icon vocabulary, drawn with Bootstrap Icons. */
const icons = {
  menu: List,
  chevronLeft: ChevronLeft,
  chevronRight: ChevronRight,
  add: PlusLg,
  refresh: ArrowClockwise,
  edit: Pencil,
  trash: Trash3,
  close: XLg,
  people: People,
  check: CheckLg,
  location: GeoAlt,
  notes: TextLeft,
  clock: Clock,
  download: Download,
  moreVert: ThreeDotsVertical,
  settings: Gear,
  logout: BoxArrowRight,
  sync: ArrowRepeat,
  link: Link45deg,
  event: CalendarEvent,
} as const

export type IconName = keyof typeof icons

export default function Icon({
  name,
  size = 20,
  ...props
}: { name: IconName; size?: number } & Omit<IconProps, 'size'>) {
  const Glyph = icons[name]
  return <Glyph size={size} aria-hidden="true" focusable="false" {...props} />
}
