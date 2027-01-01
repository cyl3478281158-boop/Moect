"""Statistics stay platform independent: synthetic streams and a synthetic shard."""
import hashlib
import sqlite3
import unittest
from datetime import datetime

from wx4 import WECHAT_TIME_ZONE
from wx4.reader import _xml, _voice_length
from core import stats


def stamp(text):
    return int(datetime.fromisoformat(text).replace(tzinfo=WECHAT_TIME_ZONE).timestamp())


class FakeArchive:
    def __init__(self, rows):
        self.rows = rows

    def messages(self, session, options=None, descending=False, before=None, cancel=None, on_scan=None):
        options = options or {}
        start, end = options.get('start'), options.get('end')
        for row in self.rows:
            if start is not None and row['create_time'] < start:
                continue
            if end is not None and row['create_time'] > end:
                continue
            yield dict(row, session=session)


def message(timestamp, mine, kind='text', **extra):
    return dict({'create_time': timestamp, 'is_sender': mine, 'kind': kind, 'text': '内容' if kind != 'text' else '今天天气不错',
                 'sender': '我' if mine else '朋友', 'sender_wxid': 'me' if mine else 'friend', 'extra': {}}, **extra)


class SessionReportTests(unittest.TestCase):
    def setUp(self):
        base = stamp('2026-01-01 10:00:00')
        rows = []
        for day in range(5):
            for index in range(4):
                rows.append(message(base + day * stats.DAY + index * 60, index % 2 == 0))
        self.archive = FakeArchive(rows)

    def test_totals_days_and_ratio(self):
        report = stats.session_report(self.archive, 'friend', {'name': '朋友'})
        summary = report['summary']
        self.assertEqual(summary['total'], 20)
        self.assertEqual(summary['days'], 5)
        self.assertEqual(summary['mine'], 10)
        self.assertEqual(summary['theirs'], 10)
        self.assertEqual(summary['mine_ratio'], 0.5)
        self.assertEqual(summary['span_days'], 5)
        self.assertEqual(summary['longest_streak'], 5)
        self.assertEqual(report['name'], '朋友')
        self.assertFalse(report['is_group'])

    def test_system_messages_are_excluded_by_default(self):
        rows = [message(stamp('2026-01-01 10:00:00'), True),
                message(stamp('2026-01-01 10:01:00'), False, kind='system', type=10000)]
        archive = FakeArchive(rows)
        self.assertEqual(stats.session_report(archive, 'friend')['summary']['total'], 1)
        self.assertEqual(stats.session_report(archive, 'friend', {'include_system': True})['summary']['total'], 2)

    def test_types_and_heatmap(self):
        rows = [message(stamp('2026-01-01 10:00:00'), True, kind='image'),
                message(stamp('2026-01-01 10:05:00'), False, kind='voice', extra={'voice_length': 65000}),
                message(stamp('2026-01-01 10:06:00'), True)]
        report = stats.session_report(FakeArchive(rows), 'friend')
        types = {item['kind']: item['count'] for item in report['types']}
        self.assertEqual(types, {'image': 1, 'voice': 1, 'text': 1})
        self.assertEqual(report['summary']['voice_seconds'], 65)
        self.assertEqual(report['summary']['media'], 1)
        self.assertEqual(sum(sum(row) for row in report['heatmap']), 3)

    def test_range_is_applied(self):
        report = stats.session_report(self.archive, 'friend', {'start': stamp('2026-01-03 00:00:00')})
        self.assertEqual(report['summary']['days'], 3)
        self.assertEqual(report['summary']['total'], 12)

    def test_longest_silence_uses_days(self):
        rows = [message(stamp('2026-01-01 10:00:00'), True),
                message(stamp('2026-01-04 10:00:00'), False)]
        report = stats.session_report(FakeArchive(rows), 'friend')
        self.assertEqual(report['summary']['longest_silence_days'], 3.0)

    def test_milestones_and_phrases(self):
        base = stamp('2026-01-01 10:00:00')
        rows = [message(base + index, index % 2 == 0, text='真的好看真的好看') for index in range(6)]
        report = stats.session_report(FakeArchive(rows), 'friend')
        self.assertEqual([item['n'] for item in report['milestones']], [1])
        self.assertTrue(report['phrases'])
        hidden = stats.session_report(FakeArchive(rows), 'friend', {'include_content': False})
        self.assertEqual(hidden['phrases'], [])
        self.assertEqual(hidden['longest']['text'], '')

    def test_extended_milestones(self):
        base = stamp('2026-01-01 10:00:00')
        rows = [message(base + index * 60, index % 2 == 0) for index in range(10005)]
        report = stats.session_report(FakeArchive(rows), 'friend')
        milestones = [item['n'] for item in report['milestones']]
        for expected in (1, 100, 1000, 1888, 5000, 9999):
            self.assertIn(expected, milestones)

    def test_voice_length_is_parsed_from_voicemsg_attribute(self):
        root = _xml('<msg><voicemsg voiceformat="4" voicelength="1176" length="1334"/></msg>')
        self.assertEqual(_voice_length(root), '1176')
        self.assertEqual(_voice_length(_xml('<msg><voicelength>3000</voicelength></msg>')), '3000')
        self.assertEqual(_voice_length(None), '')

    def test_voice_seconds_accepts_string_length(self):
        rows = [message(stamp('2026-01-01 10:00:00'), True, kind='voice', extra={'voice_length': '65000'}),
                message(stamp('2026-01-01 10:05:00'), False, kind='voice', extra={'voice_length': '30000'})]
        report = stats.session_report(FakeArchive(rows), 'friend')
        self.assertEqual(report['summary']['voice_seconds'], 95)

    def test_chat_duration_and_daily_average(self):
        base = stamp('2026-01-01 10:00:00')
        rows = [
            message(base, True),
            message(base + 600, False),
            message(base + 4200, False),
            message(base + 12600, True),
            message(base + 19800, True),
            message(base + 21600, False),
            message(base + 23400, True),
        ]
        report = stats.session_report(FakeArchive(rows), 'friend')
        summary = report['summary']
        # 轮1: 0→600 计 600 秒；轮2: 4200 单条计 0 秒；
        # 轮3: 12600 单条计 0 秒；轮4: 19800→23400 计 3600 秒（间隔恰 30 分钟仍算同轮）
        self.assertEqual(summary['chat_seconds'], 4200)
        self.assertEqual(summary['daily_chat_seconds'], 4200.0)
        self.assertEqual(summary['days'], 1)


