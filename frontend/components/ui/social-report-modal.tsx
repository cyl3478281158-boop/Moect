"use client"

import { useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogTitle, type DialogTriggerShape } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Loader } from '@/components/ui/loader'
import { toast } from '@/components/ui/toast'
import { BarChart3, Copy, MessageSquare, RefreshCw, X } from 'lucide-react'
import { call } from '@/src/native'
import {
  BarList, Heatmap, Ring, Sparkline, StatTile, TrendChart,
  formatDate, formatDateTime, formatDuration, formatNumber, formatPercent, recentDelta,
} from '@/src/ReportCharts'
import type { ReportRange, ReportSettings, SessionReport } from '@/types/report'

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    let ok = false
    try { ok = document.execCommand('copy') } catch { ok = false }
    area.remove()
    return ok
  }
}

const RANGES: { id: ReportRange; label: string }[] = [
  { id: 'all', label: '全部时间' },
  { id: '7d', label: '近 7 天' },
  { id: '30d', label: '近 30 天' },
  { id: '90d', label: '近 90 天' },
  { id: 'year', label: '今年' },
]

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  chat: { id: string; name: string; is_group?: boolean; avatar_url?: string } | null
  settings: ReportSettings
  triggerShape?: DialogTriggerShape
}

export function SocialReportModal({ open, onOpenChange, chat, settings, triggerShape }: Props) {
  const [range, setRange] = useState<ReportRange>('all')
  const [report, setReport] = useState<SessionReport | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [recomputing, setRecomputing] = useState(false)
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    if (!open || !chat) return
    let current = true
    setLoading(true)
    setError('')
    call('report', {
      session: chat.id, name: chat.name, range,
      include_system: settings.include_system,
    }).then(data => {
      if (current) setReport(data)
    }).catch(reason => {
      if (current) setError((reason as Error)?.message || '报告生成失败')
    }).finally(() => {
      if (current) setLoading(false)
    })
    return () => { current = false }
  }, [open, chat?.id, range, nonce, settings.include_system, settings.show_content])

  const recompute = async () => {
    if (!chat || recomputing) return
    setRecomputing(true)
    try {
      await call('report_rebuild')
      const data = await call('report', { session: chat.id, name: chat.name, range, include_system: settings.include_system })
      setReport(data)
      toast.success('已重新统计')
    } catch (reason) {
      toast.error('重新统计失败', { description: (reason as Error)?.message })
    } finally {
      setRecomputing(false)
    }
  }

  const copy = async () => {
    if (!report) return
    const summary = report.summary
    const lines = [
      `【${report.name}】聊天报告`,
      `${report.is_group ? '活跃天数' : '共同聊天'} ${formatNumber(summary.days)} 天 · 消息 ${formatNumber(summary.total)} 条`,
      `我 ${formatNumber(summary.mine)} 条（${formatPercent(summary.mine_ratio)}）· 对方 ${formatNumber(summary.theirs)} 条（${formatPercent(summary.theirs_ratio)}）`,
      `认识 ${formatNumber(summary.span_days)} 天 · 最长连续 ${formatNumber(summary.longest_streak)} 天 · 日均 ${summary.daily_average} 条`,
      '—— 由 Moect 在本机统计',
    ]
    const text = lines.join('\n')
    if (await copyText(text)) toast.success('摘要已复制')
    else toast.error('复制失败', { description: '当前环境不允许访问剪贴板' })
  }

  const summary = report?.summary
  const empty = !!report && !report.summary.total
  const delta = recentDelta(report?.daily)

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent frosted triggerShape={triggerShape} className="report-modal flex flex-col overflow-hidden">
      <div className="report-head">
        <div className="min-w-0 flex-1">
          <DialogTitle className="flex items-center gap-2 text-[17px] font-semibold">
            <BarChart3 className="size-4 text-primary" />{chat?.name || '聊天报告'}
            {chat?.is_group ? <span className="rank-badge">群聊</span> : null}
          </DialogTitle>
          <p className="report-sub">基于本地归档统计 · 不含已撤回或未同步的消息</p>
          <div className="report-range" role="group" aria-label="统计时间范围">
            {RANGES.map(item => <button key={item.id} type="button" aria-pressed={range === item.id}
              onClick={() => setRange(item.id)}>{item.label}</button>)}
          </div>
        </div>
        <button type="button" aria-label="关闭" className="report-close"
          onClick={() => onOpenChange(false)}><X className="size-4" /></button>
      </div>

      <div className="report-body flex-1 min-h-0">
        {loading ? <div className="report-loading"><Loader size={18} />正在统计本地聊天记录…</div> : null}
        {!loading && error ? <div className="report-error">
          <p>{error}</p>
          <Button size="sm" variant="outline" className="rounded-full mt-3" onClick={() => setNonce(value => value + 1)}>重试</Button>
        </div> : null}
        {!loading && !error && empty ? <div className="report-empty">
          <MessageSquare className="size-8 text-muted-foreground/50" />
          <p>这段时间里没有聊天记录。</p>
          {range !== 'all' ? <Button size="sm" className="rounded-full" onClick={() => setRange('all')}>查看全部时间</Button> : null}
        </div> : null}

        {!loading && !error && report && summary && !empty ? <>
          {settings.show_overview ? <section className="report-section">
            <h4>{report.is_group ? '群聊概况' : '关系概况'}</h4>
            <div className="report-grid report-grid-6">
              <StatTile label={report.is_group ? '活跃天数' : '共同聊天天数'} value={formatNumber(summary.days)} hint={`认识 ${formatNumber(summary.span_days)} 天`} />
              <StatTile label="消息总数" value={formatNumber(summary.total)} hint={`日均 ${summary.daily_average} 条`} />
              <StatTile label="我发出的" value={formatNumber(summary.mine)} hint={formatPercent(summary.mine_ratio)} />
              <StatTile label={report.is_group ? '其他成员发出' : '对方发出的'} value={formatNumber(summary.theirs)} hint={formatPercent(summary.theirs_ratio)} />
              <StatTile label="最长连续聊天" value={`${formatNumber(summary.longest_streak)} 天`} hint={`覆盖率 ${formatPercent(summary.coverage)}`} />
              <StatTile label="最长沉默" value={`${summary.longest_silence_days} 天`} hint={summary.first_time ? `始于 ${formatDate(summary.first_time)}` : undefined} />
            </div>
            {settings.show_ratio ? <div className="report-ratio-row">
              <Ring percent={summary.mine_ratio} label="我的消息占比" hint={`对方 ${formatPercent(summary.theirs_ratio)}`} />
              <div className="report-ratio-legend flex-1">
                <span><i style={{ background: 'var(--primary)' }} />我 {formatNumber(summary.mine)} 条</span>
                <span><i style={{ background: 'color-mix(in srgb, var(--foreground) 22%, transparent)' }} />{report.is_group ? '其他成员' : '对方'} {formatNumber(summary.theirs)} 条</span>
                <span>最近一次聊天：{formatDateTime(summary.last_time)}</span>
                {delta ? <span>近 7 天 {formatNumber(delta.recent)} 条
                  {delta.ratio === 0 ? null : <b className={'report-delta ' + (delta.ratio > 0 ? 'up' : 'down')}>
                    {delta.ratio > 0 ? '↑' : '↓'}{Math.abs(Math.round(delta.ratio * 100))}%
                  </b>}
                </span> : null}
              </div>
              <div className="report-ratio-trend">
                <span>近 30 天</span>
                <Sparkline values={report.daily.slice(-30).map(item => item.total)} width={140} height={38} />
              </div>
            </div> : null}
            <div className="report-trend">
              <TrendChart daily={report.daily} />
            </div>
          </section> : null}

          {settings.show_rhythm ? <section className="report-section">
            <h4>节奏与习惯</h4>
            <Heatmap hours={report.heatmap} />
            <div className="report-grid report-grid-6 mt-3">
              <StatTile label="回复时延中位数" value={report.latency.samples ? formatDuration(report.latency.median) : '—'}
                hint={report.latency.samples ? `90% 在 ${formatDuration(report.latency.p90)} 内` : '暂无可配对的对话'} />
              <StatTile label="秒回率" value={formatPercent(report.latency.quick_rate)} hint="1 分钟内回复" />
              <StatTile label="谁更常先开口" value={report.initiative.days ? (report.initiative.mine >= report.initiative.theirs ? '我' : '对方') : '—'}
                hint={report.initiative.days ? `我 ${report.initiative.mine} 天 · ${report.is_group ? '其他成员' : '对方'} ${report.initiative.theirs} 天` : undefined} />
              <StatTile long label="最长一次连聊" value={report.bursts.minutes ? formatDuration(report.bursts.minutes * 60) : '—'}
                hint={report.bursts.messages ? `${formatNumber(report.bursts.messages)} 条消息` : undefined} />
              <StatTile label="深夜聊天占比" value={formatPercent(summary.late_night_ratio)} hint="0 点至 6 点" />
              <StatTile label="单日最高" value={`${formatNumber(summary.peak_day.count)} 条`} hint={summary.peak_day.day || '—'} />
            </div>
            {report.is_group ? <div className="mt-3">
              <p className="text-[12px] text-muted-foreground mb-2">成员发言 TOP</p>
              <BarList items={report.senders.slice(0, 8).map(item => ({ label: item.mine ? `${item.name}（我）` : item.name, count: item.count }))}
                total={report.summary.total} />
            </div> : null}
          </section> : null}

          {settings.show_content ? <section className="report-section">
            <h4>内容画像</h4>
            <div className="report-grid">
              <StatTile label="图片 / 视频 / 表情" value={formatNumber(summary.media)} />
              <StatTile long label="语音总时长" value={summary.voice_seconds ? formatDuration(summary.voice_seconds) : '—'} />
              <StatTile long label="最长的一条消息" value={`${formatNumber(report.longest.length)} 字`} hint={report.longest.time ? formatDate(report.longest.time) : undefined} />
            </div>
            <div className="mt-3"><BarList items={report.types.map(item => ({ label: item.label, count: item.count }))} total={summary.total} /></div>
            {settings.show_phrases && report.phrases.length ? <div className="mt-3">
              <p className="text-[12px] text-muted-foreground mb-2">常说口头禅</p>
              <div className="report-phrases">{report.phrases.map(item => <span className="report-phrase" key={item.text}>{item.text}<small>{item.count}</small></span>)}</div>
            </div> : null}
            {settings.show_phrases && report.longest.text ? <blockquote className="report-quote">“{report.longest.text}”</blockquote> : null}
          </section> : null}

          {settings.show_milestones ? <section className="report-section">
            <h4>里程碑</h4>
            <div className="report-milestones">
              {report.milestones.map(item => <div className="report-milestone" key={item.n}>
                <b>第 {formatNumber(item.n)} 条</b><span>{formatDate(item.time)}</span>
              </div>)}
              <div className="report-milestone"><b>{formatDate(summary.first_time)}</b><span>第一次聊天</span></div>
              <div className="report-milestone"><b>{formatDate(summary.last_time)}</b><span>最近一次聊天</span></div>
            </div>
          </section> : null}

          <p className="report-note">统计范围：{range === 'all' ? '全部本地记录' : RANGES.find(item => item.id === range)?.label}。数字来自已导出到本机的聊天归档，删除聊天或更换设备后可能变化。</p>
        </> : null}
      </div>

      <div className="report-foot">
        <span>{report ? `生成于 ${report.generated_at.replace('T', ' ')}${report.cached ? ' · 缓存' : ''}` : '正在读取本地归档'}</span>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" className="rounded-full" onClick={recompute} disabled={recomputing || loading}>
            <RefreshCw className={'size-3.5 mr-1.5 ' + (recomputing ? 'animate-spin' : '')} />重新统计
          </Button>
          <Button size="sm" variant="outline" className="rounded-full" onClick={copy} disabled={!report || empty}><Copy className="size-3.5 mr-1.5" />复制摘要</Button>
        </div>
      </div>
    </DialogContent>
  </Dialog>
}
