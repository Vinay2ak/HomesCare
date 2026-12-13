"""When a verdict is due: 30 minutes, counted only from 9am to 9pm in India."""

from datetime import datetime, time, timedelta, timezone

# India does not change its clocks.
INDIA = timezone(timedelta(hours=5, minutes=30))
OPENS, CLOSES = time(9), time(21)
REVIEW_TIME = timedelta(minutes=30)


def review_due_at(sent_at: datetime) -> datetime:
    local = sent_at.astimezone(INDIA)
    opens = datetime.combine(local, OPENS, INDIA)
    closes = datetime.combine(local, CLOSES, INDIA)
    due = max(local, opens) + REVIEW_TIME
    if local >= closes:
        due = opens + timedelta(days=1) + REVIEW_TIME
    elif due > closes:
        # What is left of the half hour continues the next morning.
        due = opens + timedelta(days=1) + (due - closes)
    return due.astimezone(sent_at.tzinfo)
