# Convert a binary .glb into an embedded glTF JSON (buffers + images as data URIs).
import json, struct, base64, sys
src, dst = sys.argv[1], sys.argv[2]
b = open(src, 'rb').read()
assert b[:4] == b'glTF'
off = 12; js = None; binchunk = None
while off < len(b):
    ln, typ = struct.unpack('<II', b[off:off+8]); data = b[off+8:off+8+ln]; off += 8 + ln
    if typ == 0x4E4F534A: js = json.loads(data)
    elif typ == 0x004E4942: binchunk = data
# images stored in bufferViews -> data URIs, then drop their views from the buffer is unnecessary; keep buffer intact
for img in js.get('images', []):
    if 'bufferView' in img:
        bv = js['bufferViews'][img['bufferView']]
        raw = binchunk[bv.get('byteOffset', 0): bv.get('byteOffset', 0) + bv['byteLength']]
        img['uri'] = 'data:' + img.get('mimeType', 'image/png') + ';base64,' + base64.b64encode(raw).decode()
        del img['bufferView']; img.pop('mimeType', None)
js['buffers'][0]['uri'] = 'data:application/octet-stream;base64,' + base64.b64encode(binchunk).decode()
json.dump(js, open(dst, 'w'), separators=(',', ':'))
