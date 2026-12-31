# Kerala3D Spark worker

On Spark, `~/aswindev/Kerala3d` is the game on its own, a plain clone of `main` that is updated every 10 minutes while it has no conflicting edits. The factory is separate from it. The private workspace lives under `~/aswindev/kerala-loop`. `map` is a clone of the GitHub repository on `main`, and only `publish.py` sends its work to GitHub. Before each run the worker moves `map` to the latest `main` and keeps finished designs that are not merged yet. `map-snapshot` is the workspace used before 30 December 2026.

Each run does this:

1. **Fix:** runs `scripts/kerala/audit.mjs`, which only does work when the map data or the audit version changes. It lists buildings that block roads or repeat, and walls right beside narrow roads, in `public/kerala/fixes.json`.
2. **Detail:** designs one item, taking turns between a 260 m tile around Kochi and Aluva (`src/world/shopfronts.json`) and a 4 km area anywhere in Kerala (`public/kerala/styles.json`), most built-up areas first.

To make Spark fix another kind of problem, add the rule to `audit.mjs` and raise `AUDIT_VERSION`. The worker does not write or change game code.

The private Ollama user service listens on 127.0.0.1 port 11439. Ollama processes one inference request at a time while the workers run independently. Pi designs the scene data, and the worker checks the schema, runs Node tests, builds with Vite and renders a representative building through Playwright and SwiftShader. Muse's visual notes are advisory. The browser test detects blank frames, not all placement errors. The preview uses simplified materials. No model-produced shell commands run.

## Operations on Spark

```sh
cd ~/aswindev/kerala-loop
python3 report.py
systemctl --user list-timers kerala-factory.timer
journalctl --user -u kerala-factory -n 25
git -C map log --oneline -6
git -C map diff origin/main --stat
# Pause after the current task
systemctl --user disable --now kerala-factory.timer
# Resume after review
systemctl --user enable --now kerala-factory.timer
```

The monitor records GPU sensor watts, GPU temperature, unified memory use, loaded model and boot ID in daily CSV files. It also reads the hottest chip sensor and the disk. At 80 °C on the GPU, 92 °C on the chip or 72 °C on the disk it holds the model for at least 20 seconds, until they cool. At 84 °C, 96 °C or 76 °C it stops the workers and the model, and resumes by itself after at least 5 minutes once they are cool. The reason is in the file `cooling`. Under 12 GiB available memory it stops everything until a person resumes it. These are operational choices. A file named `paused` also blocks work after five consecutive failed attempts. Inspect the logs, Git status and any partial edits before removing that file. Each tile or area gets three attempts. To retry one, remove its entry from errors.json. After resource shutdown restart kerala-model.service before resuming.

`queue.mjs` and `areas.mjs` build the two queues, which are rebuilt whenever `main` changes. The map worker leaves publishing to the separate publisher.

## Dashboard

`kerala-dashboard.service` serves a live, read-only page on port 8765. It has no sign-in, so anyone on the same network can see it. Open http://127.0.0.1:8765 on Spark, or use Spark's network address from another device.

## Hermes

`hermes/SKILL.md` teaches the user's own Hermes on Spark to check, start, stop and pause the factory. `update.py` installs it in `~/.hermes/skills/devops/kerala-factory`. Hermes is only the operator. Pi does all the agent work, so the factory runs without Hermes.

## Publishing

`kerala-publish.timer` runs `publish.py` every 10 minutes. It copies fixes and finished designs from `map` into its own clone in `publish` as one combined commit per run, runs tests and a production build, then pushes directly to `main` without opening a PR. If main advances, the next cycle retries from the new tip. Values already in the repository win, so edits made on GitHub are kept.

Before each publish, `update.py` installs the newest `factory/` folder from `main`, including the systemd units. It first runs the scripts' own checks and keeps the current version if one fails. A job that is already running finishes on the old version. It does not rebuild the model from `agents/Modelfile`, restart Ollama, enable new timers or install npm packages. Whoever can push to `main` can therefore run code on Spark.

It needs one GitHub sign-in, kept in `~/aswindev/kerala-loop/gh` and used only by this service. Use a fine-grained token for this repository with Contents set to read and write.

