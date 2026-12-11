"""Remove audit events older than the retention period. For operators, on a scheduler.

    python -m app.db.audit_purge        older than AUDIT_RETENTION_DAYS (730)

Nothing runs this on its own: how long to keep hiring records is the employer's and the law's to say.
"""

import asyncio

from app.core.config import get_settings
from app.core.database import dispose_engine, get_sessionmaker
from app.services import audit


async def main() -> None:
    days = get_settings().audit_retention_days
    try:
        async with get_sessionmaker()() as session:
            removed = await audit.purge(session, days)
            await session.commit()
        print(f"Removed {removed} audit events older than {days} days.")
    finally:
        await dispose_engine()


if __name__ == "__main__":
    asyncio.run(main())
