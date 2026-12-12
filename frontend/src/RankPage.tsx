"use client"

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Loader } from '@/components/ui/loader'
import { toast } from '@/components/ui/toast'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { RefreshCw, RotateCcw, Trophy } from 'lucide-react'
import { call } from '@/src/native'
import { Sparkline, formatDate, formatNumber } from '@/src/ReportCharts'
import type { RankResult, RankRow, ReportRange, ReportSettings } from '@/types/report'

const RANGE_LABEL: Record<string, string> = {
  '7d': '近 7 天', '30d': '近 30 天', '90d': '近 90 天', year: '今年', all: '全部时间', custom: '自定义',
}
const SORTS = [
  { id: 'days', label: '共同天数' }, { id: 'total', label: '消息总数' },
  { id: 'mine', label: '我发得最多' }, { id: 'theirs', label: '对方发得最多' },
  { id: 'balance', label: '互动最均衡' }, { id: 'average', label: '日均最活跃' },
  { id: 'recent', label: '最近活跃' },
]
const TOPS = [10, 20, 50, 100, 200]

interface Props {
  settings: ReportSettings
  onOpenReport: (row: { id: string; name: string; is_group: boolean }) => void
}

export function RankPage({ settings, onOpenReport }: Props) {
  const [range, setRange] = useState<ReportRange>(settings.range)
  const [kind, setKind] = useState<'all' | 'friend' | 'group'>('all')
  const [sort, setSort] = useState(settings.sort)
  const [top, setTop] = useState(settings.top)
  const [view, setView] = useState<'table' | 'cards'>(settings.view)
  const [data, setData] = useState<RankResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    let current = true
    setLoading(true)
    setError('')
    call('report_rank', { range, kind, sort, top, trend_days: 30 }).then(result => {
      if (current) setData(result)
    }).catch(reason => {
      if (current) setError((reason as Error)?.message || '排行生成失败')
    }).finally(() => {
      if (current) setLoading(false)
    })
    return () => { current = false }
  }, [range, kind, sort, top, nonce])

  const rebuild = async () => {
    try {
      await call('report_rebuild')
      setNonce(value => value + 1)
      toast.success('已重新统计')
    } catch (reason) {
      toast.error('重新统计失败', { description: (reason as Error)?.message })
    }
  }

  const reset = () => {
    setRange(settings.range)
    setSort(settings.sort)
    setTop(settings.top)
    setView(settings.view)
  }

  const rows = data?.rows || []

  return <div className="rank-page">
    <div className="rank-head">
      <div>
        <h2>排行</h2>
        <p>按聊天天数、消息数量与互动情况，看看和谁聊得最多。</p>
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="ghost" className="rounded-full" onClick={reset} title="恢复设置中的默认筛选"><RotateCcw className="size-3.5 mr-1.5" />默认</Button>
        <Button size="sm" variant="ghost" className="rounded-full" onClick={rebuild}><RefreshCw className="size-3.5 mr-1.5" />重新统计</Button>
      </div>
    </div>

    <div className="rank-controls">
      <label>时间
        <select className="rank-select" value={range} onChange={event => setRange(event.target.value as ReportRange)}>
          {['7d', '30d', '90d', 'year', 'all'].map(id => <option key={id} value={id}>{RANGE_LABEL[id]}</option>)}
        </select>
      </label>
      <label>类型
        <select className="rank-select" value={kind} onChange={event => setKind(event.target.value as 'all' | 'friend' | 'group')}>
          <option value="all">全部会话</option><option value="friend">仅私聊</option><option value="group">仅群聊</option>
        </select>
      </label>
      <label>排序
        <select className="rank-select" value={sort} onChange={event => setSort(event.target.value)}>
          {SORTS.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      <label>数量
        <select className="rank-select" value={top} onChange={event => setTop(Number(event.target.value))}>
          {TOPS.map(item => <option key={item} value={item}>前 {item} 名</option>)}
        </select>
      </label>
      <label>视图
        <select className="rank-select" value={view} onChange={event => setView(event.target.value as 'table' | 'cards')}>
          <option value="table">表格</option><option value="cards">卡片</option>
        </select>
      </label>
    </div>

    <div className="rank-summary">
      {loading ? <span className="inline-flex items-center gap-1.5"><Loader size={12} />正在统计…</span>
        : data ? <span>共 {formatNumber(data.total)} 个会话 · {RANGE_LABEL[range] || '所选范围'}{data.cached ? ' · 来自缓存' : ''}</span> : null}
      {error ? <span className="text-red-600">{error}</span> : null}
    </div>

    {!loading && !error && !rows.length ? <div className="report-empty">
      <Trophy className="size-8 text-muted-foreground/50" />
      <p>当前筛选下没有聊天记录，换一个时间范围试试。</p>
    </div> : null}

    {view === 'table' && rows.length ? <div className="rank-table-wrap">
      <div className="rank-table">
        <div className="rank-head-row">
          <span>排名</span><span>会话</span><span>{sort === 'days' ? '共同天数' : '活跃天数'}</span><span>消息总数</span><span>我发出</span><span>我 : 对方</span><span>最近活跃</span><span>近 30 天</span>
        </div>
        {rows.map((row, index) => <RankTableRow key={row.username} row={row} index={index} onOpen={onOpenReport} />)}
      </div>
    </div> : null}

    {view === 'cards' && rows.length ? <div className="rank-cards">
      {rows.map((row, index) => <button type="button" className="rank-card" key={row.username}
        onClick={() => onOpenReport({ id: row.username, name: row.name, is_group: row.is_group })}>
        <div className="rank-card-top">
          <span className="flex items-center gap-2 min-w-0">
            <span className="rank-rank">#{index + 1}</span>
            <Avatar className="size-8 rounded-full"><AvatarImage src={row.avatar_url} alt={row.name} /><AvatarFallback className="text-[11px]">{row.name.charAt(0)}</AvatarFallback></Avatar>
            <span className="rank-card-name">{row.name}</span>
          </span>
          {row.is_group ? <span className="rank-badge">群聊</span> : null}
        </div>
        <div className="rank-card-days">{formatNumber(row.days)}<small>天</small></div>
        <div className="rank-card-foot">
          <span>{formatNumber(row.total)} 条 · 我 {formatNumber(row.mine)}</span>
          <Sparkline values={row.trend} width={72} height={22} />
        </div>
      </button>)}
  </div> : null}

    {rows.length ? <p className="report-note">排行只统计有聊天记录的会话，已排除公众号与系统会话。数字来自本机归档，不会上传。</p> : null}
  </div>
}

