"""Local-only social statistics for a single conversation or the whole archive.

Everything here is derived from the already-decoded message stream. Nothing is
uploaded, no file is written, and no WeChat API is touched. Two entry points:

``session_report``  full report for one conversation (streamed, cancellable)
``rank_report``     league table across every conversation (SQL aggregation when
                    the archive exposes the raw message databases, otherwise a
                    small Python fallback for demo data)
"""
from __future__ import annotations

import re
from collections import Counter
from datetime import datetime, timedelta

from wx4 import WECHAT_TIME_ZONE
from .export_options import is_system_message

BEIJING_OFFSET = 8 * 3600
DAY = 86400
MILESTONES = (1, 100, 1000, 1888, 5000, 9999, 10000, 100000)
# A reply is only meaningful inside a conversation window; anything longer is
# treated as "a new conversation" instead of a slow answer.
REPLY_WINDOW = 12 * 3600
QUICK_REPLY = 60
BURST_GAP = 30 * 60
# "Who starts a conversation" is measured per turn: a new turn begins after
# this much silence, not on a calendar-day boundary.
TURN_GAP = 30 * 60
PHRASE_LIMIT = 20000
PHRASE_MIN_COUNT = 3

TYPE_LABELS = {
    'text': '文字', 'image': '图片', 'video': '视频', 'voice': '语音',
    'emoji': '表情', 'card': '名片', 'location': '位置', 'voip': '通话',
    'system': '系统', 'quote': '引用', 'chatrecord': '聊天记录', 'file': '文件',
    'link': '链接', 'miniprogram': '小程序', 'appmsg': '应用消息', 'other': '其他',
    'music': '音乐', 'transfer': '转账', 'redpacket': '红包', 'revoke': '撤回',
    'pat': '拍一拍', 'location_sharing': '位置共享',
}

STOPWORDS = {
    '的', '了', '是', '我', '你', '他', '她', '它', '们', '在', '有', '和', '就',
    '不', '人', '都', '一', '一个', '上', '也', '很', '到', '说', '要', '去', '会',
    '着', '没有', '看', '好', '这', '那', '啊', '吧', '吗', '呢', '哦', '嗯', '呀',
    '哈', '啦', '嘛', '诶', '哎', '然后', '但是', '所以', '因为', '如果', '还是',
    '可以', '什么', '怎么', '觉得', '知道', '真的', '时候', '现在', '已经', '这个',
    '那个', '我们', '你们', '他们', '自己', '东西', '地方', '一点', '一些',
}

URL_PATTERN = re.compile(r'https?://|www\.', re.IGNORECASE)
TOKEN_PATTERN = re.compile(r'[\u4e00-\u9fff]{2,}|[A-Za-z0-9]{2,}')
PUNCTUATION = re.compile(r'[\s\u3000，。！？、；：“”‘’（）()《》〈〉【】\[\]{}<>.,!?;:\'"~`@#￥%…&*+=/\\|_-]+')


def type_label(kind):
    return TYPE_LABELS.get(kind, kind or '其他')


def _local(timestamp):
    try:
        return datetime.fromtimestamp(timestamp, WECHAT_TIME_ZONE)
    except (ValueError, OverflowError, OSError, TypeError):
        return None


def _day_number(timestamp):
    """Beijing calendar day as an integer, independent of the host timezone."""
    return (int(timestamp) + BEIJING_OFFSET) // DAY


def _day_string(day_number):
    try:
        return (datetime(1970, 1, 1, tzinfo=WECHAT_TIME_ZONE)
                + timedelta(days=day_number)).date().isoformat()
    except (ValueError, OverflowError, OSError):
        return ''


def _median(values):
    if not values:
        return 0.0
    ordered = sorted(values)
    middle = len(ordered) // 2
    if len(ordered) % 2:
        return float(ordered[middle])
    return (ordered[middle - 1] + ordered[middle]) / 2


def _percentile(values, ratio):
    if not values:
        return 0.0
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, int(round(ratio * (len(ordered) - 1)))))
    return float(ordered[index])


