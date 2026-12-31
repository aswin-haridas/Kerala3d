import time, datetime, subprocess, json, os, sys, urllib.request
from pathlib import Path

def read_extra_temps():
    soc_temps = []
    for p in Path("/sys/class/thermal").glob("thermal_zone*/temp"):
        try:
            soc_temps.append(int(p.read_text().strip()) / 1000.0)
        except Exception:
            pass
    nvme_temps = []
    for h in Path("/sys/class/hwmon").glob("hwmon*"):
        try:
            if (h / "name").read_text().strip() == "nvme":
                for t in h.glob("temp*_input"):
                    nvme_temps.append(int(t.read_text().strip()) / 1000.0)
        except Exception:
            pass
    return (max(soc_temps) if soc_temps else 0.0, max(nvme_temps) if nvme_temps else 0.0)

SOFT_REST_SECONDS = 20
HARD_REST_SECONDS = 300


def decide(gpu_c, soc_c, nvme_c, cooling_note, rested_seconds):
    if gpu_c >= 84 or soc_c >= 96 or nvme_c >= 76:
        return "stop"
    if cooling_note is None:
        return "soft" if gpu_c >= 80 or soc_c >= 92 or nvme_c >= 72 else "run"
    stopped = cooling_note.startswith("Stopped hot")
    needed = HARD_REST_SECONDS if stopped else SOFT_REST_SECONDS
    cool = gpu_c <= (65 if stopped else 68) and soc_c <= 75 and nvme_c <= (65 if stopped else 70)
    return "resume" if cool and rested_seconds >= needed else "rest"


def signal_model(name):
    subprocess.run(["pkill", f"-{name}", "-u", str(os.getuid()), "-f", "^/home/[^ ]*/kerala-loop/runtime/lib/ollama/llama-server "])


def demo():
    assert decide(60, 70, 60, None, 0) == "run"
    assert decide(81, 70, 60, None, 0) == "soft"
    assert decide(60, 93, 60, None, 0) == "soft"
    assert decide(85, 70, 60, None, 0) == "stop"
    assert decide(60, 97, 60, "Cooling", 0) == "stop"
    assert decide(50, 50, 50, "Stopped hot", 4) == "rest"
    assert decide(50, 50, 50, "Stopped hot", 299) == "rest"
    assert decide(50, 50, 50, "Stopped hot", 301) == "resume"
    assert decide(50, 50, 50, "Cooling", 10) == "rest"
    assert decide(50, 50, 50, "Cooling", 61) == "resume"
    assert decide(70, 50, 50, "Cooling", 900) == "rest"


if sys.argv[1:] == ["--demo"]:
    demo()
    sys.exit()

signal_model("CONT")

while True:
    try:
        now = datetime.datetime.now()
        power, temp = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=power.draw,temperature.gpu", "--format=csv,noheader,nounits"],
            text=True, timeout=6
        ).strip().split(", ")
        gpu_c = float(temp)
        soc_c, nvme_c = read_extra_temps()
        mem = {a.split(":")[0]: int(a.split()[1]) for a in Path("/proc/meminfo").read_text().splitlines() if a.startswith(("MemTotal:", "MemAvailable:", "SwapFree:"))}
        used = round((mem["MemTotal"] - mem["MemAvailable"]) / 1048576, 2)
        active = []
        for label, file in [("primary/", "phase"), ("map/", "phase-map"), ("parallel/", "phase-parallel")]:
            current = Path(file).read_text().strip() if Path(file).exists() else "idle"
            if current and current != "idle":
                active.append(label + current)
        phase = "+".join(active) or "idle"
        try:
            models = json.load(urllib.request.urlopen("http://127.0.0.1:11439/api/ps", timeout=1))["models"]
        except Exception:
            models = []
        m = models[0] if models else {}
        file = Path(f"logs/{now.date()}.csv")
        if not file.exists():
            file.write_text("time,phase,watts,gpu_c,used_gib,available_gib,model,ctx,model_gib,boot\n")
        with file.open("a") as f:
            print(now.isoformat(), phase, power, temp, used, round(mem["MemAvailable"] / 1048576, 2), m.get("name", ""), m.get("context_length", 0), round(m.get("size", 0) / 1073741824, 2), Path("/proc/sys/kernel/random/boot_id").read_text().strip(), sep=",", file=f)

        cooling = Path("cooling")
        tag = f"gpu={gpu_c:.1f}C soc={soc_c:.1f}C nvme={nvme_c:.1f}C"
        note = cooling.read_text() if cooling.exists() else None
        rested = time.time() - cooling.stat().st_mtime if note is not None else 0
        action = decide(gpu_c, soc_c, nvme_c, note, rested)
        if action == "stop":
            msg = f"Stopped hot at {tag} {now.isoformat()}"
            print(msg, flush=True)
            cooling.write_text(msg)
            subprocess.run(["systemctl", "--user", "stop", "kerala-agents.timer", "kerala-parallel.timer", "kerala-factory.timer", "kerala-agents", "kerala-parallel", "kerala-factory", "kerala-test", "kerala-model"])
            for pf in ("phase", "phase-map", "phase-parallel"):
                Path(pf).write_text("idle")
        elif action == "soft":
            msg = f"Cooling (model paused) at {tag} {now.isoformat()}"
            print(msg, flush=True)
            cooling.write_text(msg)
            signal_model("STOP")
        elif action == "resume" and not Path("paused").exists():
            print(f"Resumed after cooling at {tag} {now.isoformat()}", flush=True)
            cooling.unlink()
            signal_model("CONT")
            subprocess.run(["systemctl", "--user", "start", "kerala-model", "kerala-factory.timer"])
            if not Path("agents/paused").exists():
                subprocess.run(["systemctl", "--user", "start", "kerala-agents.timer"])
                if not Path("agents-parallel/paused").exists():
                    subprocess.run(["systemctl", "--user", "start", "kerala-parallel.timer"])

        if phase != "idle" and mem["MemAvailable"] < 12 * 1048576:
            Path("paused").write_text("Resource guard " + now.isoformat())
            subprocess.run(["systemctl", "--user", "stop", "kerala-agents.timer", "kerala-parallel.timer", "kerala-factory.timer", "kerala-agents", "kerala-parallel", "kerala-factory", "kerala-test", "kerala-model"])
            for pf in ("phase", "phase-map", "phase-parallel"):
                Path(pf).write_text("idle")
    except Exception as ex:
        print(ex, flush=True)
    time.sleep(2)
