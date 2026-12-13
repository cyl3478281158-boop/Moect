"use client"

import { BarChart3, Database, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import type { ReportRange, ReportSettings } from '@/types/report'

const RANGES: { id: ReportRange; label: string }[] = [
  { id: '7d', label: '近 7 天' }, { id: '30d', label: '近 30 天' }, { id: '90d', label: '近 90 天' },
  { id: 'year', label: '今年' }, { id: 'all', label: '全部时间' },
]
const SORTS = [
  { id: 'days', label: '共同天数' }, { id: 'total', label: '消息总数' },
  { id: 'mine', label: '我发得最多' }, { id: 'theirs', label: '对方发得最多' },
  { id: 'balance', label: '互动最均衡' }, { id: 'average', label: '日均最活跃' },
  { id: 'recent', label: '最近活跃' }, { id: 'duration', label: '聊天总时长' },
]
const CACHE_HOURS = [[1, '1 小时'], [6, '6 小时'], [12, '12 小时'], [24, '1 天'], [168, '7 天']] as const

interface Props {
  settings: ReportSettings
  onChange: (patch: Partial<ReportSettings>) => void
  onRebuild: () => Promise<void>
}

export function ReportSettingsCard({ settings, onChange, onRebuild }: Props) {
  return <section className="settings-card report-settings">
    <header className="settings-card-heading"><h3><BarChart3 />报告与排行</h3>
      <Button variant="ghost" size="sm" className="rounded-full gap-2 shrink-0" onClick={onRebuild}><Database className="size-3.5" />重建缓存</Button>
    </header>

    <div className="report-select-row"><span>排行默认时间</span>
      <select className="rank-select" value={settings.range} onChange={event => onChange({ range: event.target.value as ReportRange })}>
        {RANGES.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
    </div>
    <div className="report-select-row"><span>默认排序</span>
      <select className="rank-select" value={settings.sort} onChange={event => onChange({ sort: event.target.value })}>
        {SORTS.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
    </div>
    <div className="report-select-row"><span>榜单数量</span>
      <select className="rank-select" value={settings.top} onChange={event => onChange({ top: Number(event.target.value) })}>
        {[10, 20, 50, 100, 200].map(item => <option key={item} value={item}>前 {item} 名</option>)}
      </select>
    </div>
    <div className="report-select-row"><span>默认视图</span>
      <select className="rank-select" value={settings.view} onChange={event => onChange({ view: event.target.value as 'table' | 'cards' })}>
        <option value="table">表格</option><option value="cards">卡片</option>
      </select>
    </div>
    <div className="report-select-row"><span>统计缓存</span>
      <select className="rank-select" value={settings.cache_hours} onChange={event => onChange({ cache_hours: Number(event.target.value) })}>
        {CACHE_HOURS.map(([hours, label]) => <option key={hours} value={hours}>{label}</option>)}
      </select>
    </div>

    <div className="report-switch-row"><span>关系概况<small>共同天数、消息总数、连续与沉默</small></span>
      <Switch checked={settings.show_overview} onCheckedChange={value => onChange({ show_overview: value })} aria-label="显示关系概况" />
    </div>
    <div className="report-switch-row"><span>我和对方的占比<small>消息比例环形图与条数</small></span>
      <Switch checked={settings.show_ratio} onCheckedChange={value => onChange({ show_ratio: value })} aria-label="显示消息占比" />
    </div>
    <div className="report-switch-row"><span>节奏与习惯<small>热力图、回复时延、先开口</small></span>
      <Switch checked={settings.show_rhythm} onCheckedChange={value => onChange({ show_rhythm: value })} aria-label="显示节奏与习惯" />
    </div>
    <div className="report-switch-row"><span>内容画像<small>类型分布、语音时长、口头禅</small></span>
      <Switch checked={settings.show_content} onCheckedChange={value => onChange({ show_content: value })} aria-label="显示内容画像" />
    </div>
    <div className="report-switch-row"><span>里程碑<small>第 1、100、1888、9999 条等节点的时间</small></span>
      <Switch checked={settings.show_milestones} onCheckedChange={value => onChange({ show_milestones: value })} aria-label="显示里程碑" />
    </div>
    <div className="report-switch-row"><span>口头禅与最长消息<small>展示具体聊天内容</small></span>
      <Switch checked={settings.show_phrases} onCheckedChange={value => onChange({ show_phrases: value })} aria-label="显示口头禅" />
    </div>
    <div className="report-switch-row"><span>计入系统消息<small>入群提示、撤回通知等</small></span>
      <Switch checked={settings.include_system} onCheckedChange={value => onChange({ include_system: value })} aria-label="计入系统消息" />
    </div>

    <div className="report-actions">
      <Button variant="outline" className="rounded-full" onClick={() => onChange({
        range: '30d', sort: 'days', top: 50, view: 'table', show_overview: true, show_rhythm: true,
        show_content: true, show_milestones: true, show_ratio: true, show_phrases: true,
        include_system: false, cache_hours: 12,
      })}><RotateCcw className="size-3.5 mr-1.5" />恢复默认</Button>
    </div>
  </section>
}
