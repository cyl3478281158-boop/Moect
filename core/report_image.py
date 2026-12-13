"""Render a session report as a PNG poster with Pillow.

The layout mirrors the in-app report card: six summary tiles, a ratio ring,
a daily trend line, a 24x7 heatmap, rhythm stats, message-type bars, phrase
chips and milestones. All rendering is local; no pixel data leaves the app.
"""
import os
from datetime import datetime

from PIL import Image, ImageDraw, ImageFont

ACCENT = (112, 86, 196, 255)
INK = (29, 27, 32, 255)
MUTED = (107, 101, 119, 255)
CARD = (255, 255, 255, 255)
PAGE = (247, 245, 251, 255)
LINE = (232, 226, 242, 255)
TILE_BG = (244, 241, 250, 255)

_FONT_CACHE = {}
S = 2  # output scale factor: coordinates are logical, canvas is 2x


def _win_dir():
    return os.environ.get('WINDIR') or r'C:\Windows'


def _font(size, bold=False):
    key = (int(size), bool(bold))
    cached = _FONT_CACHE.get(key)
    if cached is not None:
        return cached
    win = _win_dir()
    candidates = []
    if bold:
        candidates.append((os.path.join(win, 'Fonts', 'msyhbd.ttc'), None))
        candidates.append((os.path.join(win, 'Fonts', 'simhei.ttf'), None))
    candidates.append((os.path.join(win, 'Fonts', 'msyh.ttc'), None))
    candidates.append((os.path.join(win, 'Fonts', 'simhei.ttf'), None))
    noto_bold = '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'
    noto_reg = '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'
    candidates.append(((noto_bold if bold else noto_reg), 2))
    candidates.append(((noto_bold if bold else noto_reg), 0))
    candidates.append(('/usr/share/fonts/truetype/arphic/uming.ttc', 0))
    candidates.append(('/System/Library/Fonts/PingFang.ttc', None))
    candidates.append(('/System/Library/Fonts/STHeiti Light.ttc', None))
    for path, index in candidates:
        try:
            if index is None:
                font = ImageFont.truetype(path, int(size))
            else:
                font = ImageFont.truetype(path, int(size), index=index)
            _FONT_CACHE[key] = font
            return font
        except Exception:
            continue
    font = ImageFont.load_default()
    _FONT_CACHE[key] = font
    return font


def _num(value):
    return f'{int(value or 0):,}'


def _pct(value):
    return f'{float(value or 0) * 100:.0f}%'


def _date(value):
    if not value:
        return '—'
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


def _rounded(draw, box, radius, fill=None, outline=None, width=1):
    x0, y0, x1, y1 = box
    draw.rounded_rectangle((x0 * S, y0 * S, x1 * S, y1 * S), radius=radius * S, fill=fill, outline=outline, width=width)


def _text(draw, xy, text, size, fill=INK, bold=False, anchor='la'):
    x, y = xy
    draw.text((x * S, y * S), text, font=_font(size * S, bold), fill=fill, anchor=anchor)


def _length(draw, text, size, bold=False):
    return draw.textlength(text, font=_font(size * S, bold)) / S


def _tile(draw, x, y, w, label, value, hint=None):
    _rounded(draw, (x, y, x + w, y + 92), 14, fill=TILE_BG)
    _text(draw, (x + 14, y + 22), label, 12, MUTED)
    _text(draw, (x + 14, y + 54), value, 23, INK, bold=True)
    if hint:
        _text(draw, (x + 14, y + 76), hint, 11, MUTED)


def _card(draw, x, y, w, h):
    _rounded(draw, (x, y, x + w, y + h), 18, fill=CARD, outline=LINE, width=1)


def _hidden(hidden, key):
    return hidden is not None and key in hidden


