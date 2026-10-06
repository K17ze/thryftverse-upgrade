"""_mswea.py — headless mini-SWE-agent runner for terminal batch work.

The stock `mini` CLI needs a real Windows console (prompt_toolkit aborts with
NoConsoleScreenBufferError when stdout is piped), so this entry point composes
the same agent/environment/model trio from a config spec and runs it without any
interactive layer. Used by the main agent to delegate mechanical, verifiable
command sequences (build, gate runs, measurements) to the terminal agent.

Run (from web/):
  <mini-venv-python> scripts/_mswea.py <task-file> <trajectory.json> \
      C:\\Users\\User\\Desktop\\mini-swe-agent-main\\mini-strata.yaml \
      environment.timeout=1800 agent.wall_time_limit_seconds=2400
"""

import sys
from pathlib import Path

from minisweagent.agents import get_agent
from minisweagent.config import get_config_from_spec
from minisweagent.environments import get_environment
from minisweagent.models import get_model
from minisweagent.utils.serialize import recursive_merge


def main() -> int:
    task_path, output_path, *specs = sys.argv[1:]
    config = recursive_merge(*[get_config_from_spec(spec) for spec in specs])
    agent = get_agent(
        get_model(config=config.get("model", {})),
        get_environment(config.get("environment", {}), default_type="local"),
        config.get("agent", {}),
        default_type="default",
    )
    result = agent.run(Path(task_path).read_text())
    agent.save(Path(output_path))
    print(f"exit_status={result.get('exit_status')} model_calls={agent.n_calls}", flush=True)
    print(result.get("submission", ""), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