class RankTests(unittest.TestCase):
    def setUp(self):
        base = stamp('2026-01-01 10:00:00')
        self.rows = {
            'a': [message(base + index * 60, index % 2 == 0) for index in range(10)],
            'b': [message(base + index * 60, False) for index in range(4)],
            'room@chatroom': [message(base + index * 60, index % 2 == 0) for index in range(6)],
        }

        class Archive(FakeArchive):
            def messages(self, session, options=None, **kwargs):
                return FakeArchive.messages(self, session, options, **kwargs)

        self.archive = Archive([])
        self.archive.messages = lambda session, options=None, **kwargs: iter(self.rows.get(session, []))

    def test_python_rank(self):
        sessions = [{'username': 'a', 'display': '甲', 'is_group': False},
                    {'username': 'b', 'display': '乙', 'is_group': False},
                    {'username': 'room@chatroom', 'display': '群', 'is_group': True}]
        result = stats.rank_report(self.archive, sessions)
        self.assertEqual(result['total'], 3)
        self.assertEqual(result['rows'][0]['name'], '甲')
        self.assertEqual(result['rows'][0]['days'], 1)
        self.assertEqual(len(result['rows'][0]['trend']), 30)
        friends = stats.rank_report(self.archive, sessions, {'kind': 'friend'})
        self.assertEqual([row['name'] for row in friends['rows']], ['甲', '乙'])
        groups = stats.rank_report(self.archive, sessions, {'kind': 'group'})
        self.assertEqual([row['name'] for row in groups['rows']], ['群'])

    def test_sql_rank_matches_python(self):
        connection = sqlite3.connect(':memory:')
        connection.row_factory = sqlite3.Row
        connection.execute('create table Name2Id(user_name text)')
        connection.execute("insert into Name2Id(rowid,user_name) values(1,'me')")
        connection.execute("insert into Name2Id(rowid,user_name) values(2,'friend')")
        table = 'Msg_' + hashlib.md5('a'.encode()).hexdigest()
        connection.execute('create table "%s"(local_id integer primary key, server_id integer, local_type integer,'
                           ' sort_seq integer, real_sender_id integer, create_time integer, message_content blob,'
                           ' compress_content blob, packed_info_data blob)' % table)
        base = stamp('2026-01-01 10:00:00')
        for index in range(10):
            connection.execute('insert into "%s" values(?,?,?,?,?,?,?,?,?)'
                               % table, (index + 1, index, 1, index, 1 if index % 2 == 0 else 2, base + index * 60, None, None, None))
        connection.execute('insert into "%s" values(?,?,?,?,?,?,?,?,?)'
                           % table, (99, 99, 10000, 99, 0, base, None, None, None))
        connection.commit()

        class Data:
            wxid = 'me'
            msg_dbs = [connection]

            @staticmethod
            def msg_table_for(username):
                return 'Msg_' + hashlib.md5(username.encode()).hexdigest()

            @staticmethod
            def tables_of(con):
                return {table}

        class Archive:
            data = Data()

            def messages(self, session, options=None, **kwargs):
                return iter(())

        sessions = [{'username': 'a', 'display': '甲', 'is_group': False}]
        result = stats.rank_report(Archive(), sessions)
        self.assertEqual(result['rows'][0]['total'], 10)
        self.assertEqual(result['rows'][0]['mine'], 5)
        self.assertEqual(result['rows'][0]['theirs'], 5)
        self.assertEqual(result['rows'][0]['days'], 1)
        with_system = stats.rank_report(Archive(), sessions, {'include_system': True})
        self.assertEqual(with_system['rows'][0]['total'], 11)


if __name__ == '__main__':
    unittest.main()