function RankTableRow({ row, index, onOpen }: { row: RankRow; index: number; onOpen: Props['onOpenReport'] }) {
  const total = row.total || 1
  return <div className="rank-row" role="button" tabIndex={0}
    onClick={() => onOpen({ id: row.username, name: row.name, is_group: row.is_group })}
    onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpen({ id: row.username, name: row.name, is_group: row.is_group }) } }}>
    <span className="rank-rank">#{index + 1}</span>
    <span className="rank-person">
      <Avatar className="size-8 rounded-full"><AvatarImage src={row.avatar_url} alt={row.name} /><AvatarFallback className="text-[11px]">{row.name.charAt(0)}</AvatarFallback></Avatar>
      <span className="rank-name">{row.name}{row.is_group ? <small>群聊</small> : null}</span>
    </span>
    <span className="rank-metric"><b>{formatNumber(row.days)}<i>天</i></b><small>日均 {row.average}</small></span>
    <span className="rank-metric"><b>{formatNumber(row.total)}<i>条</i></b></span>
    <span className="rank-metric"><b>{formatNumber(row.mine)}<i>条</i></b></span>
    <span className="rank-ratio" title={`我 ${formatNumber(row.mine)} 条，对方 ${formatNumber(row.theirs)} 条`}>
      <span className="rank-ratio-bar">
        <i className="mine" style={{ width: `${Math.max(4, (row.mine / total) * 56)}px` }} />
        <i className="theirs" style={{ width: `${Math.max(4, (row.theirs / total) * 56)}px` }} />
      </span>
      <small>{formatNumber(row.mine)} : {formatNumber(row.theirs)}</small>
    </span>
    <span className="rank-metric"><b>{formatDate(row.last_time)}</b></span>
    <span className="rank-spark"><Sparkline values={row.trend} width={84} height={24} /></span>
  </div>
}
