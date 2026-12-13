"use client"

import { useEffect, useState, type MouseEvent } from 'react'
import { Dialog, DialogContent, DialogTitle, type DialogTriggerShape } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Loader } from '@/components/ui/loader'
import { toast } from '@/components/ui/toast'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { BarChart3, Copy, Download, MessageSquare, RefreshCw, X } from 'lucide-react'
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
  const [exporting, setExporting] = useState<'html' | 'png' | null>(null)
  const [hidden, setHidden] = useState<string[]>([])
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

  useEffect(() => { if (!open) setHidden([]) }, [open])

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
    const first = report.initiative.mine >= report.initiative.theirs ? '我' : (report.is_group ? '其他成员' : '对方')
    const lines = [
      `【${report.name}】聊天报告 · ${range === 'all' ? '全部时间' : RANGES.find(item => item.id === range)?.label}`,
      `${report.is_group ? '活跃天数' : '共同聊天'} ${formatNumber(summary.days)} 天 · 认识 ${formatNumber(summary.span_days)} 天 · 覆盖率 ${formatPercent(summary.coverage)}`,
      `消息共 ${formatNumber(summary.total)} 条：我 ${formatNumber(summary.mine)} 条（${formatPercent(summary.mine_ratio)}）· ${report.is_group ? '其他成员' : '对方'} ${formatNumber(summary.theirs)} 条（${formatPercent(summary.theirs_ratio)}）`,
      `最长连续 ${formatNumber(summary.longest_streak)} 天 · 最长沉默 ${summary.longest_silence_days} 天 · 日均 ${summary.daily_average} 条`,
      `回复时延中位 ${report.latency.samples ? formatDuration(report.latency.median) : '—'} · 秒回率 ${formatPercent(report.latency.quick_rate)}`,
      `${report.initiative.turns ? `${first}更常先开口（我 ${report.initiative.mine} 次 · ${report.is_group ? '其他成员' : '对方'} ${report.initiative.theirs} 次）` : '暂无法判断谁更常先开口'}`,
      `最长一次连聊 ${report.bursts.minutes ? formatDuration(report.bursts.minutes * 60) : '—'}${report.bursts.messages ? `（${formatNumber(report.bursts.messages)} 条）` : ''}`,
      `图片/视频/表情 ${formatNumber(summary.media)} 个 · 语音 ${summary.voice_seconds ? formatDuration(summary.voice_seconds) : '—'}`,
      `单日最高 ${formatNumber(summary.peak_day.count)} 条${summary.peak_day.day ? `（${summary.peak_day.day}）` : ''} · 深夜聊天占比 ${formatPercent(summary.late_night_ratio)}`,
      `聊天总时长 ${formatDuration(summary.chat_seconds)} · 平均每天 ${formatDuration(summary.daily_chat_seconds)}`,
      report.phrases.length ? `常说口头禅：${report.phrases.slice(0, 3).map(item => `${item.text}×${item.count}`).join('、')}` : '',
      `第一次聊天 ${formatDate(summary.first_time)} · 最近一次 ${formatDate(summary.last_time)}`,
      '—— 由 Moect 在本机统计',
    ].filter(Boolean)
    const text = lines.join('\n')
    if (await copyText(text)) toast.success('摘要已复制')
    else toast.error('复制失败', { description: '当前环境不允许访问剪贴板' })
  }

  const exportReport = async (format: 'html' | 'png') => {
    if (!chat || !report || exporting) return
    const label = range === 'all' ? '全部时间' : (RANGES.find(item => item.id === range)?.label || '全部时间')
    setExporting(format)
    try {
      const result = await call('report_export', {
        format, session: chat.id, name: chat.name, range, range_label: label,
        include_system: settings.include_system, hidden,
      })
      toast.success(format === 'html' ? '已导出 HTML' : '已导出图片', {
        description: result?.filename || '已保存到导出目录',
        action: { label: '打开文件夹', onClick: () => { void call('open_output').catch(() => {}) } },
      })
    } catch (reason) {
      toast.error('导出失败', { description: (reason as Error)?.message })
    } finally {
      setExporting(null)
    }
  }

  const hideSection = (key: string, label: string) => {
    setHidden(list => (list.includes(key) ? list : [...list, key]))
    toast.info(`已隐藏「${label}」`, {
      description: '重新打开报告后会恢复显示',
      action: { label: '撤销', onClick: () => setHidden(list => list.filter(item => item !== key)) },
    })
  }

  const sectionProps = (key: string, label: string) => ({
    onContextMenu: (event: MouseEvent<HTMLElement>) => { event.preventDefault(); event.stopPropagation(); hideSection(key, label) },
  })

  const hideItem = (key: string, label: string) => {
    setHidden(list => (list.includes(key) ? list : [...list, key]))
    toast.info(`已隐藏「${label}」`, {
      description: '只隐藏这一项，重新打开报告后恢复',
      action: { label: '撤销', onClick: () => setHidden(list => list.filter(item => item !== key)) },
    })
  }

  const itemProps = (key: string, label: string) => ({
    onContextMenu: (event: MouseEvent<HTMLElement>) => { event.preventDefault(); event.stopPropagation(); hideItem(key, label) },
  })

  const visible = (key: string) => !hidden.includes(key)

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
          {settings.show_overview && !hidden.includes('overview') && (
            visible('overview:days') || visible('overview:total') || visible('overview:mine') || visible('overview:theirs')
            || visible('overview:streak') || visible('overview:silence') || visible('overview:duration') || visible('overview:daily')
            || (settings.show_ratio && visible('overview:ratio')) || visible('overview:trend')
          ) ? <section className="report-section" {...sectionProps('overview', report.is_group ? '群聊概况' : '关系概况')}>
            <h4>{report.is_group ? '群聊概况' : '关系概况'}</h4>
            <div className="report-grid report-grid-6">
              {visible('overview:days') ? <StatTile {...itemProps('overview:days', '共同聊天天数')} label={report.is_group ? '活跃天数' : '共同聊天天数'} value={formatNumber(summary.days)} hint={`认识 ${formatNumber(summary.span_days)} 天`} /> : null}
              {visible('overview:total') ? <StatTile {...itemProps('overview:total', '消息总数')} label="消息总数" value={formatNumber(summary.total)} hint={`日均 ${summary.daily_average} 条`} /> : null}
              {visible('overview:mine') ? <StatTile {...itemProps('overview:mine', '我发出的')} label="我发出的" value={formatNumber(summary.mine)} hint={formatPercent(summary.mine_ratio)} /> : null}
              {visible('overview:theirs') ? <StatTile {...itemProps('overview:theirs', report.is_group ? '其他成员发出' : '对方发出的')} label={report.is_group ? '其他成员发出' : '对方发出的'} value={formatNumber(summary.theirs)} hint={formatPercent(summary.theirs_ratio)} /> : null}
              {visible('overview:streak') ? <StatTile {...itemProps('overview:streak', '最长连续聊天')} label="最长连续聊天" value={`${formatNumber(summary.longest_streak)} 天`} hint={`覆盖率 ${formatPercent(summary.coverage)}`} /> : null}
              {visible('overview:silence') ? <StatTile {...itemProps('overview:silence', '最长沉默')} label="最长沉默" value={`${summary.longest_silence_days} 天`} hint={summary.first_time ? `始于 ${formatDate(summary.first_time)}` : undefined} /> : null}
              {visible('overview:duration') ? <StatTile {...itemProps('overview:duration', '聊天总时长')} label="聊天总时长" value={formatDuration(summary.chat_seconds)} hint="30 分钟内的消息算同一轮，间隔计入" /> : null}
              {visible('overview:daily') ? <StatTile {...itemProps('overview:daily', '平均每日聊天时长')} label="平均每日聊天时长" value={formatDuration(summary.daily_chat_seconds)} hint="按聊天活跃天数平均" /> : null}
            </div>
            {settings.show_ratio && visible('overview:ratio') ? <div className="report-ratio-row" {...itemProps('overview:ratio', '消息占比')}>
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
            {visible('overview:trend') ? <div {...itemProps('overview:trend', '消息趋势')}>
              <TrendChart daily={report.daily} />
            </div> : null}
          </section> : null}

          {settings.show_rhythm && !hidden.includes('rhythm') && (
            visible('rhythm:heatmap') || visible('rhythm:latency') || visible('rhythm:quick') || visible('rhythm:initiator')
            || visible('rhythm:burst') || visible('rhythm:latenight') || visible('rhythm:peak') || (report.is_group && visible('rhythm:senders'))
          ) ? <section className="report-section" {...sectionProps('rhythm', '节奏与习惯')}>
            <h4>节奏与习惯</h4>
            {visible('rhythm:heatmap') ? <Heatmap hours={report.heatmap} {...itemProps('rhythm:heatmap', '一周 24 小时分布')} /> : null}
            <div className="report-grid report-grid-6 mt-3">
              {visible('rhythm:latency') ? <StatTile {...itemProps('rhythm:latency', '回复时延中位数')} label="回复时延中位数" value={report.latency.samples ? formatDuration(report.latency.median) : '—'}
                hint={report.latency.samples ? `90% 在 ${formatDuration(report.latency.p90)} 内` : '暂无可配对的对话'} /> : null}
              {visible('rhythm:quick') ? <StatTile {...itemProps('rhythm:quick', '秒回率')} label="秒回率" value={formatPercent(report.latency.quick_rate)} hint="1 分钟内回复" /> : null}
              {visible('rhythm:initiator') ? <StatTile {...itemProps('rhythm:initiator', '谁更常先开口')} label="谁更常先开口" value={report.initiative.turns ? (report.initiative.mine >= report.initiative.theirs ? '我' : '对方') : '—'}
                hint={report.initiative.turns ? `我 ${report.initiative.mine} 次 · ${report.is_group ? '其他成员' : '对方'} ${report.initiative.theirs} 次` : undefined} /> : null}
              {visible('rhythm:burst') ? <StatTile {...itemProps('rhythm:burst', '最长一次连聊')} long label="最长一次连聊" value={report.bursts.minutes ? formatDuration(report.bursts.minutes * 60) : '—'}
                hint={report.bursts.messages ? `${formatNumber(report.bursts.messages)} 条消息` : undefined} /> : null}
              {visible('rhythm:latenight') ? <StatTile {...itemProps('rhythm:latenight', '深夜聊天占比')} label="深夜聊天占比" value={formatPercent(summary.late_night_ratio)} hint="0 点至 6 点" /> : null}
              {visible('rhythm:peak') ? <StatTile {...itemProps('rhythm:peak', '单日最高')} label="单日最高" value={`${formatNumber(summary.peak_day.count)} 条`} hint={summary.peak_day.day || '—'} /> : null}
            </div>
            {report.is_group && visible('rhythm:senders') ? <div className="mt-3" {...itemProps('rhythm:senders', '成员发言 TOP')}>
              <p className="text-[12px] text-muted-foreground mb-2">成员发言 TOP</p>
              <BarList items={report.senders.slice(0, 8).map(item => ({ label: item.mine ? `${item.name}（我）` : item.name, count: item.count }))}
                total={report.summary.total} />
            </div> : null}
          </section> : null}

          {settings.show_content && !hidden.includes('content') && (
            visible('content:media') || visible('content:voice') || visible('content:longest') || visible('content:types')
            || (settings.show_phrases && report.phrases.length && visible('content:phrases'))
            || (settings.show_phrases && report.longest.text && visible('content:quote'))
          ) ? <section className="report-section" {...sectionProps('content', '内容画像')}>
            <h4>内容画像</h4>
            <div className="report-grid">
              {visible('content:media') ? <StatTile {...itemProps('content:media', '图片 / 视频 / 表情')} label="图片 / 视频 / 表情" value={formatNumber(summary.media)} /> : null}
              {visible('content:voice') ? <StatTile {...itemProps('content:voice', '语音总时长')} long label="语音总时长" value={summary.voice_seconds ? formatDuration(summary.voice_seconds) : '—'} /> : null}
              {visible('content:longest') ? <StatTile {...itemProps('content:longest', '最长的一条消息')} long label="最长的一条消息" value={`${formatNumber(report.longest.length)} 字`} hint={report.longest.time ? formatDate(report.longest.time) : undefined} /> : null}
            </div>
            {visible('content:types') ? <div className="mt-3" {...itemProps('content:types', '消息类型')}><BarList items={report.types.map(item => ({ label: item.label, count: item.count }))} total={summary.total} /></div> : null}
            {settings.show_phrases && report.phrases.length && visible('content:phrases') ? <div className="mt-3" {...itemProps('content:phrases', '常说口头禅')}>
              <p className="text-[12px] text-muted-foreground mb-2">常说口头禅</p>
              <div className="report-phrases">{report.phrases.map(item => <span className="report-phrase" key={item.text}>{item.text}<small>{item.count}</small></span>)}</div>
            </div> : null}
            {settings.show_phrases && report.longest.text && visible('content:quote') ? <blockquote className="report-quote" {...itemProps('content:quote', '最长消息原文')}>“{report.longest.text}”</blockquote> : null}
          </section> : null}

          {settings.show_milestones && !hidden.includes('milestones') && (
            visible('milestones:first') || visible('milestones:last') || report.milestones.some(item => visible(`milestones:item:${item.n}`))
          ) ? <section className="report-section" {...sectionProps('milestones', '里程碑')}>
            <h4>里程碑</h4>
            <div className="report-milestones">
              {report.milestones.filter(item => visible(`milestones:item:${item.n}`)).map(item => <div className="report-milestone" key={item.n}
                {...itemProps(`milestones:item:${item.n}`, `第 ${formatNumber(item.n)} 条`)}>
                <b>第 {formatNumber(item.n)} 条</b><span>{formatDate(item.time)}</span>
              </div>)}
              {visible('milestones:first') ? <div className="report-milestone" {...itemProps('milestones:first', '第一次聊天')}><b>{formatDate(summary.first_time)}</b><span>第一次聊天</span></div> : null}
              {visible('milestones:last') ? <div className="report-milestone" {...itemProps('milestones:last', '最近一次聊天')}><b>{formatDate(summary.last_time)}</b><span>最近一次聊天</span></div> : null}
            </div>
          </section> : null}

          <p className="report-note">统计范围：{range === 'all' ? '全部本地记录' : RANGES.find(item => item.id === range)?.label}。数字来自已导出到本机的聊天归档，删除聊天或更换设备后可能变化。右键模块或任意一个指标可单独隐藏，重新打开报告后恢复。</p>
        </> : null}
      </div>

      <div className="report-foot">
        <span>{report ? `生成于 ${report.generated_at.replace('T', ' ')}${report.cached ? ' · 缓存' : ''}` : '正在读取本地归档'}</span>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" className="rounded-full" onClick={recompute} disabled={recomputing || loading}>
            <RefreshCw className={'size-3.5 mr-1.5 ' + (recomputing ? 'animate-spin' : '')} />重新统计
          </Button>
          <Button size="sm" variant="outline" className="rounded-full" onClick={copy} disabled={!report || empty}><Copy className="size-3.5 mr-1.5" />复制摘要</Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" className="rounded-full" disabled={!report || empty || exporting !== null}>
                {exporting ? <Loader size={14} className="mr-1.5" /> : <Download className="size-3.5 mr-1.5" />}导出
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onSelect={() => void exportReport('html')}>导出 HTML</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void exportReport('png')}>导出图片 PNG</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </DialogContent>
  </Dialog>
}