def _clean_text(text):
    if not isinstance(text, str):
        return ''
    if URL_PATTERN.search(text):
        return ''
    return PUNCTUATION.sub(' ', text).strip()


def _phrase_counts(messages_text, limit=PHRASE_LIMIT):
    """Cheap 2-3 gram frequency. No segmentation library, no network."""
    counter = Counter()
    for index, text in enumerate(messages_text):
        if index >= limit:
            break
        cleaned = _clean_text(text)
        if not cleaned or len(cleaned) > 30:
            continue
        for token in TOKEN_PATTERN.findall(cleaned):
            if not re.search(r'[\u4e00-\u9fff]', token):
                continue
            for size in (2, 3):
                if len(token) < size:
                    continue
                for start in range(len(token) - size + 1):
                    piece = token[start:start + size]
                    if piece in STOPWORDS:
                        continue
                    counter[piece] += 1
    chosen = []
    for piece, count in counter.most_common(60):
        if count < PHRASE_MIN_COUNT:
            break
        # "真的好看" already covers "好看"; keep the more specific phrase.
        if any(piece in better and count <= better_count * 0.9
               for better, better_count in chosen):
            continue
        chosen.append((piece, count))
        if len(chosen) >= 5:
            break
    return [{'text': piece, 'count': count} for piece, count in chosen]


