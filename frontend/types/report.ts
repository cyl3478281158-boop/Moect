export type ReportRange = '7d' | '30d' | '90d' | 'year' | 'all' | 'custom'

export interface ReportSettings {
  range: ReportRange
  sort: string
  top: number
  view: 'table' | 'cards'
  show_overview: boolean
  show_rhythm: boolean
  show_content: boolean
  show_milestones: boolean
  show_ratio: boolean
  include_system: boolean
  show_phrases: boolean
  cache_hours: number
}

export interface ReportSummary {
  total: number
  mine: number
  theirs: number
  mine_ratio: number
  theirs_ratio: number
  days: number
  span_days: number
  coverage: number
  first_time: number | null
  last_time: number | null
  longest_streak: number
  longest_silence_days: number
  peak_day: { day: string; count: number }
  daily_average: number
  voice_seconds: number
  media: number
  chat_seconds: number
  daily_chat_seconds: number
  late_night_ratio: number
  weekend_ratio: number
}

export interface SessionReport {
  session: string
  name: string
  is_group: boolean
  range: { start: number | null; end: number | null }
  summary: ReportSummary
  daily: { day: string; total: number; mine: number; theirs: number }[]
  heatmap: number[][]
  types: { kind: string; label: string; count: number }[]
  senders: { name: string; count: number; mine: boolean }[]
  latency: { samples: number; median: number; p90: number; quick_rate: number }
  initiative: { mine: number; theirs: number; turns: number }
  bursts: { minutes: number; messages: number }
  milestones: { n: number; time: number }[]
  phrases: { text: string; count: number }[]
  longest: { length: number; text: string; time: number }
  generated_at: string
  cached?: boolean
}

export interface RankRow {
  username: string
  name: string
  is_group: boolean
  avatar_url: string
  total: number
  mine: number
  theirs: number
  days: number
  balance: number
  average: number
  chat_seconds: number
  first_time: number | null
  last_time: number | null
  trend: number[]
}

export interface RankResult {
  rows: RankRow[]
  total: number
  sort: string
  kind: string
  start: number | null
  end: number | null
  trend_days: number
  generated_at: string
  cached?: boolean
}
