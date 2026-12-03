"""Guest protocol acceptance with synthetic data in a unique Compose project."""
from pathlib import Path
import subprocess
import os
from uuid import uuid4
ROOT = Path(__file__).resolve().parents[1]
PREFIX = ["docker", "compose", "-p", f"hr-dam-guest-qa-{uuid4().hex[:12]}",
          "-f", "docker-compose.yml", "-f", "tests/compose.processing.yml",
          "-f", "tests/compose.processing-networks.yml"]
ENV = {**os.environ, "COMPOSE_PROFILES": ""}
def run(*args):
    subprocess.run(PREFIX + list(args), cwd=ROOT, env=ENV, check=True)
def main():
    run("build", "frontend", "guest-api", "seaweedfs")
    try:
        run("up", "-d", "--wait", "frontend", "guest-api", "clamav")
        run("run", "--rm", "--no-deps", "test-runner", "guest")
        run("run", "--rm", "--no-deps", "test-runner", "cleanup")
        print("PASS guest processing protocol and cleanup", flush=True)
    except Exception:
        run("logs", "--no-color", "--tail", "30", "frontend", "guest-api", "clamav")
        raise
    finally:
        # This invocation owns the unique project and its synthetic volumes.
        run("--profile", "test", "down", "--volumes")
if __name__ == "__main__":
    main()