class _Accumulator:
    """Single-pass aggregates; memory stays proportional to active days."""

    def __init__(self, is_group, include_content=True):
        self.is_group = is_group
        self.include_content = include_content
        self.total = self.mine = 0
        self.days = {}
        self.hours = [[0] * 24 for _ in range(7)]
        self.types = Counter()
        self.senders = Counter()
        self.sender_names = {}
        self.me_key = None
        self.first_time = self.last_time = None
        self.previous_time = None
        self.previous_mine = None
        self.latencies = []
        self.quick_replies = 0
        self.burst_start = None
        self.burst_count = 0
        self.longest_burst = (0.0, 0)
        self.longest_silence = 0
        self.voice_seconds = 0
        self.media = 0
        self.late_night = 0
        self.weekend = 0
        self.turn_first_mine = 0
        self.turn_first_total = 0
        self.turn_start = None
        self.chat_seconds = 0
        self.milestones = []
        self.longest = (0, '', 0)
        self.phrase_source = []
        self.peak_day = (0, 0)

    def add(self, message):
        timestamp = int(message.get('create_time') or 0)
        if timestamp <= 0:
            return
        mine = bool(message.get('is_sender'))
        self.total += 1
        if mine:
            self.mine += 1
        if self.first_time is None:
            self.first_time = timestamp
        self.last_time = timestamp
        # A new conversation turn starts after half an hour of silence; time
        # inside a turn (message gaps included) counts toward chat time.
        if self.previous_time is None or timestamp - self.previous_time > TURN_GAP:
            if self.previous_time is not None:
                self.chat_seconds += self.previous_time - self.turn_start
            self.turn_start = timestamp
            self.turn_first_total += 1
            if mine:
                self.turn_first_mine += 1
        day = _day_number(timestamp)
        entry = self.days.get(day)
        if entry is None:
            entry = self.days[day] = [0, 0, 0, mine]
        entry[0] += 1
        if mine:
            entry[1] += 1
        else:
            entry[2] += 1
        if entry[0] > self.peak_day[1]:
            self.peak_day = (day, entry[0])
        local = _local(timestamp)
        if local is not None:
            hour = local.hour
            self.hours[local.weekday()][hour] += 1
            if hour < 6:
                self.late_night += 1
            if local.weekday() >= 5:
                self.weekend += 1
        kind = message.get('kind') or 'other'
        self.types[kind] += 1
        if kind in ('image', 'video', 'emoji'):
            self.media += 1
        if kind == 'voice':
            extra = message.get('extra') or {}
            length = extra.get('voice_length')
            try:
                length = float(length) if length not in (None, '') else 0
            except (TypeError, ValueError):
                length = 0
            if length > 0:
                self.voice_seconds += int(length) // 1000
        sender = message.get('sender_wxid') or message.get('sender') or ''
        if sender:
            self.senders[sender] += 1
            self.sender_names.setdefault(sender, message.get('sender') or sender)
            if mine:
                self.me_key = sender
        if self.previous_time is not None:
            gap = timestamp - self.previous_time
            if gap > self.longest_silence:
                self.longest_silence = gap
            if not self.is_group and mine != self.previous_mine and 0 < gap <= REPLY_WINDOW:
                self.latencies.append(gap)
                if gap <= QUICK_REPLY:
                    self.quick_replies += 1
            if 0 < gap <= BURST_GAP:
                if self.burst_start is None:
                    self.burst_start = self.previous_time
                    self.burst_count = 1
                self.burst_count += 1
            else:
                self._close_burst(self.previous_time)
        self.previous_time = timestamp
        self.previous_mine = mine
        if self.total in MILESTONES:
            self.milestones.append({'n': self.total, 'time': timestamp})
        if self.include_content:
            text = message.get('text') or ''
            if kind == 'text' and isinstance(text, str) and text:
                length = len(text)
                if length > self.longest[0]:
                    self.longest = (length, text[:80], timestamp)
                self.phrase_source.append(text)

    def _close_burst(self, end_time):
        if self.burst_start is None:
            return
        duration = max(0, end_time - self.burst_start)
        if duration > self.longest_burst[0] or (duration == self.longest_burst[0]
                                                and self.burst_count > self.longest_burst[1]):
            self.longest_burst = (duration, self.burst_count)
        self.burst_start = None
        self.burst_count = 0

    def finish(self, session, name, start, end):
        self._close_burst(self.previous_time)
        if self.turn_start is not None and self.previous_time is not None:
            self.chat_seconds += self.previous_time - self.turn_start
        ordered = sorted(self.days)
        longest_streak = current = 0
        previous = None
        for day in ordered:
            current = current + 1 if previous is not None and day == previous + 1 else 1
            longest_streak = max(longest_streak, current)
            previous = day
        span = (ordered[-1] - ordered[0] + 1) if ordered else 0
        theirs = self.total - self.mine
        daily = [{'day': _day_string(day), 'total': value[0], 'mine': value[1],
                  'theirs': value[2]} for day, value in sorted(self.days.items())]
        senders = [{'name': self.sender_names.get(sender, sender), 'count': count,
                    'mine': sender == self.me_key}
                   for sender, count in self.senders.most_common(12)]
        summary = {
            'total': self.total, 'mine': self.mine, 'theirs': theirs,
            'mine_ratio': round(self.mine / self.total, 4) if self.total else 0.0,
            'theirs_ratio': round(theirs / self.total, 4) if self.total else 0.0,
            'days': len(ordered), 'span_days': span,
            'coverage': round(len(ordered) / span, 4) if span else 0.0,
            'first_time': self.first_time, 'last_time': self.last_time,
            'longest_streak': longest_streak,
            'longest_silence_days': round(self.longest_silence / DAY, 2) if self.longest_silence else 0.0,
            'peak_day': {'day': _day_string(self.peak_day[0]) if self.peak_day[1] else '',
                         'count': self.peak_day[1]},
            'daily_average': round(self.total / len(ordered), 2) if ordered else 0.0,
            'voice_seconds': self.voice_seconds, 'media': self.media,
            'chat_seconds': self.chat_seconds,
            'daily_chat_seconds': round(self.chat_seconds / len(ordered), 1) if ordered else 0.0,
            'late_night_ratio': round(self.late_night / self.total, 4) if self.total else 0.0,
            'weekend_ratio': round(self.weekend / self.total, 4) if self.total else 0.0,
        }
        types = [{'kind': kind, 'label': type_label(kind), 'count': count}
                 for kind, count in self.types.most_common()]
        return {
            'session': session, 'name': name, 'is_group': self.is_group,
            'range': {'start': start, 'end': end},
            'summary': summary, 'daily': daily, 'heatmap': self.hours,
            'types': types, 'senders': senders,
            'latency': {
                'samples': len(self.latencies),
                'median': round(_median(self.latencies), 1),
                'p90': round(_percentile(self.latencies, 0.9), 1),
                'quick_rate': round(self.quick_replies / len(self.latencies), 4) if self.latencies else 0.0,
            },
            'initiative': {'mine': self.turn_first_mine, 'theirs': self.turn_first_total - self.turn_first_mine,
                           'turns': self.turn_first_total},
            'bursts': {'minutes': round(self.longest_burst[0] / 60, 1), 'messages': self.longest_burst[1]},
            'milestones': self.milestones,
            'phrases': _phrase_counts(self.phrase_source) if self.include_content else [],
            'longest': {'length': self.longest[0], 'text': self.longest[1], 'time': self.longest[2]},
            'generated_at': datetime.now(WECHAT_TIME_ZONE).replace(tzinfo=None).isoformat(timespec='seconds'),
        }


