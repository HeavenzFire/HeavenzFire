"""Creator Studio command line."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

from .core import CreatorStudio, OfflineMockProvider, ProviderRegistry, StudioConfig
from .server import serve


def main(argv=None):
    parser = argparse.ArgumentParser(prog="creator-studio")
    parser.add_argument("--data-dir", default="./creator-data")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("serve")
    submit = sub.add_parser("submit")
    submit.add_argument("--media-type", required=True, choices=("image", "video", "audio", "code", "text"))
    submit.add_argument("--prompt", required=True)
    submit.add_argument("--provider", default="local-draft")
    submit.add_argument("--key")
    status = sub.add_parser("status")
    status = sub.add_parser("job")
    status.add_argument("job_id")
    run = sub.add_parser("run")
    run.add_argument("job_id")
    args = parser.parse_args(argv)
    registry = ProviderRegistry()
    from .core import LocalDraftProvider
    registry.register(LocalDraftProvider())
    registry.register(OfflineMockProvider())
    studio = CreatorStudio(StudioConfig.from_env(Path(args.data_dir)), registry)
    if args.command == "serve":
        serve(studio)
    elif args.command == "submit":
        import uuid
        job = studio.submit(args.media_type, args.prompt, args.key or uuid.uuid4().hex, args.provider)
        print(json.dumps(job.as_dict(), indent=2))
    elif args.command == "status":
        print(json.dumps(studio.status(), indent=2))
    elif args.command == "job":
        print(json.dumps(studio.get(args.job_id).as_dict(), indent=2))
    elif args.command == "run":
        print(json.dumps(studio.run(args.job_id).as_dict(), indent=2))


if __name__ == "__main__":
    main()
