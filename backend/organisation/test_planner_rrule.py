"""Planner Phase 02 (08.12.2026): Wiederholungsregeln (core/rrule.py) – RFC-5545-Teilmenge, Sommerzeit, Grenzen."""

from datetime import date, datetime, timezone as dt_timezone
from zoneinfo import ZoneInfo

import pytest

from core import rrule

BERLIN = ZoneInfo('Europe/Berlin')
UTC = dt_timezone.utc


def _expand(first, text, until, limit=1000, window_start=None):
    return rrule.expand(first, rrule.parse(text), until, limit, window_start=window_start)


def test_validate_normalises_and_accepts_prefix():
    assert rrule.validate('RRULE:byday=mo,we;freq=weekly') == rrule.validate('FREQ=WEEKLY;BYDAY=MO,WE')
    assert 'FREQ=WEEKLY' in rrule.validate('FREQ=WEEKLY;BYDAY=MO,WE')


@pytest.mark.parametrize('text', [
    'BYDAY=MO',                         # ohne FREQ
    'FREQ=HOURLY',                      # nicht unterstützt
    'FREQ=WEEKLY;FOO=1',                # unbekannter Teil
    'FREQ=DAILY;COUNT=1001',            # zu viele
    'FREQ=DAILY;INTERVAL=1000',
    'FREQ=DAILY;COUNT=3;UNTIL=20270101',  # COUNT und UNTIL schließen sich aus
    'FREQ=WEEKLY;BYDAY=XX',
    'FREQ=MONTHLY;BYMONTHDAY=40',
])
def test_validate_rejects_invalid_rules(text):
    with pytest.raises(rrule.RuleError):
        rrule.validate(text)


def test_weekly_keeps_local_time_across_dst_change():
    first = datetime(2026, 3, 23, 10, 0, tzinfo=BERLIN)  # Montag vor der Umstellung (29.03.)
    starts = _expand(first, 'FREQ=WEEKLY;COUNT=2', datetime(2026, 5, 1, tzinfo=BERLIN))
    assert [s.astimezone(BERLIN).hour for s in starts] == [10, 10]
    assert [s.astimezone(UTC).hour for s in starts] == [9, 8]


def test_nonexistent_local_time_uses_offset_before_the_gap():
    # 29.03.2026 02:30 gibt es in Berlin nicht – RFC 5545 § 3.3.5: Offset vor der Lücke → 01:30 UTC (= 03:30 MESZ)
    first = datetime(2026, 3, 28, 2, 30, tzinfo=BERLIN)
    starts = _expand(first, 'FREQ=DAILY;COUNT=3', datetime(2026, 4, 1, tzinfo=BERLIN))
    assert starts[1].astimezone(UTC) == datetime(2026, 3, 29, 1, 30, tzinfo=UTC)
    assert starts[2].astimezone(UTC) == datetime(2026, 3, 30, 0, 30, tzinfo=UTC)


def test_ambiguous_local_time_uses_first_occurrence():
    # 25.10.2026 02:30 gibt es zweimal – das erste (noch MESZ, +02:00) zählt
    first = datetime(2026, 10, 24, 2, 30, tzinfo=BERLIN)
    starts = _expand(first, 'FREQ=DAILY;COUNT=2', datetime(2026, 10, 27, tzinfo=BERLIN))
    assert starts[1].astimezone(UTC) == datetime(2026, 10, 25, 0, 30, tzinfo=UTC)


def test_count_counts_from_the_first_occurrence_even_with_window_start():
    first = datetime(2026, 1, 1, 9, 0, tzinfo=BERLIN)
    starts = _expand(first, 'FREQ=DAILY;COUNT=5', datetime(2026, 12, 31, tzinfo=BERLIN), window_start=datetime(2026, 1, 3, tzinfo=BERLIN))
    assert starts[-1].date() == date(2026, 1, 5)


def test_until_is_inclusive_and_utc():
    first = datetime(2026, 1, 1, 9, 0, tzinfo=BERLIN)
    starts = _expand(first, 'FREQ=DAILY;UNTIL=20260103T080000Z', datetime(2026, 12, 31, tzinfo=BERLIN))
    assert [s.day for s in starts] == [1, 2, 3]
    assert rrule.format_until(datetime(2026, 1, 3, 9, 0, tzinfo=BERLIN)) == '20260103T080000Z'


def test_monthly_byday_with_rank_and_bysetpos():
    first = datetime(2026, 1, 30, 18, 0, tzinfo=BERLIN)  # letzter Freitag im Januar
    starts = _expand(first, 'FREQ=MONTHLY;BYDAY=-1FR;COUNT=3', datetime(2027, 1, 1, tzinfo=BERLIN))
    assert [s.date() for s in starts] == [date(2026, 1, 30), date(2026, 2, 27), date(2026, 3, 27)]


def test_simple_monthly_on_31st_clamps_to_month_end():
    rule = rrule.simple_rule('monthly', date(2026, 1, 31))
    starts = rrule.expand(datetime(2026, 1, 31, 9, 0, tzinfo=BERLIN), rule, datetime(2026, 4, 30, 23, tzinfo=BERLIN), 10)
    assert [s.date() for s in starts] == [date(2026, 1, 31), date(2026, 2, 28), date(2026, 3, 31), date(2026, 4, 30)]


def test_simple_yearly_on_feb_29_falls_back_to_feb_28():
    rule = rrule.simple_rule('yearly', date(2028, 2, 29))
    starts = rrule.expand(datetime(2028, 2, 29, 9, 0, tzinfo=BERLIN), rule, datetime(2030, 3, 1, tzinfo=BERLIN), 10)
    assert [s.date() for s in starts] == [date(2028, 2, 29), date(2029, 2, 28), date(2030, 2, 28)]


def test_expansion_is_bounded_and_skips_to_the_window():
    first = datetime(2000, 1, 1, 9, 0, tzinfo=BERLIN)
    window = datetime(2026, 6, 1, tzinfo=BERLIN)
    starts = _expand(first, 'FREQ=DAILY', datetime(2026, 6, 3, tzinfo=BERLIN), limit=50, window_start=window)
    assert starts and len(starts) <= 50
    assert starts[-1].date() == date(2026, 6, 2)
    unbounded = _expand(first, 'FREQ=DAILY', datetime(2026, 6, 3, tzinfo=BERLIN), limit=50)
    assert len(unbounded) <= 50  # ohne Fenster nie mehr als das Limit
