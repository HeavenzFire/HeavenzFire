"""CLI for HeavenzFire's local procedural image/video generator."""
from __future__ import annotations
import argparse, json
from pathlib import Path
from .native_media import NativeMediaEngine
from .native_media_server import serve

def build_parser():
    parser = argparse.ArgumentParser(prog="heavenzfire-media", description="Local-only procedural image and video generation")
    commands = parser.add_subparsers(dest="command", required=True)
    image = commands.add_parser("image", help="generate one PNG")
    image.add_argument("--prompt", required=True); image.add_argument("--seed", type=int, default=0)
    image.add_argument("--width", type=int, default=128); image.add_argument("--height", type=int, default=128)
    image.add_argument("--output", type=Path, default=Path("heavenzfire-image.png"))
    video = commands.add_parser("video", help="generate PNG frames and an animated GIF")
    video.add_argument("--prompt", required=True); video.add_argument("--seed", type=int, default=0)
    video.add_argument("--width", type=int, default=128); video.add_argument("--height", type=int, default=128)
    video.add_argument("--fps", type=int, default=6); video.add_argument("--duration", type=float, default=2.)
    video.add_argument("--frames", type=int); video.add_argument("--output-dir", type=Path, default=Path("heavenzfire-video"))
    server = commands.add_parser("serve", help="start loopback-only HTTP service")
    server.add_argument("--output-dir", type=Path, default=Path("heavenzfire-http-output"))
    server.add_argument("--host", default="127.0.0.1"); server.add_argument("--port", type=int, default=8798)
    return parser

def main(argv=None):
    args = build_parser().parse_args(argv)
    if args.command == "serve":
        serve(args.output_dir, args.host, args.port)
        return 0
    engine = NativeMediaEngine()
    if args.command == "image":
        result = engine.generate_image(args.prompt, args.output, seed=args.seed, width=args.width, height=args.height)
    else:
        result = engine.generate_video(args.prompt, args.output_dir, seed=args.seed, width=args.width,
            height=args.height, fps=args.fps, duration=args.duration, frames=args.frames)
    print(json.dumps(result, sort_keys=True, indent=2))
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
