import type { SessionReport } from '@/types/report'
import { formatDate, formatDuration, formatNumber, formatPercent } from './ReportCharts'

const INK = '#1d1b20'
const MUTED = '#6b6577'
const PRIMARY = '#7056c4'
const CARD = '#ffffff'
const PAGE = '#f7f5fb'
const FONT = '"HarmonyOS Sans SC","Microsoft YaHei","PingFang SC",sans-serif'

function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, h / 2, w / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function card(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.save()
  ctx.shadowColor = 'rgba(29,27,32,0.05)'
  ctx.shadowBlur = 14
  ctx.shadowOffsetY = 4
  ctx.fillStyle = CARD
  rounded(ctx, x, y, w, h, 18)
  ctx.fill()
  ctx.restore()
}

function tile(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, label: string, value: string, hint?: string) {
  ctx.fillStyle = '#f4f1fa'
  rounded(ctx, x, y, w, 92, 14)
  ctx.fill()
  ctx.fillStyle = MUTED
  ctx.font = `12px ${FONT}`
  ctx.textAlign = 'left'
  ctx.fillText(label, x + 14, y + 24)
  ctx.fillStyle = INK
  ctx.font = `600 23px ${FONT}`
  ctx.fillText(value, x + 14, y + 56)
  if (hint) {
    ctx.fillStyle = MUTED
    ctx.font = `11px ${FONT}`
    ctx.fillText(hint, x + 14, y + 77)
  }
}

const MAX_PIXELS = 13_000_000 // 控制画布总像素，避免 PNG 过大
const MAX_DATA_LENGTH = 14_000_000 // dataURL 字符上限（约 10.5MB PNG），超出自动降分辨率重绘

function pickScale(width: number, height: number) {
  const max = Math.sqrt(MAX_PIXELS / (width * height))
  return Math.max(1, Math.min(2, Math.floor(max * 2) / 2))
}

