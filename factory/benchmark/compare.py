from pathlib import Path
import fcntl, datetime, json, math, os, shutil, subprocess as sp, time, urllib.request, threading, csv

root=Path(__file__).resolve().parent
os.chdir(root)
model='kerala-coder:latest'
tasks={
 'tiles':('src/world/tiles.js','Extend tileNeighbours(key, radius=1) to return every key in a square of integer radius >=0, excluding the center. Preserve x-outer, z-inner ascending order, default output and negative coordinates. Radius zero returns [].'),
 'light':('src/environment/daylight.js','Make daylight(weather) handle any finite hour, wrapping modulo 24 before interpolation. Hours 24 and 0 must give identical results. Preserve normal behavior and never mutate the input.'),
 'audio':('src/sound/traffic.js','Protect dopplerRate against extreme vehicle velocities. Floor its denominator at 1 before division, clamp the returned playback rate to [0.5,2], and preserve existing normal-speed results.')}
def log(*args):print(datetime.datetime.now().isoformat(timespec='seconds'),*args,flush=True)
def measure():
    watts,temp=map(float,sp.check_output(['nvidia-smi','--query-gpu=power.draw,temperature.gpu','--format=csv,noheader,nounits'],text=True,timeout=5).split(','))
    mem={a.split(':')[0]:int(a.split()[1])/1048576 for a in Path('/proc/meminfo').read_text().splitlines() if a.startswith(('MemTotal:','MemAvailable:'))}
    zones=[float(f.read_text())/1000 for f in Path('/sys/class/thermal').glob('thermal_zone*/temp')]
    models=json.load(urllib.request.urlopen('http://127.0.0.1:11439/api/ps',timeout=3))['models']
    return [time.monotonic(),watts,temp,mem['MemTotal']-mem['MemAvailable'],max(zones),models[0]['context_length'] if models else 0]
def monitor():
    while not stop.is_set():
        t,w,c,m,z,ctx=measure()
        rows.append((t-start,stage,w,c,m,z,ctx))
        if c>=87 or m>109 or ctx>16384 or (root.parent/'paused').exists():
            log('resource guard',rows[-1])
            guard.set()
            sp.run(['docker','rm','-f','kerala-comparison'],capture_output=True)
            return
        stop.wait(0.95)
def execute(name,cmd,timeout):
    global stage
    stage=name
    since=time.monotonic()
    with (out/(name+'.log')).open('w') as file:
        try:
            p=sp.run(['./container.sh',str(work),*cmd],stdout=file,stderr=sp.STDOUT,timeout=timeout)
            status=p.returncode
        except sp.TimeoutExpired:
            sp.run(['docker','rm','-f','kerala-comparison'],capture_output=True)
            status=124
    elapsed[name]=round(time.monotonic()-since,2)
    if guard.is_set():raise RuntimeError('Resource limit')
    return status
def hermes(prompt,tools):
    return ['hermes','chat','-Q','--provider','custom','-m',model,'--reasoning','low','-t',tools,'--max-turns','9' if tools=='file' else '1','-q',prompt]
def run(task,mode,rep):
    global stage,rows,start,stop,guard,out,work,elapsed
    ident=f'{rep}-{task}-{mode}'
    out=root/'runs'/ident
    if (out/'result.json').exists():return
    work=out/'work'
    out.mkdir(exist_ok=True)
    if work.exists():shutil.rmtree(work)
    shutil.copytree('base',work)
    path,description=tasks[task]
    if not (work/path).is_file():
        path='src/'+Path(path).name
    prompt=f'Kerala3D task. Modify only {path} using file tools. {description} Make the smallest patch, keep all other code intact. Do not add tests or run commands. External tests follow. End with one short sentence.'
    for _ in range(30):
        if measure()[2]<=57: break
        time.sleep(2)
    log('start',ident)
    rows=[];elapsed={};stop=threading.Event();guard=threading.Event();stage='start'
    start=time.monotonic()
    thread=threading.Thread(target=monitor,daemon=True)
    thread.start()
    try:
        if mode=='hermes':
            status=execute('hermes',hermes(prompt,'file'),240)
        else:
            status=execute('plan',hermes(f'Plan a small JavaScript edit to {path}: {description} No tools. Return a plan only in at most 55 words.','none'),90)
            plan=(out/'plan.log').read_text().strip().splitlines()
            plan=' '.join(s for s in plan if not s.startswith(('session_id:', 'Warning:', '20','⚠')))[:800]
            if not status:
                status=execute('pi',['pi','--offline','-ne','-e','/config/compact.mjs','-ns','-nc','--no-session','--tools','read,edit,write','--provider','spark','--model',model,'--thinking','low','-p',prompt+'\nHermes plan: '+plan],max(1,240-elapsed['plan']))
        seconds=time.monotonic()-start
    finally:
        stop.set();thread.join()
        with (out/'samples.csv').open('w') as file:
            writer=csv.writer(file)
            writer.writerow(['seconds','stage','gpu_w','gpu_c','used_gib','max_acpi_c','context'])
            writer.writerows(rows)
    assert rows and not guard.is_set() and len(rows)>seconds/2
    files=lambda d:{str(f.relative_to(d)):f.read_bytes() for f in d.rglob('*') if f.is_file() and not f.is_symlink()}
    original,edited=files(root/'base'),files(work)
    changed=[k for k in sorted(original.keys()|edited.keys()) if original.get(k)!=edited.get(k)]
    allowed=changed==[path] and not any(p.is_symlink() for p in work.rglob('*'))
    acceptance=regression=-1
    if allowed:
        shutil.copy('accept.test.js',work/'check.js')
        acceptance=execute('acceptance',['node','check.js',task],30)
        regression=execute('regression',['node','--test'],30)
    energy=sum((b[0]-a[0])*(a[2]+b[2])/2 for a,b in zip(rows,rows[1:]))+rows[0][0]*rows[0][2]+(seconds-rows[-1][0])*rows[-1][2]
    result=dict(run=ident,task=task,mode=mode,passed=(status==acceptance==regression==0),exit=status,changes=changed,acceptance=acceptance,regression=regression,seconds=round(seconds,2),avg_w=round(energy/seconds,2),peak_w=max(r[2] for r in rows),wh=round(energy/3600,3),start_c=rows[0][3],peak_c=max(r[3] for r in rows),peak_gib=round(max(r[4] for r in rows),2),context=max(r[6] for r in rows),stages=elapsed)
    (out/'result.json').write_text(json.dumps(result,indent=2))
    log(result)
if __name__=='__main__':
    legacy=(root.parent/'worker.lock').open('a')
    fcntl.flock(legacy,fcntl.LOCK_EX)
    if (root.parent/'paused').exists():raise RuntimeError('Factory paused')
    body=json.dumps(dict(model=model,prompt='Say ready',stream=False,keep_alive='20m',options=dict(num_ctx=16384,num_predict=64))).encode()
    json.load(urllib.request.urlopen('http://127.0.0.1:11439/api/generate',body,timeout=180))
    socket=root/'socket/ollama.sock'
    socket.unlink(missing_ok=True)
    bridge=sp.Popen(['socat',f'UNIX-LISTEN:{socket},fork,mode=600','TCP:127.0.0.1:11439'])
    try:
        for rep in [1,2]:
            for i,task in enumerate(tasks):
                modes=['hermes','pair']
                if (rep+i)%2==0:modes.reverse()
                for mode in modes:
                    if (root.parent/'paused').exists():raise RuntimeError('Factory paused')
                    run(task,mode,rep)
    finally:
        bridge.terminate();bridge.wait()
