import time,datetime,subprocess,json,urllib.request
from pathlib import Path
while True:
    try:
        now=datetime.datetime.now()
        power,temp=subprocess.check_output(['nvidia-smi','--query-gpu=power.draw,temperature.gpu','--format=csv,noheader,nounits'],text=True,timeout=6).strip().split(', ')
        mem={a.split(':')[0]:int(a.split()[1]) for a in Path('/proc/meminfo').read_text().splitlines() if a.startswith(('MemTotal:','MemAvailable:','SwapFree:'))}
        used=round((mem['MemTotal']-mem['MemAvailable'])/1048576,2)
        active = []
        for label, file in [('primary/', 'phase'), ('map/', 'phase-map'), ('parallel/', 'phase-parallel')]:
            current = Path(file).read_text().strip() if Path(file).exists() else 'idle'
            if current and current != 'idle':
                active.append(label + current)
        phase = '+'.join(active) or 'idle'
        try: models=json.load(urllib.request.urlopen('http://127.0.0.1:11439/api/ps',timeout=1))['models']
        except Exception: models=[]
        m=models[0] if models else {}
        file=Path(f'logs/{now.date()}.csv')
        if not file.exists(): file.write_text('time,phase,watts,gpu_c,used_gib,available_gib,model,ctx,model_gib,boot\n')
        with file.open('a') as f:
            print(now.isoformat(),phase,power,temp,used,round(mem['MemAvailable']/1048576,2),m.get('name',''),m.get('context_length',0),round(m.get('size',0)/1073741824,2),Path('/proc/sys/kernel/random/boot_id').read_text().strip(),sep=',',file=f)
        if phase!='idle' and (float(temp)>=87 or mem['MemAvailable']<12*1048576):
            Path('paused').write_text('Resource guard '+now.isoformat())
            subprocess.run(['systemctl','--user','stop','kerala-agents','kerala-parallel','kerala-factory','kerala-test','kerala-model'])
            Path('phase').write_text('idle')
    except Exception as ex: print(ex,flush=True)
    time.sleep(2)
