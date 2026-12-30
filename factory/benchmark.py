from pathlib import Path
import os,time,subprocess
from vision import review
os.environ.update(HERMES_HOME=os.path.abspath('hermes'),PI_CODING_AGENT_DIR=os.path.abspath('pi'),PI_TELEMETRY='0')
model='muse-glimmer-1.5:latest'
def phase(name):
    if Path('paused').exists():raise RuntimeError('Paused')
    Path('phase').write_text(name)
    print(name,time.ctime(),flush=True)
def ask(*args):
    r=subprocess.run(args,text=True,capture_output=True,timeout=480)
    print(r.stderr[-600:],r.stdout[-1000:],flush=True)
    r.check_returncode()
    return r.stdout.strip()
try:
    phase('test-pi')
    code=ask('pi','--offline','-ne','-ns','-nc','--no-session','--no-tools','--provider','spark','--model',model,'--thinking','low','-p','Return only JavaScript defining function tileKey(x,z) returning a string of the floor of x/260, underscore, floor of z/260. Negative coordinates must work. No markdown.')
    # Treat model code as text. Never execute model-generated JavaScript.
    phase('test-hermes')
    plan=ask('hermes','chat','-Q','--provider','custom','-m',model,'-t','none','--reasoning','low','--max-turns','1','-q','Kerala3D uses square 260 meter tiles indexed by floor(x/260) and floor(z/260). Which tile contains x=-160.5 and z=-132.7? Return the key i_j first, then one sentence proposing a Kerala storefront detail. No tools.')
    if '-1_-1' not in plan or 'floor' not in code: raise RuntimeError('Check agent answers')
    phase('test-vision')
    print(review('-1_-1'))
finally: Path('phase').write_text('idle')
