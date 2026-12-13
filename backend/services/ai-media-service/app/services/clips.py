"""Checks clips and makes copies without metadata, with FFmpeg."""

import asyncio
import json
from pathlib import Path
from typing import Any

from homecare_shared.exceptions import AppError

MAX_SECONDS = 30
MAX_SHORT_SIDE = 720
TIMEOUT_SECONDS = 420
# Named by us, so that FFmpeg never guesses a format that opens other files or addresses.
FORMATS = {"video/mp4": "mov", "video/quicktime": "mov", "video/webm": "matroska"}


async def _run(*command: str) -> bytes:
    process = await asyncio.create_subprocess_exec(
        *command,
        stdin=asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    try:
        async with asyncio.timeout(TIMEOUT_SECONDS):
            output, errors = await process.communicate()
    finally:
        if process.returncode is None:
            process.kill()
            await process.wait()
    if process.returncode:
        raise _unreadable(errors.decode(errors="replace")[:300])
    return output


def _unreadable(details: str) -> AppError:
    return AppError(
        "The video is damaged or not a video",
        status_code=422,
        error_code="MEDIA_UNREADABLE",
        details=details,
    )


def _ffmpeg(*arguments: str) -> tuple[str, ...]:
    return ("ffmpeg", "-nostdin", "-v", "error", "-y", "-threads", "1", *arguments)


async def _probe(path: Path, format_name: str) -> dict[str, Any]:
    output = await _run(
        "ffprobe", "-v", "error", "-protocol_whitelist", "file", "-f", format_name,
        "-show_entries", "stream=codec_type,codec_name,pix_fmt,width,height:format=duration",
        "-of", "json", str(path),
    )
    return json.loads(output)


def _can_copy(streams: list[dict[str, Any]]) -> bool:
    """Every phone plays H.264 and AAC, and copying needs little memory."""
    video = next((s for s in streams if s.get("codec_type") == "video"), None)
    if video is None:
        raise _unreadable("no video stream")
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
    return (
        video["codec_name"] == "h264"
        and video.get("pix_fmt") == "yuv420p"
        and min(video["width"], video["height"]) <= MAX_SHORT_SIDE
        and (audio is None or audio["codec_name"] == "aac")
    )


async def clean_clip(source: Path, content_type: str, target: Path) -> None:
    """Write an MP4 of at most 720p that has no location, date or phone model."""
    format_name = FORMATS[content_type]
    streams = (await _probe(source, format_name))["streams"]
    if _can_copy(streams):
        codecs = ["-c", "copy"]
    else:
        short = MAX_SHORT_SIDE
        codecs = [
            "-vf",
            f"scale='if(gt(iw,ih),-2,min({short},iw))':'if(gt(iw,ih),min({short},ih),-2)',"
            "scale='trunc(iw/2)*2':'trunc(ih/2)*2',fps=30",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-pix_fmt", "yuv420p",
            "-threads", "1", "-c:a", "aac", "-b:a", "96k",
        ]
    await _run(
        *_ffmpeg("-protocol_whitelist", "file", "-max_pixels", "60000000"),
        "-f", format_name, "-i", str(source),
        "-map", "0:v:0", "-map", "0:a:0?", "-map_metadata", "-1", "-map_chapters", "-1",
        # A little over the limit, to tell a long clip from one that just fits.
        "-t", str(MAX_SECONDS + 2),
        *codecs, "-movflags", "+faststart", "-f", "mp4", str(target),
    )
    # Measured on the copy, because phones often leave the length out of their own files.
    copy = await _probe(target, "mov")
    if not any(s.get("codec_type") == "video" for s in copy["streams"]):
        raise _unreadable("no picture in the video")
    if float(copy["format"].get("duration", 0)) > MAX_SECONDS + 1:
        raise AppError(
            f"The video is longer than {MAX_SECONDS} seconds",
            status_code=422,
            error_code="CLIP_TOO_LONG",
        )


async def clip_thumbnail(clip: Path, target: Path) -> None:
    await _run(
        *_ffmpeg("-i", str(clip), "-frames:v", "1"),
        "-vf", "scale=480:480:force_original_aspect_ratio=decrease",
        "-q:v", "5", "-f", "image2", "-update", "1", str(target),
    )