export async function renderReportImage(report: SessionReport, rangeLabel: string): Promise<string | null> {
  try {
    const width = 1080
    const margin = 44
    const content = width - margin * 2
    const summary = report.summary
    const daily = (report.daily || []).filter(item => item && item.day)
    const heatmap = Array.isArray(report.heatmap) && report.heatmap.length === 7 ? report.heatmap : Array.from({ length: 7 }, () => Array(24).fill(0))
    const types = (report.types || []).slice(0, 6)
    const phrases = (report.phrases || []).slice(0, 6)
    const milestones = (report.milestones || []).slice(0, 4)

    let height = 150 + 130 + 118 + 230 + 300
    height += types.length ? types.length * 34 + 60 : 0
    height += phrases.length ? 86 : 0
    height += milestones.length ? 116 : 0
    height += 90

    const scale = pickScale(width, height)

    const canvas = document.createElement('canvas')
    canvas.width = width * scale
    canvas.height = height * scale
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.scale(scale, scale)
    ctx.fillStyle = PAGE
    ctx.fillRect(0, 0, width, height)
    ctx.textBaseline = 'alphabetic'

    // Header
    ctx.fillStyle = PRIMARY
    rounded(ctx, margin, 44, 6, 54, 3)
    ctx.fill()
    ctx.fillStyle = INK
    ctx.font = `600 30px ${FONT}`
    ctx.textAlign = 'left'
    ctx.fillText(report.name, margin + 18, 80)
    ctx.fillStyle = MUTED
    ctx.font = `13px ${FONT}`
    ctx.fillText(`${rangeLabel} · ${report.is_group ? '群聊' : '私聊'} · 生成于 ${report.generated_at.replace('T', ' ')}`, margin + 18, 104)

    // Tiles
    let y = 132
    const gap = 12
    const tileWidth = (content - gap * 5) / 6
    const tiles: [string, string, string?][] = [
      [report.is_group ? '活跃天数' : '共同聊天天数', `${formatNumber(summary.days)} 天`, `认识 ${formatNumber(summary.span_days)} 天`],
      ['消息总数', formatNumber(summary.total), `日均 ${summary.daily_average} 条`],
      ['我发出的', formatNumber(summary.mine), formatPercent(summary.mine_ratio)],
      [report.is_group ? '其他成员发出' : '对方发出的', formatNumber(summary.theirs), formatPercent(summary.theirs_ratio)],
      ['最长连续聊天', `${formatNumber(summary.longest_streak)} 天`, `覆盖率 ${formatPercent(summary.coverage)}`],
      ['最长沉默', `${summary.longest_silence_days} 天`, summary.first_time ? `始于 ${formatDate(summary.first_time)}` : undefined],
    ]
    tiles.forEach((item, index) => tile(ctx, margin + index * (tileWidth + gap), y, tileWidth, item[0], item[1], item[2]))

    // Ratio row
    y += 106
    card(ctx, margin, y, content, 112)
    const ringX = margin + 58
    const ringY = y + 56
    ctx.lineWidth = 9
    ctx.strokeStyle = '#e6e0f0'
    ctx.beginPath()
    ctx.arc(ringX, ringY, 30, 0, Math.PI * 2)
    ctx.stroke()
    ctx.strokeStyle = PRIMARY
    ctx.beginPath()
    ctx.arc(ringX, ringY, 30, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, summary.mine_ratio)))
    ctx.stroke()
    ctx.fillStyle = INK
    ctx.font = `600 15px ${FONT}`
    ctx.textAlign = 'center'
    ctx.fillText(formatPercent(summary.mine_ratio), ringX, ringY + 5)
    ctx.textAlign = 'left'
    ctx.fillStyle = MUTED
    ctx.font = `12px ${FONT}`
    ctx.textAlign = 'center'
    ctx.fillText('我的消息占比', ringX, ringY + 52)
    ctx.textAlign = 'left'
    ctx.fillStyle = INK
    ctx.font = `13px ${FONT}`
    ctx.fillText(`我 ${formatNumber(summary.mine)} 条 · ${report.is_group ? '其他成员' : '对方'} ${formatNumber(summary.theirs)} 条`, margin + 124, y + 40)
    ctx.fillStyle = MUTED
    ctx.font = `12px ${FONT}`
    ctx.fillText(`最近一次聊天 ${report.summary.last_time ? new Date(report.summary.last_time * 1000).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'}`, margin + 124, y + 62)
    const barY = y + 82
    ctx.fillStyle = '#ece7f6'
    rounded(ctx, margin + 124, barY, content - 170, 10, 5)
    ctx.fill()
    ctx.fillStyle = PRIMARY
    rounded(ctx, margin + 124, barY, Math.max(8, (content - 170) * summary.mine_ratio), 10, 5)
    ctx.fill()

    // Trend
    y += 126
    card(ctx, margin, y, content, 200)
    ctx.fillStyle = INK
    ctx.font = `600 13px ${FONT}`
    ctx.fillText('消息趋势', margin + 22, y + 30)
    if (daily.length) {
      const step = Math.max(1, Math.ceil(daily.length / 120))
      const points = daily.filter((_, index) => index % step === 0 || index === daily.length - 1)
      const top = Math.max(1, ...points.map(item => item.total))
      const left = margin + 22
      const right = margin + content - 22
      const topY = y + 44
      const bottomY = y + 168
      const coords = points.map((item, index) => ({
        x: points.length > 1 ? left + (index / (points.length - 1)) * (right - left) : (left + right) / 2,
        y: bottomY - (item.total / top) * (bottomY - topY),
      }))
      ctx.beginPath()
      ctx.moveTo(coords[0].x, bottomY)
      coords.forEach(point => ctx.lineTo(point.x, point.y))
      ctx.lineTo(coords[coords.length - 1].x, bottomY)
      ctx.closePath()
      ctx.fillStyle = 'rgba(112,86,196,0.12)'
      ctx.fill()
      ctx.beginPath()
      coords.forEach((point, index) => { if (index) ctx.lineTo(point.x, point.y); else ctx.moveTo(point.x, point.y) })
      ctx.strokeStyle = PRIMARY
      ctx.lineWidth = 2.4
      ctx.lineJoin = 'round'
      ctx.stroke()
      ctx.fillStyle = MUTED
      ctx.font = `11px ${FONT}`
      ctx.fillText(daily[0].day, left, y + 188)
      ctx.textAlign = 'right'
      ctx.fillText(daily[daily.length - 1].day, right, y + 188)
      ctx.textAlign = 'left'
      ctx.fillStyle = PRIMARY
      ctx.textAlign = 'right'
      ctx.fillText(`峰值 ${formatNumber(top)} 条`, margin + content - 22, y + 30)
      ctx.textAlign = 'left'
    }

    // Heatmap
    y += 214
    card(ctx, margin, y, content, 230)
    ctx.fillStyle = INK
    ctx.font = `600 13px ${FONT}`
    ctx.fillText('一周 24 小时聊天分布', margin + 22, y + 30)
    const gridLeft = margin + 42
    const gridTop = y + 52
    const cellGap = 3
    const cellWidth = (content - 64 - cellGap * 23) / 24
    const cellHeight = 18
    const max = Math.max(1, ...heatmap.flat())
    ctx.fillStyle = MUTED
    ctx.font = `10px ${FONT}`
    for (let hour = 0; hour < 24; hour += 3) {
      ctx.fillText(String(hour), gridLeft + hour * (cellWidth + cellGap), gridTop - 8)
    }
    const weekdays = ['一', '二', '三', '四', '五', '六', '日']
    heatmap.forEach((row, weekday) => {
      ctx.fillStyle = MUTED
      ctx.font = `10px ${FONT}`
      ctx.fillText(weekdays[weekday], margin + 22, gridTop + weekday * (cellHeight + cellGap) + 13)
      row.forEach((value, hour) => {
        const ratio = (value || 0) / max
        ctx.fillStyle = value ? `rgba(112,86,196,${0.25 + ratio * 0.75})` : 'rgba(107,101,119,0.08)'
        rounded(ctx, gridLeft + hour * (cellWidth + cellGap), gridTop + weekday * (cellHeight + cellGap), cellWidth, cellHeight, 3)
        ctx.fill()
      })
    })

    // Rhythm stats
    y += 244
    const rhythmTiles: [string, string, string?][] = [
      ['回复时延中位数', report.latency.samples ? formatDuration(report.latency.median) : '—', report.latency.samples ? `90% 在 ${formatDuration(report.latency.p90)} 内` : undefined],
      ['秒回率', formatPercent(report.latency.quick_rate), '1 分钟内回复'],
      ['谁更常先开口', report.initiative.days ? (report.initiative.mine >= report.initiative.theirs ? '我' : '对方') : '—', report.initiative.days ? `我 ${report.initiative.mine} 天 · ${report.is_group ? '其他成员' : '对方'} ${report.initiative.theirs} 天` : undefined],
      ['最长一次连聊', report.bursts.minutes ? formatDuration(report.bursts.minutes * 60) : '—', report.bursts.messages ? `${formatNumber(report.bursts.messages)} 条消息` : undefined],
      ['深夜聊天占比', formatPercent(summary.late_night_ratio), '0 点至 6 点'],
      ['单日最高', `${formatNumber(summary.peak_day.count)} 条`, summary.peak_day.day || '—'],
    ]
    rhythmTiles.forEach((item, index) => tile(ctx, margin + index * (tileWidth + gap), y, tileWidth, item[0], item[1], item[2]))

    // Content
    y += 106
    if (types.length) {
      card(ctx, margin, y, content, types.length * 34 + 56)
      ctx.fillStyle = INK
      ctx.font = `600 13px ${FONT}`
      ctx.fillText('消息类型', margin + 22, y + 30)
      const total = Math.max(1, ...types.map(item => item.count))
      types.forEach((item, index) => {
        const rowY = y + 52 + index * 34
        ctx.fillStyle = MUTED
        ctx.font = `12px ${FONT}`
        ctx.fillText(item.label, margin + 22, rowY + 10)
        ctx.fillStyle = '#ece7f6'
        rounded(ctx, margin + 96, rowY, content - 190, 8, 4)
        ctx.fill()
        ctx.fillStyle = PRIMARY
        rounded(ctx, margin + 96, rowY, Math.max(6, (content - 190) * (item.count / total)), 8, 4)
        ctx.fill()
        ctx.fillStyle = INK
        ctx.font = `12px ${FONT}`
        ctx.textAlign = 'right'
        ctx.fillText(formatNumber(item.count), margin + content - 22, rowY + 10)
        ctx.textAlign = 'left'
      })
      y += types.length * 34 + 70
    }

    if (phrases.length) {
      card(ctx, margin, y, content, 72)
      ctx.fillStyle = INK
      ctx.font = `600 13px ${FONT}`
      ctx.fillText('常说口头禅', margin + 22, y + 26)
      let chipX = margin + 22
      phrases.forEach(item => {
        const text = `${item.text} ${item.count}`
        ctx.font = `12px ${FONT}`
        const w = ctx.measureText(text).width + 26
        if (chipX + w > margin + content - 22) return
        ctx.fillStyle = 'rgba(112,86,196,0.11)'
        rounded(ctx, chipX, y + 38, w, 24, 12)
        ctx.fill()
        ctx.fillStyle = PRIMARY
        ctx.fillText(text, chipX + 13, y + 54)
        chipX += w + 8
      })
      y += 86
    }

    if (milestones.length) {
      card(ctx, margin, y, content, 96)
      ctx.fillStyle = INK
      ctx.font = `600 13px ${FONT}`
      ctx.fillText('里程碑', margin + 22, y + 26)
      milestones.forEach((item, index) => {
        const boxX = margin + 22 + index * 200
        if (boxX + 186 > margin + content - 22) return
        ctx.fillStyle = '#f4f1fa'
        rounded(ctx, boxX, y + 38, 186, 44, 10)
        ctx.fill()
        ctx.fillStyle = INK
        ctx.font = `600 13px ${FONT}`
        ctx.fillText(`第 ${formatNumber(item.n)} 条`, boxX + 12, y + 57)
        ctx.fillStyle = MUTED
        ctx.font = `11px ${FONT}`
        ctx.fillText(formatDate(item.time), boxX + 12, y + 73)
      })
      y += 110
    }

    // Footer
    ctx.fillStyle = MUTED
    ctx.font = `11px ${FONT}`
    ctx.fillText('由 Moect 在本机统计 · 数字来自已导出的聊天归档', margin, y + 24)

    const dataUrl = canvas.toDataURL('image/png')
    if (dataUrl.length <= MAX_DATA_LENGTH) return dataUrl
    // 图片仍偏大：逐档降分辨率重绘（1x → 0.8x → 0.64x）
    for (const factor of [1, 0.8, 0.64]) {
      const retry = document.createElement('canvas')
      retry.width = Math.max(1, Math.round(width * factor))
      retry.height = Math.max(1, Math.round(height * factor))
      const retryCtx = retry.getContext('2d')
      if (!retryCtx) return null
      retryCtx.drawImage(canvas, 0, 0, retry.width, retry.height)
      const small = retry.toDataURL('image/png')
      if (small.length <= MAX_DATA_LENGTH) return small
    }
    return null
  } catch {
    return null
  }
}
