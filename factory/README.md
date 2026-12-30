# Kerala3D Spark worker

On Spark the private workspace lives under `~/kerala-loop`. `map` is a clone of the GitHub repository on the local branch `autonomous/map`, and only `publish.py` sends its work to GitHub. Before each run the worker moves `map` to the latest `main` and keeps finished designs that are not merged yet. `map-snapshot` is the workspace used before 30 December 2026.

Each run does this:

1. **Fix:** runs `scripts/kerala/audit.mjs`, which only does work when the map data or the audit version changes. It lists buildings that block roads or repeat, and walls right beside narrow roads, in `public/kerala/fixes.json`.
2. **Detail:** designs one item, taking turns between a 260 m tile around Kochi and Aluva (`src/shopfronts.json`) and a 4 km area anywhere in Kerala (`public/kerala/styles.json`), most built-up areas first.

To make Spark fix another kind of problem, add the rule to `audit.mjs` and raise `AUDIT_VERSION`. The worker does not write or change game code.

The private Ollama user service listens on 127.0.0.1 port 11439. One request runs at a time. Hermes proposes a design, Pi writes scene data, and the worker checks the schema, runs Node tests, builds with Vite and renders a representative building through Playwright and SwiftShader. Muse's visual notes are advisory. The browser test detects blank frames, not all placement errors. The preview uses simplified materials. No model-produced shell commands run.

## Operations on Spark

```sh
cd ~/kerala-loop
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

The monitor records GPU sensor watts, GPU temperature, unified memory use, loaded model and boot ID in daily CSV files. It pauses the worker on a sampled GPU temperature of at least 87 °C or under 12 GiB available memory. These are operational choices. A file named `paused` also blocks work after five consecutive failed attempts. Inspect the logs, Git status and any partial edits before removing that file. Each tile or area gets three attempts. To retry one, remove its entry from errors.json. After resource shutdown restart kerala-model.service before resuming.

`queue.mjs` and `areas.mjs` build the two queues, which are rebuilt whenever `main` changes. The worker never merges to main.

## Pull requests

`kerala-publish.timer` runs `publish.py` two minutes after each run ends. It copies fixes and finished designs from `map` into its own clone in `publish`, one commit each, runs the tests and pushes to `spark/streetscapes`. It adds to the open pull request, or opens a new one after the last was merged. Values already in the repository win, so edits made on GitHub are kept.

It needs one GitHub sign-in, kept in `~/kerala-loop/gh` and used only by this service. Use a fine-grained token for this repository with Contents and Pull requests set to read and write.

```sh
GH_CONFIG_DIR=~/kerala-loop/gh gh auth login --hostname github.com --git-protocol https
journalctl --user -u kerala-publish -n 20
touch ~/kerala-loop/publish-paused
```

The last command pauses publishing. Remove that file to resume.

Spark merges its own design and map-fix pull request once the build passes, at most once an hour. For an agent's code pull request it turns on GitHub's auto-merge, so GitHub merges it once the required `build` check passes. One with a screenshot concern waits for a person. `touch ~/kerala-loop/auto-merge-paused` stops both. Pull requests that already have auto-merge on must be turned off on GitHub.

## Agents

`kerala-agents.timer` gives one agent a turn 15 minutes after the last turn ended. Agents share one lock with the map worker, because Spark runs one model at a time.

| Agent | What it does |
|---|---|
| tester | Drives in five places, records errors, speed and how far the car moved, and looks at screenshots. Notes problems in `agents/bugs.json`. |
| fixer | Fixes the oldest noted bug. Bugs seen only in screenshots must be seen twice first. |
| automobiles | Vehicle models, driving and tests |
| infrastructure | Procedural building variety and detail |
| roads | Road elevation, detail and events |
| profiler | Fewer draw calls, triangles or less script time, proven by measurement |

Each code change must stay in the agent's own files, pass the tests and build, drive in three places without new errors or big slowdowns, and be approved by a separate reviewer prompt. It then becomes a pull request on `spark/<agent>`, which GitHub merges once the build passes. An agent waits while its pull request is open. Close a pull request to reject the idea; it is not tried again.

Missions, allowed files and task lists are in `agents/roles.json`. Add a line to a `backlog` to give an agent a task.

Agents write and run code in a Docker container with no network, no access to the home folder and no GitHub sign-in. It is built from the system's own programs. systemd's sandbox options do nothing for user services on Spark, so do not rely on them.

```sh
python3 report.py
journalctl --user -u kerala-agents -n 40
systemctl --user start --no-block kerala-agents
touch ~/kerala-loop/agents/paused
```

`VISION_MODEL` sets the model that looks at screenshots. molmo3 was tried on 30 December 2026, but its Ollama version needs Apple's MLX and does not run on Spark.
