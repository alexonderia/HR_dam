"""Production guest workers with synthetic Ollama and documents."""
import subprocess
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
PREFIX = ["docker", "compose", "-p", "hr-dam-processors-qa", "--profile", "processing",
          "-f", "docker-compose.yml", "-f", "tests/compose.processing.yml", "-f", "tests/compose.processors.yml"]
def run(*args):
    subprocess.run(PREFIX + list(args), cwd=ROOT, check=True)
def main():
    run("build", "frontend", "guest-api", "seaweedfs", "resume-parser", "resume-evaluator")
    try:
        run("up", "-d", "--wait", "frontend", "guest-api", "clamav", "model-stub", "resume-parser", "resume-evaluator")
        run("run", "--rm", "--no-deps", "processor-tests", "guest")
        print("PASS real guest processor acceptance", flush=True)
    except Exception:
        run("logs", "--no-color", "--tail", "60", "resume-parser", "resume-evaluator", "guest-api")
        raise
    finally:
        run("down")
if __name__ == "__main__":
    main()