def render_report_image(report, range_label='全部时间', hidden=None):
    """Return a PNG-encoded poster as bytes."""
    hidden = set(hidden or [])
    summary = report.get('summary') or {}
    is_group = bool(report.get('is_group'))
    name = str(report.get('name') or '聊天报告')[:40]

    daily = [item for item in (report.get('daily') or []) if item and item.get('day')]
    heatmap = report.get('heatmap') if isinstance(report.get('heatmap'), list) and len(report.get('heatmap') or []) == 7 else [[0] * 24 for _ in range(7)]
    types = [item for item in (report.get('types') or []) if int(item.get('count') or 0) > 0][:6]
    phrases = [item for item in (report.get('phrases') or []) if item.get('text')][:6]
    milestones = [item for item in (report.get('milestones') or []) if item.get('time')][:4]

    # ---- layout (logical units, scaled at the end) ----
    width = 1080
    margin = 44
    content = width - margin * 2

    latency = report.get('latency') or {}
    initiative = report.get('initiative') or {}
    bursts = report.get('bursts') or {}
    rhythm = [
        ('rhythm:latency', '回复时延中位数', _duration(latency.get('median')) if latency.get('samples') else '—', f'90% 在 {_duration(latency.get("p90"))} 内' if latency.get('samples') else None),
        ('rhythm:quick', '秒回率', _pct(latency.get('quick_rate')), '1 分钟内回复'),
        ('rhythm:initiator', '谁更常先开口', ('我' if initiative.get('mine', 0) >= initiative.get('theirs', 0) else '对方') if initiative.get('turns') else '—', f'我 {initiative.get("mine", 0)} 次 · {"其他成员" if is_group else "对方"} {initiative.get("theirs", 0)} 次' if initiative.get('turns') else None),
        ('rhythm:burst', '最长一次连聊', _duration(float(bursts.get('minutes') or 0) * 60) if bursts.get('minutes') else '—', f'{_num(bursts.get("messages"))} 条消息' if bursts.get('messages') else None),
        ('rhythm:latenight', '深夜聊天占比', _pct(summary.get('late_night_ratio')), '0 点至 6 点'),
        ('rhythm:peak', '单日最高', f'{_num((summary.get("peak_day") or {}).get("count"))} 条', (summary.get('peak_day') or {}).get('day') or None),
    ]

    height = 132 + 210 + 60
    if not _hidden(hidden, 'overview:ratio'):
        height += 126
    if not _hidden(hidden, 'overview:trend'):
        height += 214
    if not _hidden(hidden, 'rhythm:heatmap'):
        height += 244
    if any(not _hidden(hidden, item[0]) for item in rhythm):
        height += 106
    height += bool(types and not _hidden(hidden, 'content:types')) * (len(types) * 34 + 70)
    height += bool(phrases and not _hidden(hidden, 'content:phrases')) * 86
    if (milestones or summary.get('first_time')) and not _hidden(hidden, 'milestones'):
        height += 116

    canvas = Image.new('RGBA', (width * S, height * S), PAGE)
    draw = ImageDraw.Draw(canvas)

    # Header
    _rounded(draw, (margin, 44, margin + 6, 98), 3, fill=ACCENT)
    _text(draw, (margin + 18, 78), name, 30, INK, bold=True)
    meta = f'{range_label} · {"群聊" if is_group else "私聊"} · 生成于 {str(report.get("generated_at") or "").replace("T", " ")}'
    _text(draw, (margin + 18, 104), meta[:60], 13, MUTED)

    # Summary tiles (6 + 2, two rows)
    y = 132
    gap = 12
    tile_width = (content - gap * 5) / 6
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
    visible_tiles = [t for t in tiles if not _hidden(hidden, t[0])]
    for index, item in enumerate(visible_tiles):
        row, col = divmod(index, 6)
        _tile(draw, margin + col * (tile_width + gap), y + row * 104, tile_width, item[1], item[2], item[3])
    y += 210

    # Ratio ring
    if not _hidden(hidden, 'overview:ratio'):
        _card(draw, margin, y, content, 112)
        ring_x, ring_y, ring_r = margin + 58, y + 56, 30
        ratio = max(0.0, min(1.0, float(summary.get('mine_ratio') or 0)))
        rbox = (ring_x - ring_r, ring_y - ring_r, ring_x + ring_r, ring_y + ring_r)
        draw.arc((rbox[0] * S, rbox[1] * S, rbox[2] * S, rbox[3] * S), 0, 360, fill=(230, 224, 240, 255), width=9 * S)
        draw.arc((rbox[0] * S, rbox[1] * S, rbox[2] * S, rbox[3] * S), 270, 270 + 360 * ratio, fill=ACCENT, width=9 * S)
        _text(draw, (ring_x, ring_y - 2), _pct(ratio), 15, INK, bold=True, anchor='mm')
        _text(draw, (ring_x, ring_y + 44), '我的消息占比', 12, MUTED, anchor='mm')
        _text(draw, (margin + 124, y + 40), f'我 {_num(summary.get("mine"))} 条 · {"其他成员" if is_group else "对方"} {_num(summary.get("theirs"))} 条', 13, INK)
        last = _date(summary.get('last_time'))
        _text(draw, (margin + 124, y + 62), f'最近一次聊天 {last}', 12, MUTED)
        bar_x, bar_y, bar_w = margin + 124, y + 82, content - 170
        _rounded(draw, (bar_x, bar_y, bar_x + bar_w, bar_y + 10), 5, fill=(236, 231, 246, 255))
        _rounded(draw, (bar_x, bar_y, bar_x + max(8, bar_w * ratio), bar_y + 10), 5, fill=ACCENT)
        y += 126

    # Trend
    if not _hidden(hidden, 'overview:trend'):
        _card(draw, margin, y, content, 200)
        _text(draw, (margin + 22, y + 30), '消息趋势', 13, INK, bold=True)
        if daily:
            step = max(1, (len(daily) + 119) // 120)
            points = [item for index, item in enumerate(daily) if index % step == 0 or index == len(daily) - 1]
            top = max(1, max(int(item.get('total') or 0) for item in points))
            left, right = margin + 22, margin + content - 22
            top_y, bottom_y = y + 44, y + 168
            coords = []
            for index, item in enumerate(points):
                x = (left + right) / 2 if len(points) == 1 else left + (index / (len(points) - 1)) * (right - left)
                py = bottom_y - (int(item.get('total') or 0) / top) * (bottom_y - top_y)
                coords.append((x, py))
            if len(coords) == 1:
                cx, cy = coords[0]
                draw.ellipse(((cx - 3) * S, (cy - 3) * S, (cx + 3) * S, (cy + 3) * S), fill=ACCENT)
                draw.line((left * S, cy * S, right * S, cy * S), fill=ACCENT, width=2 * S)
            else:
                area = [(left, bottom_y)] + coords + [(right, bottom_y)]
                draw.polygon([(x * S, y * S) for x, y in area], fill=(112, 86, 196, 30))
                draw.line([(x * S, y * S) for x, y in coords], fill=ACCENT, width=2 * S, joint='curve')
            _text(draw, (left, y + 188), str(points[0].get('day')), 11, MUTED)
            _text(draw, (right, y + 188), str(points[-1].get('day')), 11, MUTED, anchor='ra')
            _text(draw, (right, y + 30), f'峰值 {_num(top)} 条', 12, ACCENT, anchor='ra')
        y += 214

    # Heatmap
    if not _hidden(hidden, 'rhythm:heatmap'):
        _card(draw, margin, y, content, 230)
        _text(draw, (margin + 22, y + 30), '一周 24 小时聊天分布', 13, INK, bold=True)
        grid_left, grid_top = margin + 42, y + 52
        cell_gap = 3
        cell_w = (content - 64 - cell_gap * 23) / 24
        cell_h = 18
        flat = [int(value or 0) for row in heatmap for value in row]
        top_heat = max(1, max(flat or [0]))
        for hour in range(0, 24, 3):
            _text(draw, (grid_left + hour * (cell_w + cell_gap), grid_top - 8), str(hour), 10, MUTED)
        weekdays = '一二三四五六日'
        for weekday, row in enumerate(heatmap):
            _text(draw, (margin + 22, grid_top + weekday * (cell_h + cell_gap) + 13), weekdays[weekday], 10, MUTED)
            for hour, value in enumerate(row):
                ratio = (int(value or 0)) / top_heat
                color = ACCENT if value else (107, 101, 119, 255)
                alpha = int(255 * (0.25 + ratio * 0.75)) if value else int(255 * 0.06)
                fill = (color[0], color[1], color[2], alpha)
                _rounded(draw, (grid_left + hour * (cell_w + cell_gap), grid_top + weekday * (cell_h + cell_gap),
                                grid_left + hour * (cell_w + cell_gap) + cell_w, grid_top + weekday * (cell_h + cell_gap) + cell_h), 3, fill=fill)
        y += 244

    # Rhythm stats
    visible_rhythm = [r for r in rhythm if not _hidden(hidden, r[0])]
    if visible_rhythm:
        for index, item in enumerate(visible_rhythm):
            _tile(draw, margin + index * (tile_width + gap), y, tile_width, item[1], item[2], item[3])
        y += 106

    # Content types
    if types and not _hidden(hidden, 'content:types'):
        _card(draw, margin, y, content, len(types) * 34 + 56)
        _text(draw, (margin + 22, y + 30), '消息类型', 13, INK, bold=True)
        top_type = max(1, max(int(item.get('count') or 0) for item in types))
        for index, item in enumerate(types):
            row_y = y + 52 + index * 34
            _text(draw, (margin + 22, row_y + 8), str(item.get('label') or '')[:12], 12, MUTED)
            track_x, track_w = margin + 96, content - 190
            _rounded(draw, (track_x, row_y, track_x + track_w, row_y + 8), 4, fill=(236, 231, 246, 255))
            _rounded(draw, (track_x, row_y, track_x + max(6, track_w * (int(item.get('count') or 0) / top_type)), row_y + 8), 4, fill=ACCENT)
            _text(draw, (margin + content - 22, row_y + 8), _num(item.get('count')), 12, INK, anchor='ra')
        y += len(types) * 34 + 70

    # Phrases
    if phrases and not _hidden(hidden, 'content:phrases'):
        _card(draw, margin, y, content, 72)
        _text(draw, (margin + 22, y + 26), '常说口头禅', 13, INK, bold=True)
        chip_x = margin + 22
        for item in phrases:
            text = f'{item.get("text")} {_num(item.get("count"))}'
            w = _length(draw, text, 12) + 26
            if chip_x + w > margin + content - 22:
                break
            _rounded(draw, (chip_x, y + 38, chip_x + w, y + 62), 12, fill=(112, 86, 196, 28))
            _text(draw, (chip_x + 13, y + 53), text, 12, ACCENT)
            chip_x += w + 8
        y += 86

    # Milestones
    milestone_rows = []
    if not _hidden(hidden, 'milestones'):
        for item in milestones:
            if not _hidden(hidden, f'milestones:item:{item.get("n")}'):
                milestone_rows.append((f'第 {_num(item.get("n"))} 条', _date(item.get('time'))))
        if summary.get('first_time') and not _hidden(hidden, 'milestones:first'):
            milestone_rows.append((_date(summary.get('first_time')), '第一次聊天'))
        if summary.get('last_time') and not _hidden(hidden, 'milestones:last'):
            milestone_rows.append((_date(summary.get('last_time')), '最近一次聊天'))
    if milestone_rows:
        _card(draw, margin, y, content, 96)
        _text(draw, (margin + 22, y + 26), '里程碑', 13, INK, bold=True)
        for index, (value, label) in enumerate(milestone_rows[:4]):
            box_x = margin + 22 + index * 200
            if box_x + 186 > margin + content - 22:
                break
            _rounded(draw, (box_x, y + 38, box_x + 186, y + 82), 10, fill=TILE_BG)
            _text(draw, (box_x + 12, y + 57), value, 13, INK, bold=True)
            _text(draw, (box_x + 12, y + 73), label, 11, MUTED)
        y += 110

    # Footer
    _text(draw, (margin, y + 24), '由 Moect 在本机统计 · 数字来自已导出的聊天归档', 11, MUTED)

    out = canvas.convert('RGB')
    buffer = __import__('io').BytesIO()
    out.save(buffer, format='PNG', optimize=True)
    return buffer.getvalue()