def session_report(archive, session, options=None, cancel=None, on_progress=None):
    """Stream one conversation and return a complete, JSON-safe report."""
    options = options or {}
    start = options.get('start')
    end = options.get('end')
    include_system = bool(options.get('include_system'))
    include_content = bool(options.get('include_content', True))
    if start is not None:
        start = int(start)
    if end is not None:
        end = int(end)
    is_group = isinstance(session, str) and session.endswith('@chatroom')
    accumulator = _Accumulator(is_group, include_content)
    stream_options = {}
    if start is not None:
        stream_options['start'] = start
    if end is not None:
        stream_options['end'] = end
    scanned = 0
    for message in archive.messages(session, stream_options, cancel=cancel):
        scanned += 1
        if not include_system and is_system_message(message):
            continue
        accumulator.add(message)
        if on_progress and scanned % 500 == 0:
            on_progress(scanned)
    return accumulator.finish(session, options.get('name') or session, start, end)


# -- SQL fast path -----------------------------------------------------------
def _beijing_day_sql(column='create_time'):
    return 'cast((%s+%d)/%d as integer)' % (column, BEIJING_OFFSET, DAY)


def _sender_ids(connection, wxid):
    try:
        return [row[0] for row in connection.execute('select rowid,user_name from Name2Id')
                if row[1] == wxid]
    except Exception:
        return []


def _sql_session_counts(data, username, start, end, include_system):
    """One aggregate query per shard; returns None when the table is absent."""
    table = data.msg_table_for(username)
    total = mine = 0
    first = last = None
    days = set()
    found = False
    for connection in data.msg_dbs:
        if table not in data.tables_of(connection):
            continue
        found = True
        mine_ids = _sender_ids(connection, data.wxid)
        clauses, args = [], []
        if start is not None:
            clauses.append('create_time >= ?')
            args.append(start)
        if end is not None:
            clauses.append('create_time <= ?')
            args.append(end)
        if not include_system:
            clauses.append('local_type not in (10000,10002)')
        where = (' where ' + ' and '.join(clauses)) if clauses else ''
        marks = ','.join('?' for _ in mine_ids) or 'NULL'
        query = ('select count(*), coalesce(sum(case when real_sender_id in (%s) then 1 else 0 end),0),'
                 ' min(create_time), max(create_time) from "%s"%s' % (marks, table, where))
        row = connection.execute(query, [*mine_ids, *args]).fetchone()
        total += int(row[0] or 0)
        mine += int(row[1] or 0)
        if row[2]:
            first = row[2] if first is None else min(first, row[2])
            last = row[3] if last is None else max(last, row[3])
        day_rows = connection.execute(
            'select %s, count(*) from "%s"%s group by 1' % (_beijing_day_sql(), table, where), args).fetchall()
        for day, count in day_rows:
            if count:
                days.add(int(day))
    if not found:
        return None
    return {'total': total, 'mine': mine, 'theirs': total - mine, 'days': len(days),
            'first_time': first, 'last_time': last, 'day_set': days}