```sh
GH_CONFIG_DIR=~/aswindev/kerala-loop/gh gh auth login --hostname github.com --git-protocol https
journalctl --user -u kerala-publish -n 20
touch ~/aswindev/kerala-loop/publish-paused
```

The last command pauses publishing. Remove that file to resume.

`publish-paused` also stops the agents from pushing code.

## Agents

Two independent systemd timers start the next turn one second after the previous turn ends. The primary rotation runs tester, fixer, infrastructure and profiler. The parallel rotation runs sound engineer, automobiles and roads. Each rotation has its own checkout, lock, state, Docker container and model socket. The map worker has a separate lock. The model server queues inference so only one request uses the model at a time. Both rotations back off for one minute when every role is waiting.

Run `python3 report.py` from `~/aswindev/kerala-loop` to see both rotations. Stop or resume both timers together using `systemctl --user stop kerala-agents.timer kerala-parallel.timer` or `systemctl --user start kerala-agents.timer kerala-parallel.timer`. Stopping the timers lets running jobs finish. The resource guard stops both services and the map worker. Use `journalctl --user -u kerala-agents -u kerala-parallel` for combined logs.

| Agent | What it does |
|---|---|
| tester | Drives in five places, records errors, speed and how far the car moved, and looks at screenshots. Notes problems in `agents/bugs.json`. |
| fixer | Fixes the oldest noted bug. Bugs seen only in screenshots must be seen twice first. |
| automobiles | Vehicle models, driving and tests |
| infrastructure | Procedural building variety and detail |
| roads | Road elevation, detail and events |
| profiler | Fewer draw calls, triangles or less script time, proven by measurement |
| sound-engineer | Engine synthesis, spatial traffic, trains, weather and environmental effects |

The sound engineer runs in parallel with the primary rotation and uses the same 16K model and compaction settings. Its Home drive samples the mixed Web Audio signal while driving, after muting and after unmuting. Missing or invalid samples, unexpected silence, mute leakage and peaks at or above full scale block publication. The commit message reports peak and RMS levels. This checks the sampled mix, not subjective sound quality or every possible transient. No microphone or recorded player audio is used.

Each code change must stay in the agent's own files, pass the tests and build, drive in three places without new errors or big slowdowns, and be approved by a separate reviewer prompt. The screenshot check must also find nothing broken. The agent then pushes one commit straight to `main`, without a pull request. If `main` moved in the meantime, it rebases and reruns the tests and build first. On a conflict it drops the change and starts the task again from the latest `main`. GitHub still builds every push, and only a passing build is deployed.

Everyone works on `main`, and the repository is the shared memory. Each agent starts from the latest `main`, sees the newest commits, and skips a task that is already in the history. Only failed attempts are remembered on Spark, in `history.json`. After an error, such as a lost connection, a rotation waits a minute and tries again.

Missions, allowed files and task lists are in `agents/roles.json`. Add a line to a `backlog` to give an agent a task.

Agents write and run code in a Docker container with no network, no access to the home folder and no GitHub sign-in. It is built from the system's own programs. systemd's sandbox options do nothing for user services on Spark, so do not rely on them.

```sh
python3 report.py
journalctl --user -u kerala-agents -n 40
systemctl --user start --no-block kerala-agents
touch ~/aswindev/kerala-loop/agents/paused
```

`VISION_MODEL` sets the model that looks at screenshots. molmo3 was tried on 30 December 2026, but its Ollama version needs Apple's MLX and does not run on Spark.

## Coding context and monitoring

The coding model and Pi use 16,384 tokens. Install `agents/Modelfile` as `kerala-coder` on the private Ollama endpoint. The sandbox mounts `agents/pi` read-only. Its settings reserve 5,120 tokens for Pi's native compaction and keep 3,072 recent tokens. The explicit Pi extension also shortens large tool results during a single coding turn, keeps the original instructions and recent tool pairs, and condenses older tool calls into a short activity log. Its 26,000-byte trigger is a size heuristic. The model's context setting is the token limit. The reviewer returns oversized diffs for revision.

On Spark, run `cd ~/aswindev/kerala-loop && python3 stability.py` to see per-phase peaks and boot IDs since the rollout. The timestamp is in `stability-start`. A new boot ID indicates a reboot without establishing its cause. The watts column is the GPU sensor reading. Look for `[auto-compact]` in the agent log after a coding attempt finishes.
