import type { MouseEventHandler, ReactNode } from 'react'

export const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']

export function formatNumber(value: number) {
  return Number(value || 0).toLocaleString('zh-CN')
}

export function formatDate(value?: number | null) {
  if (!value) return '—'
  const date = new Date(value * 1000)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
}

export function formatDateTime(value?: number | null) {
  if (!value) return '—'
  const date = new Date(value * 1000)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  })
}

export function formatDuration(seconds: number) {
  const value = Math.max(0, Math.round(seconds || 0))
  if (value < 60) return `${value} 秒`
  if (value < 3600) return `${Math.round(value / 60)} 分钟`
  const hours = Math.floor(value / 3600)
  const minutes = Math.round((value % 3600) / 60)
  return minutes ? `${hours} 小时 ${minutes} 分` : `${hours} 小时`
}

export function formatPercent(value: number, digits = 0) {
  return `${(Number(value || 0) * 100).toFixed(digits)}%`
}

export function StatTile({ label, value, hint, long, onContextMenu }: { label: string; value: ReactNode; hint?: ReactNode; long?: boolean; onContextMenu?: MouseEventHandler<HTMLDivElement> }) {
  return <div className={'report-tile' + (long ? ' report-tile-long' : '')} onContextMenu={onContextMenu}>
    <span>{label}</span>
    <b>{value}</b>
    {hint ? <small>{hint}</small> : null}
  </div>
}

export function Sparkline({ values, width = 96, height = 28 }: { values: number[]; width?: number; height?: number }) {
  const data = values && values.length ? values : [0]
  const top = Math.max(1, ...data)
  const step = data.length > 1 ? 100 / (data.length - 1) : 0
  const points = data.map((value, index) => {
    const x = data.length > 1 ? index * step : 50
    const y = 30 - (value / top) * 26
    return `${x.toFixed(2)},${y.toFixed(2)}`
  })
  const line = `M${points.join(' L')}`
  return <svg className="report-sparkline" viewBox="0 0 100 30" width={width} height={height} aria-hidden="true">
    <path d={`${line} L100,30 L0,30 Z`} fill="currentColor" opacity={0.12} />
    <path d={line} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
}

export function TrendChart({ daily, onContextMenu }: { daily: { day: string; total: number }[]; onContextMenu?: MouseEventHandler<HTMLDivElement> }) {
  const source = (daily || []).filter(item => item && item.day)
  if (!source.length) return <p className="report-empty-line">这段时间还没有消息。</p>
  const step = Math.max(1, Math.ceil(source.length / 90))
  const points = source.filter((_, index) => index % step === 0 || index === source.length - 1)
  const top = Math.max(1, ...points.map(item => item.total))
  const width = 100
  const height = 32
  const coords = points.map((item, index) => {
    const x = points.length > 1 ? (index / (points.length - 1)) * width : width / 2
    const y = height - 2 - (item.total / top) * (height - 6)
    return { x, y, item }
  })
  const line = `M${coords.map(point => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' L')}`
  return <div className="report-trend" onContextMenu={onContextMenu}>
    <div className="report-trend-peak">峰值 {formatNumber(top)} 条</div>
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-label="每日消息趋势">
      <path d={`${line} L${width},${height} L0,${height} Z`} fill="currentColor" opacity={0.1} />
      <path d={line} fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
    <div className="report-trend-axis"><span>{source[0].day}</span><span>{source[source.length - 1].day}</span></div>
  </div>
}

export function recentDelta(daily: { day: string; total: number }[] | undefined) {
  const list = (daily || []).slice(-14)
  if (list.length < 8) return null
  const cut = list.length - 7
  const recent = list.slice(cut).reduce((sum, item) => sum + (item.total || 0), 0)
  const previous = list.slice(0, cut).reduce((sum, item) => sum + (item.total || 0), 0)
  if (!previous) return { recent, ratio: recent ? 1 : 0 }
  return { recent, ratio: (recent - previous) / previous }
}

export function Heatmap({ hours, onContextMenu }: { hours: number[][]; onContextMenu?: MouseEventHandler<HTMLDivElement> }) {
  const grid = Array.isArray(hours) && hours.length === 7 ? hours : Array.from({ length: 7 }, () => Array(24).fill(0))
  const top = Math.max(1, ...grid.flat())
  return <div className="report-heatmap" role="img" aria-label="一周 24 小时聊天热力图" onContextMenu={onContextMenu}>
    <div className="report-heatmap-hours">
      <span />
      {Array.from({ length: 24 }, (_, hour) => <span key={hour}>{hour % 3 === 0 ? hour : ''}</span>)}
    </div>
    {grid.map((row, weekday) => <div className="report-heatmap-row" key={weekday}>
      <span className="report-heatmap-day">{WEEKDAYS[weekday]}</span>
      {row.map((value, hour) => {
        const ratio = value / top
        return <span key={hour} className="report-heat-cell" title={`周${WEEKDAYS[weekday]} ${String(hour).padStart(2, '0')}:00 · ${formatNumber(value)} 条`}
          style={{ opacity: value ? 0.25 + ratio * 0.75 : 0.06, backgroundColor: value ? 'var(--primary)' : 'var(--muted-foreground)' }} />
      })}
    </div>)}
  </div>
}

export function BarList({ items, total, onContextMenu }: { items: { label: string; count: number; hint?: string }[]; total?: number; onContextMenu?: MouseEventHandler<HTMLDivElement> }) {
  const list = (items || []).filter(item => item && item.count > 0)
  const sum = total || list.reduce((acc, item) => acc + item.count, 0) || 1
  if (!list.length) return <p className="report-empty-line">暂无数据。</p>
  return <div className="report-bars" onContextMenu={onContextMenu}>{list.map((item, index) => <div className="report-bar-row" key={`${item.label}-${index}`}>
    <span className="report-bar-label">{item.label}</span>
    <span className="report-bar-track"><span className="report-bar-fill" style={{ width: `${Math.max(3, (item.count / sum) * 100)}%` }} /></span>
    <span className="report-bar-value">{formatNumber(item.count)}{item.hint ? <small>{item.hint}</small> : null}</span>
  </div>)}</div>
}

export function Ring({ percent, label, hint }: { percent: number; label: string; hint?: string }) {
  const radius = 34
  const circumference = 2 * Math.PI * radius
  const ratio = Math.max(0, Math.min(1, percent || 0))
  return <div className="report-ring">
    <svg viewBox="0 0 84 84" width={84} height={84} aria-hidden="true">
      <circle cx={42} cy={42} r={radius} fill="none" stroke="var(--muted-foreground)" strokeOpacity={0.18} strokeWidth={7} />
      <circle cx={42} cy={42} r={radius} fill="none" stroke="var(--primary)" strokeWidth={7} strokeLinecap="round"
        strokeDasharray={`${(circumference * ratio).toFixed(2)} ${circumference.toFixed(2)}`} transform="rotate(-90 42 42)" />
      <text x={42} y={46} textAnchor="middle" className="report-ring-text">{Math.round(ratio * 100)}%</text>
    </svg>
    <span>{label}</span>
    {hint ? <small>{hint}</small> : null}
  </div>
}
