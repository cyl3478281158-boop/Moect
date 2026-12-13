"""Render a session report as a single self-contained HTML file."""
from html import escape

ACCENT = '#7056c4'
INK = '#1d1b20'
MUTED = '#6b6577'
CARD = '#ffffff'
PAGE = '#f7f5fb'
LINE = '#e8e2f2'
FONT = '"HarmonyOS Sans SC","Microsoft YaHei","PingFang SC",sans-serif'


def _pct(value):
    return f'{(float(value or 0) * 100):.0f}%'


def _num(value):
    return f'{int(value or 0):,}'


def _date(value):
    if not value:
        return '—'
    from datetime import datetime
    try:
        return datetime.fromtimestamp(int(value)).strftime('%Y-%m-%d')
    except (ValueError, OSError, OverflowError):
        return '—'


def _duration(seconds):
    value = max(0, int(round(float(seconds or 0))))
    if value < 60:
        return f'{value} 秒'
    if value < 3600:
        return f'{round(value / 60)} 分钟'
    hours, minutes = divmod(value, 3600)
    minutes = round(minutes / 60)
    return f'{hours} 小时 {minutes} 分' if minutes else f'{hours} 小时'


def _trend_svg(daily):
    points = [item for item in (daily or []) if item and item.get('day')]
    if not points:
        return ''
    step = max(1, (len(points) + 119) // 120)
    points = [item for index, item in enumerate(points) if index % step == 0 or index == len(points) - 1]
    top = max(1, max(int(item.get('total') or 0) for item in points))
    width, height = 800, 150
    coords = []
    for index, item in enumerate(points):
        x = 0 if len(points) == 1 else index / (len(points) - 1) * width
        y = height - 4 - int(item.get('total') or 0) / top * (height - 12)
        coords.append((x, y))
    if len(coords) == 1:
        y = coords[0][1]
        line = f'M0,{y:.1f} L{width},{y:.1f}'
        area = f'<circle cx="{width / 2:.0f}" cy="{y:.1f}" r="3" fill="{ACCENT}"/>'
    else:
        line = ' '.join(f'{"M" if index == 0 else "L"}{x:.1f},{y:.1f}' for index, (x, y) in enumerate(coords))
        area = f'<path d="{line} L{width},{height} L0,{height} Z" fill="{ACCENT}" opacity="0.12"/>'
    return (f'<svg viewBox="0 0 {width} {height}" preserveAspectRatio="none" class="trend" role="img" aria-label="每日消息趋势">'
            f'{area}'
            f'<path d="{line}" fill="none" stroke="{ACCENT}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>'
            f'<div class="axis"><span>{escape(points[0]["day"])}</span><span>峰值 {_num(top)} 条</span><span>{escape(points[-1]["day"])}</span></div>')


def _heatmap_html(hours):
    grid = hours if isinstance(hours, list) and len(hours) == 7 else [[0] * 24 for _ in range(7)]
    flat = [int(value or 0) for row in grid for value in row]
    top = max(1, max(flat or [0]))
    labels = ''.join(f'<span>{hour if hour % 3 == 0 else ""}</span>' for hour in range(24))
    rows = ''
    for weekday, row in enumerate(grid):
        cells = ''
        for value in row:
            ratio = (int(value or 0)) / top
            opacity = 0.25 + ratio * 0.75 if value else 0.06
            cells += f'<i style="background:{ACCENT if value else "#6b6577"};opacity:{opacity:.2f}"></i>'
        rows += f'<div class="hrow"><b>{"一二三四五六日"[weekday]}</b>{cells}</div>'
    return f'<div class="heat"><div class="hrow hhead"><b></b>{labels}</div>{rows}</div>'


def render_report_html(report, range_label='全部时间', hidden=None):
    hidden = set(hidden or [])
    summary = report.get('summary') or {}
    is_group = bool(report.get('is_group'))
    name = escape(str(report.get('name') or '聊天报告'))

    def shown(key):
        return key not in hidden

    tiles = [
        ('overview:days', '活跃天数' if is_group else '共同聊天天数', f'{_num(summary.get("days"))} 天', f'认识 {_num(summary.get("span_days"))} 天'),
        ('overview:total', '消息总数', _num(summary.get('total')), f'日均 {summary.get("daily_average", 0)} 条'),
        ('overview:mine', '我发出的', _num(summary.get('mine')), _pct(summary.get('mine_ratio'))),
        ('overview:theirs', '其他成员发出' if is_group else '对方发出的', _num(summary.get('theirs')), _pct(summary.get('theirs_ratio'))),
        ('overview:streak', '最长连续聊天', f'{_num(summary.get("longest_streak"))} 天', f'覆盖率 {_pct(summary.get("coverage"))}'),
        ('overview:silence', '最长沉默', f'{float(summary.get("longest_silence_days") or 0):g} 天', f'始于 {_date(summary.get("first_time"))}' if summary.get('first_time') else None),
        ('overview:duration', '聊天总时长', _duration(summary.get('chat_seconds')), '30 分钟内的消息算同一轮，间隔计入'),
        ('overview:daily', '平均每日聊天时长', _duration(summary.get('daily_chat_seconds')), '按聊天活跃天数平均'),
    ]
    tiles_html = ''.join(
        f'<div class="tile"><span>{escape(label)}</span><b>{escape(value)}</b>{f"<small>{escape(hint)}</small>" if hint else ""}</div>'
        for key, label, value, hint in tiles if shown(key))

    latency = report.get('latency') or {}
    initiative = report.get('initiative') or {}
    bursts = report.get('bursts') or {}
    rhythm = [
        ('rhythm:latency', '回复时延中位数', _duration(latency.get('median')) if latency.get('samples') else '—',
         f'90% 在 {_duration(latency.get("p90"))} 内' if latency.get('samples') else None),
        ('rhythm:quick', '秒回率', _pct(latency.get('quick_rate')), '1 分钟内回复'),
        ('rhythm:initiator', '谁更常先开口', ('我' if initiative.get('mine', 0) >= initiative.get('theirs', 0) else '对方') if initiative.get('turns') else '—',
         f'我 {initiative.get("mine", 0)} 次 · {"其他成员" if is_group else "对方"} {initiative.get("theirs", 0)} 次' if initiative.get('turns') else None),
        ('rhythm:burst', '最长一次连聊', _duration(float(bursts.get('minutes') or 0) * 60) if bursts.get('minutes') else '—',
         f'{_num(bursts.get("messages"))} 条消息' if bursts.get('messages') else None),
        ('rhythm:latenight', '深夜聊天占比', _pct(summary.get('late_night_ratio')), '0 点至 6 点'),
        ('rhythm:peak', '单日最高', f'{_num((summary.get("peak_day") or {}).get("count"))} 条', (summary.get('peak_day') or {}).get('day') or None),
    ]
    rhythm_html = ''.join(
        f'<div class="tile"><span>{escape(label)}</span><b>{escape(value)}</b>{f"<small>{escape(hint)}</small>" if hint else ""}</div>'
        for key, label, value, hint in rhythm if shown(key))

    ratio = max(0.0, min(1.0, float(summary.get('mine_ratio') or 0)))
    ratio_html = (f'<div class="card"><div class="ratio"><div class="ring" style="background:conic-gradient({ACCENT} {ratio * 360:.0f}deg,#e6e0f0 0)">'
                  f'<b>{_pct(ratio)}</b></div><div class="rlegend">'
                  f'<p><strong>我 {_num(summary.get("mine"))} 条</strong><span>{"其他成员" if is_group else "对方"} {_num(summary.get("theirs"))} 条</span></p>'
                  f'<p class="bar"><i style="width:{ratio * 100:.1f}%"></i></p>'
                  f'<small>最近一次聊天 {_date(summary.get("last_time"))}</small></div></div></div>') if shown('overview:ratio') else ''

    trend_html = (f'<div class="card"><h3>消息趋势</h3>{_trend_svg(report.get("daily"))}</div>') if shown('overview:trend') else ''

    heatmap_html = (f'<div class="card"><h3>节奏与习惯</h3>{_heatmap_html(report.get("heatmap"))}'
                    f'<div class="grid" style="margin-top:14px">{rhythm_html}</div></div>') if shown('rhythm:heatmap') else ''

    types = [item for item in (report.get('types') or []) if int(item.get('count') or 0) > 0][:6]
    top_type = max([int(item.get('count') or 0) for item in types] or [1])
    bars = ''.join(
        f'<div class="brow"><span>{escape(str(item.get("label") or ""))}</span>'
        f'<i><b style="width:{max(3, int(item.get("count") or 0) / top_type * 100)}%"></b></i>'
        f'<em>{_num(item.get("count"))}</em></div>' for item in types)
    types_html = (f'<div class="card"><h3>内容画像</h3><div class="bars">{bars}</div></div>') if types and shown('content:types') else ''

    phrases = [item for item in (report.get('phrases') or []) if item.get('text')][:6]
    phrases_html = ''.join(f'<span class="chip">{escape(str(item["text"]))}<small>{_num(item.get("count"))}</small></span>' for item in phrases)
    phrases_card = (f'<div class="card"><h4>常说口头禅</h4><div class="chips">{phrases_html}</div></div>') if phrases and shown('content:phrases') else ''

    milestones = [item for item in (report.get('milestones') or []) if item.get('time')][:4]
    milestones_html = ''.join(
        f'<div class="ms"><b>第 {_num(item.get("n"))} 条</b><span>{_date(item.get("time"))}</span></div>'
        for item in milestones if shown(f'milestones:item:{item.get("n")}'))
    if summary.get('first_time') and shown('milestones:first'):
        milestones_html += f'<div class="ms"><b>{_date(summary.get("first_time"))}</b><span>第一次聊天</span></div>'
    if summary.get('last_time') and shown('milestones:last'):
        milestones_html += f'<div class="ms"><b>{_date(summary.get("last_time"))}</b><span>最近一次聊天</span></div>'
    milestones_card = (f'<div class="card"><h3>里程碑</h3>{milestones_html or "<p class=\'meta\'>暂无里程碑</p>"}</div>') if shown('milestones') else ''

    overview_any = any(shown(key) for key, _, _, _ in tiles)
    overview_section = (f'<section><h3>{"群聊概况" if is_group else "关系概况"}</h3><div class="grid">{tiles_html}</div></section>') if overview_any else ''

    return f'''<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{name} · 聊天报告</title>
<style>
*{{box-sizing:border-box}}
body{{margin:0;background:{PAGE};color:{INK};font-family:{FONT};-webkit-font-smoothing:antialiased}}
.page{{max-width:920px;margin:0 auto;padding:32px 20px 48px}}
.head{{display:flex;align-items:flex-start;gap:14px;margin-bottom:22px}}
.head i{{width:6px;height:56px;border-radius:3px;background:{ACCENT};flex-shrink:0;margin-top:4px}}
h1{{margin:0;font-size:26px;letter-spacing:-.01em}}
.meta{{margin-top:6px;font-size:12px;color:{MUTED}}}
.grid{{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px}}
.tile{{background:{CARD};border:1px solid {LINE};border-radius:14px;padding:12px 13px}}
.tile span{{display:block;font-size:11px;color:{MUTED}}}
.tile b{{display:block;margin-top:3px;font-size:20px;font-weight:600;letter-spacing:-.01em}}
.tile small{{display:block;margin-top:2px;font-size:10px;color:{MUTED}}}
.card{{background:{CARD};border:1px solid {LINE};border-radius:18px;padding:18px 20px;margin-top:14px}}
.ratio{{display:flex;align-items:center;gap:22px;flex-wrap:wrap}}
.ring{{position:relative;width:86px;height:86px;border-radius:50%;display:grid;place-items:center}}
.ring::after{{content:"";position:absolute;inset:9px;border-radius:50%;background:{CARD}}}
.ring b{{position:relative;font-size:15px}}
.rlegend{{flex:1;min-width:200px;font-size:12px;color:{MUTED}}}
.rlegend p{{margin:0 0 4px;display:flex;gap:10px;align-items:baseline}}
.rlegend strong{{color:{INK};font-size:13px}}
.rlegend .bar{{height:8px;border-radius:99px;background:#ece7f6;display:block;max-width:360px;margin:8px 0}}
.rlegend .bar i{{display:block;height:100%;border-radius:99px;background:{ACCENT}}}
h3{{margin:0 0 12px;font-size:13px;letter-spacing:.04em;color:{MUTED};font-weight:600}}
h3::before{{content:"";display:inline-block;width:3px;height:12px;border-radius:2px;background:{ACCENT};margin-right:7px}}
h4{{margin:16px 0 8px;font-size:12px;color:{MUTED};font-weight:500}}
svg.trend{{display:block;width:100%;height:150px}}
.axis{{display:flex;justify-content:space-between;font-size:10px;color:{MUTED};margin-top:4px}}
.heat{{overflow:hidden}}
.hrow{{display:grid;grid-template-columns:20px repeat(24,minmax(0,1fr));gap:3px;align-items:center;margin-bottom:3px}}
.hrow b{{font-size:10px;color:{MUTED};font-weight:400;text-align:left}}
.hrow i{{display:block;height:15px;border-radius:3px}}
.hhead{{margin-bottom:6px}}
.bars{{display:flex;flex-direction:column;gap:8px}}
.brow{{display:grid;grid-template-columns:76px 1fr 60px;align-items:center;gap:10px;font-size:12px}}
.brow span{{color:{MUTED};overflow:hidden;text-overflow:ellipsis;white-space:nowrap}}
.brow i{{height:8px;border-radius:99px;background:#ece7f6;display:block}}
.brow b{{display:block;height:100%;border-radius:99px;background:{ACCENT}}}
.brow em{{font-style:normal;text-align:right;font-variant-numeric:tabular-nums}}
.chips{{display:flex;flex-wrap:wrap;gap:6px}}
.chip{{padding:4px 11px;border-radius:99px;background:rgba(112,86,196,.11);color:{ACCENT};font-size:12px}}
.chip small{{margin-left:6px;opacity:.7}}
.ms{{display:inline-block;padding:9px 14px;border:1px solid {LINE};border-radius:12px;margin:0 8px 8px 0}}
.ms b{{display:block;font-size:14px}}
.ms span{{font-size:10px;color:{MUTED}}}
footer{{margin-top:22px;font-size:11px;color:{MUTED};text-align:center}}
@media (max-width:720px){{.grid{{grid-template-columns:repeat(3,minmax(0,1fr))}}.page{{padding:20px 12px}}}}
@media print{{body{{background:#fff}}.card,.tile{{box-shadow:none}}}}
</style></head>
<body><div class="page">
<div class="head"><i></i><div><h1>{name}</h1>
<div class="meta">{escape(range_label)} · {"群聊" if is_group else "私聊"} · 生成于 {escape(str(report.get("generated_at") or "").replace("T", " "))}</div></div></div>
{overview_section}
{ratio_html}
{trend_html}
{heatmap_html}
{types_html}
{phrases_card}
{milestones_card}
<footer>由 Moect 在本机统计 · 数字来自已导出的聊天归档，不含已撤回或未同步的消息</footer>
</div></body></html>'''
