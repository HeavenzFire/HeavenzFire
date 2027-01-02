"""Command-line interface for the HeavenzFire OASIS video suite."""
from __future__ import annotations
import argparse
import json
from typing import Any
from .video_suite import PRESETS, VideoSuite, VideoSuiteConfig, VideoRequest


def _print(value: Any) -> None:
    print(json.dumps(value, indent=2, sort_keys=True, default=str))


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="heavenzfire-video", description="Local-first AI text/image-to-video suite")
    commands = parser.add_subparsers(dest="command", required=True)
    detect = commands.add_parser("detect", help="inspect GPU, dependencies, model paths, and engine blockers")
    detect.add_argument("--task", choices=("text-to-video", "image-to-video"), default="text-to-video")
    engines = commands.add_parser("engines", help="list configured engines and capability blockers")
    engines.add_argument("--task", choices=("text-to-video", "image-to-video"), default="text-to-video")
    commands.add_parser("presets", help="list generation presets")
    def add_request(p):
        p.add_argument("--task", choices=("text-to-video", "image-to-video"), default="text-to-video")
        p.add_argument("--prompt", required=True)
        p.add_argument("--image", dest="image_path")
        p.add_argument("--engine", default="auto", help="auto, a local model ID, or cloud-http (explicit opt-in)")
        p.add_argument("--preset", choices=tuple(PRESETS), default="balanced")
        p.add_argument("--seed", type=int, default=42)
        p.add_argument("--fps", type=int)
        p.add_argument("--frames", type=int)
        p.add_argument("--width", type=int)
        p.add_argument("--height", type=int)
        p.add_argument("--steps", type=int)
        p.add_argument("--guidance", type=float)
        p.add_argument("--idempotency-key")
    generate = commands.add_parser("generate", help="submit and immediately run one generation job")
    add_request(generate)
    submit = commands.add_parser("submit", help="persist a queued job without starting inference")
    add_request(submit)
    run = commands.add_parser("run", help="run one queued job")
    run.add_argument("job_id")
    commands.add_parser("run-next", help="run the oldest queued job once")
    status = commands.add_parser("status", help="read durable job status and progress")
    status.add_argument("job_id")
    listing = commands.add_parser("list", help="list recent jobs")
    listing.add_argument("--limit", type=int, default=50)
    cancel = commands.add_parser("cancel", help="cancel a queued job")
    cancel.add_argument("job_id")
    retry = commands.add_parser("retry", help="re-queue a failed job")
    retry.add_argument("job_id")
    return parser


def _request_args(args) -> dict[str, Any]:
    data = {"task": args.task, "prompt": args.prompt, "engine": args.engine,
            "preset": args.preset, "seed": args.seed, "image_path": args.image_path}
    for key in ("fps", "frames", "width", "height", "steps", "guidance"):
        value = getattr(args, key)
        if value is not None:
            data[key] = value
    return data


def main(argv=None) -> int:
    args = build_parser().parse_args(argv)
    suite = VideoSuite(VideoSuiteConfig.from_env())
    if args.command == "detect":
        _print(suite.detect(args.task)); return 0
    if args.command == "engines":
        _print(suite.router.inspect(args.task)); return 0
    if args.command == "presets":
        _print(PRESETS); return 0
    if args.command == "generate":
        job = suite.generate(_request_args(args), args.idempotency_key)
        _print(job)
        return 0 if job["state"] == "succeeded" else 2
    if args.command == "submit":
        job = suite.submit(_request_args(args), args.idempotency_key)
        _print(job); return 0
    if args.command == "run":
        job = suite.run(args.job_id); _print(job)
        return 0 if job["state"] == "succeeded" else 2
    if args.command == "run-next":
        job = suite.run_next(); _print(job if job else {"state": "idle", "queued": False})
        return 0 if job is None or job["state"] == "succeeded" else 2
    if args.command == "status":
        _print(suite.status(args.job_id)); return 0
    if args.command == "list":
        _print(suite.queue.list(args.limit)); return 0
    if args.command == "cancel":
        _print(suite.cancel(args.job_id)); return 0
    if args.command == "retry":
        _print(suite.queue.retry(args.job_id)); return 0
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
