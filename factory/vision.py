import base64
import json
import os
import sys
import urllib.request
from pathlib import Path

MODEL = os.environ.get('VISION_MODEL', 'muse-glimmer-1.5:latest')
LOGS = Path(__file__).resolve().parent / 'logs'
BUILDING = 'Inspect this isolated 3D building render. Ignore missing surroundings and ground. Report visible awning color, furniture or plants, and any obvious clipping. Do not invent hidden details. Two short sentences.'
AREA = 'Inspect this simple low-detail 3D game view of a Kerala neighbourhood. Buildings are plain boxes with window bands and the palms are simple. Judge only the colors and palms. Start with PROBLEM if wall or roof colors are garish or unreadable, or palms hide the road, otherwise start with OK. Then one short sentence saying why.'


def review(key, area=False):
    name = f'area-{key}' if area else key
    image = base64.b64encode((LOGS / f'{name}.png').read_bytes()).decode()
    body = dict(
        model=MODEL,
        messages=[dict(role='user', content=AREA if area else BUILDING, images=[image])],
        stream=False,
        think='low',
        options=dict(num_ctx=16384, num_predict=768),
    )
    request = urllib.request.Request('http://127.0.0.1:11439/api/chat', data=json.dumps(body).encode(), headers={'Content-Type': 'application/json'})
    text = json.load(urllib.request.urlopen(request, timeout=240))['message']['content'].strip()
    if not text:
        raise ValueError('Missing visual report')
    (LOGS / f'{name}.txt').write_text(text)
    return text


if __name__ == '__main__':
    print(review(sys.argv[1], sys.argv[2:] == ['area']))
