"""Runs one API together with its worker, in one process.

Only for the single small container of the free hosting: a worker of its own loads Python and all
the libraries a second time, and then there is no memory left to convert a video. On a computer or
a bigger server they run apart (docker-compose.yml).

    python /srv/run_service.py core 8001
"""

import asyncio
import importlib
import logging
import signal
import sys

import uvicorn

logger = logging.getLogger("run_service")


async def core_worker() -> None:
    await importlib.import_module("app.workers.event_consumer").main()


async def ai_worker() -> None:
    from arq.worker import create_worker
    from redis.exceptions import RedisError

    settings = importlib.import_module("app.workers.arq_worker").WorkerSettings
    while True:
        worker = create_worker(settings, handle_signals=False)
        try:
            await worker.async_run()
        except (RedisError, OSError) as error:
            # The API can do without its worker for a moment, so it keeps running.
            logger.error("worker lost redis", extra={"error": repr(error)})
        finally:
            try:
                await worker.close()
            except (RedisError, OSError):
                pass
        await asyncio.sleep(5)


WORKERS = {"core": core_worker, "ai": ai_worker}


async def run(name: str, port: int) -> None:
    server = uvicorn.Server(
        uvicorn.Config(
            "app.main:app",
            host="127.0.0.1",
            port=port,
            root_path=f"/api/{name}",
            access_log=False,
            # Only nginx, in the same container, can reach this port.
            forwarded_allow_ips="*",
        )
    )
    # The web server passes the signal on when it has stopped. The worker still has to stop then.
    signal.signal(signal.SIGTERM, lambda *_: None)
    jobs = [asyncio.create_task(server.serve())]
    if name in WORKERS:
        jobs.append(asyncio.create_task(WORKERS[name]()))
    # When either stops, all stop: the host then starts the container again.
    done, rest = await asyncio.wait(jobs, return_when=asyncio.FIRST_COMPLETED)
    for job in rest:
        job.cancel()
    await asyncio.gather(*rest, return_exceptions=True)
    for job in done:
        job.result()


if __name__ == "__main__":
    sys.path.insert(0, ".")
    asyncio.run(run(sys.argv[1], int(sys.argv[2])))