def _python_session_counts(archive, username, start, end, include_system):
    options = {}
    if start is not None:
        options['start'] = start
    if end is not None:
        options['end'] = end
    total = mine = 0
    first = last = None
    days = set()
    for message in archive.messages(username, options):
        if not include_system and is_system_message(message):
            continue
        timestamp = int(message.get('create_time') or 0)
        if timestamp <= 0:
            continue
        total += 1
        if message.get('is_sender'):
            mine += 1
        first = timestamp if first is None else min(first, timestamp)
        last = timestamp if last is None else max(last, timestamp)
        days.add(_day_number(timestamp))
    return {'total': total, 'mine': mine, 'theirs': total - mine, 'days': len(days),
            'first_time': first, 'last_time': last, 'day_set': days}


def _counts(archive, username, start, end, include_system):
    data = getattr(archive, 'data', None)
    if data is not None and getattr(data, 'msg_dbs', None):
        try:
            return _sql_session_counts(data, username, start, end, include_system)
        except Exception:
            return None
    return _python_session_counts(archive, username, start, end, include_system)


def _trend(archive, username, start, end, include_system, days):
    """Daily message counts for the trailing window, used by sparklines."""
    if days <= 0:
        return []
    end_day = _day_number(end if end is not None else (datetime.now(WECHAT_TIME_ZONE).timestamp()))
    first_day = end_day - days + 1
    data = getattr(archive, 'data', None)
    counts = {}
    if data is not None and getattr(data, 'msg_dbs', None):
        table = data.msg_table_for(username)
        for connection in data.msg_dbs:
            if table not in data.tables_of(connection):
                continue
            clauses = ['%s >= ?' % _beijing_day_sql(), '%s <= ?' % _beijing_day_sql()]
            args = [first_day, end_day]
            if not include_system:
                clauses.append('local_type not in (10000,10002)')
            rows = connection.execute(
                'select %s, count(*) from "%s" where %s group by 1'
                % (_beijing_day_sql(), table, ' and '.join(clauses)), args).fetchall()
            for day, count in rows:
                counts[int(day)] = counts.get(int(day), 0) + int(count)
    else:
        options = {}
        if start is not None:
            options['start'] = start
        if end is not None:
            options['end'] = end
        for message in archive.messages(username, options):
            if not include_system and is_system_message(message):
                continue
            timestamp = int(message.get('create_time') or 0)
            if timestamp <= 0:
                continue
            day = _day_number(timestamp)
            if first_day <= day <= end_day:
                counts[day] = counts.get(day, 0) + 1
    return [counts.get(day, 0) for day in range(first_day, end_day + 1)]


SORT_KEYS = {
    'days': lambda row: (row['days'], row['total']),
    'total': lambda row: (row['total'], row['days']),
    'mine': lambda row: (row['mine'], row['total']),
    'theirs': lambda row: (row['theirs'], row['total']),
    'balance': lambda row: (row['balance'], row['total']),
    'recent': lambda row: (row['last_time'] or 0, row['total']),
    'average': lambda row: (row['average'], row['total']),
    'duration': lambda row: (row['chat_seconds'], row['total']),
}


def _chat_seconds(archive, username, start, end, include_system):
    """Total in-turn time: gap > TURN_GAP starts a new turn; each turn counts
    its first-to-last message span. Silence after the last message is excluded."""
    options = {}
    if start is not None:
        options['start'] = start
    if end is not None:
        options['end'] = end
    total = 0
    turn_start = None
    previous = None
    for message in archive.messages(username, options):
        if not include_system and is_system_message(message):
            continue
        timestamp = int(message.get('create_time') or 0)
        if timestamp <= 0:
            continue
        if previous is not None and timestamp - previous > TURN_GAP:
            total += previous - turn_start
            turn_start = timestamp
        if turn_start is None:
            turn_start = timestamp
        previous = timestamp
    if turn_start is not None and previous is not None:
        total += previous - turn_start
    return total


def rank_report(archive, sessions, options=None):
    """Aggregate every conversation, sort, and attach a trailing trend line."""
    options = options or {}
    start = options.get('start')
    end = options.get('end')
    include_system = bool(options.get('include_system'))
    kind = options.get('kind') or 'all'
    sort = options.get('sort') if options.get('sort') in SORT_KEYS else 'days'
    limit = max(1, min(int(options.get('top') or 50), 200))
    trend_days = max(7, min(int(options.get('trend_days') or 30), 180))
    if start is not None:
        start = int(start)
    if end is not None:
        end = int(end)
    rows = []
    for session in sessions:
        username = session.get('username') or ''
        if not username:
            continue
        is_group = bool(session.get('is_group')) or username.endswith('@chatroom')
        if kind == 'friend' and is_group:
            continue
        if kind == 'group' and not is_group:
            continue
        counts = _counts(archive, username, start, end, include_system)
        if not counts or not counts['total']:
            continue
        days = counts['days']
        total = counts['total']
        row = {
            'username': username,
            'name': session.get('display') or session.get('name') or username,
            'is_group': is_group,
            'avatar_url': session.get('avatar_url') or '',
            'total': total, 'mine': counts['mine'], 'theirs': counts['theirs'],
            'days': days,
            'balance': round(1 - abs(counts['mine'] - counts['theirs']) / total, 4),
            'average': round(total / days, 2) if days else 0.0,
            'first_time': counts['first_time'], 'last_time': counts['last_time'],
            'chat_seconds': _chat_seconds(archive, username, start, end, include_system) if sort == 'duration' else 0,
            'trend': [],
        }
        rows.append(row)
    rows.sort(key=SORT_KEYS[sort], reverse=True)
    total_sessions = len(rows)
    rows = rows[:limit]
    for row in rows:
        try:
            row['trend'] = _trend(archive, row['username'], start, end, include_system, trend_days)
        except Exception:
            row['trend'] = []
    return {'rows': rows, 'total': total_sessions, 'sort': sort, 'kind': kind,
            'start': start, 'end': end, 'trend_days': trend_days,
            'generated_at': datetime.now(WECHAT_TIME_ZONE).replace(tzinfo=None).isoformat(timespec='seconds')}


REPORT_RANGES = ('7d', '30d', '90d', 'year', 'all', 'custom')
REPORT_SORTS = ('days', 'total', 'mine', 'theirs', 'balance', 'recent', 'average', 'duration')
REPORT_VIEWS = ('table', 'cards')
REPORT_DEFAULTS = {
    'range': '30d', 'sort': 'days', 'top': 50, 'view': 'table',
    'show_overview': True, 'show_rhythm': True, 'show_content': True,
    'show_milestones': True, 'include_system': False, 'show_phrases': True,
    'show_ratio': True,
    'cache_hours': 12,
}


def normalize_report(value):
    """Accept only known keys with sane types; everything else falls back."""
    result = dict(REPORT_DEFAULTS)
    if not isinstance(value, dict):
        return result
    for key, default in REPORT_DEFAULTS.items():
        if key not in value:
            continue
        candidate = value[key]
        if isinstance(default, bool):
            if isinstance(candidate, bool):
                result[key] = candidate
        elif isinstance(default, int):
            if isinstance(candidate, int) and not isinstance(candidate, bool):
                ceiling = 200 if key == 'top' else 720
                result[key] = max(1, min(candidate, ceiling))
        elif isinstance(candidate, str):
            allowed = {'range': REPORT_RANGES, 'sort': REPORT_SORTS, 'view': REPORT_VIEWS}.get(key)
            if allowed is None or candidate in allowed:
                result[key] = candidate
    return result


def resolve_range(value, start=None, end=None, now=None):
    """Turn a preset into epoch seconds. ``None`` means unbounded."""
    if start is not None:
        start = int(start)
    if end is not None:
        end = int(end)
    if start is not None or end is not None:
        if start is not None and end is not None and start > end:
            raise ValueError('开始时间不能晚于结束时间')
        return start, end
    value = value if value in REPORT_RANGES else '30d'
    if value == 'all':
        return None, None
    current = now or datetime.now(WECHAT_TIME_ZONE)
    if value == 'year':
        return int(datetime(current.year, 1, 1, tzinfo=WECHAT_TIME_ZONE).timestamp()), None
    days = {'7d': 7, '30d': 30, '90d': 90}.get(value, 30)
    return int((current - timedelta(days=days)).timestamp()), None
