"""Bake CC0 Poly Haven road maps into a static release; no runtime API calls.
Fallback to built-in shader if provider is temporarily unavailable.
"""
import hashlib, json, pathlib, urllib.request
ROOT=pathlib.Path("public/data/city")
ROOT.mkdir(parents=True,exist_ok=True)
UA="Hulaki/1.0 (https://github.com/aayushpoudel877-collab/hulaki; original browser game)"
def get(url,limit=9_000_000):
    if not url.startswith("https://"): raise ValueError("HTTPS required")
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":UA}),timeout=25) as r:
        data=r.read(limit+1)
    if len(data)>limit: raise ValueError("Texture exceeds size limit")
    return data
manifest={"asphalt":False,"source":"Poly Haven / Asphalt 01 / CC0"}
try:
    info=json.loads(get("https://api.polyhaven.com/files/asphalt_01",2_000_000))
    files={}
    for key,name in [("diff","asphalt-color.jpg"),("nor_gl","asphalt-normal.jpg"),("rough","asphalt-roughness.jpg")]:
        obj=info[key]["1k"]["jpg"]
        blob=get(obj["url"])
        if obj.get("md5") and hashlib.md5(blob).hexdigest()!=obj["md5"]: raise ValueError("checksum mismatch")
        if blob[:2]!=b"\xff\xd8": raise ValueError("Invalid JPG")
        files[name]=blob
    for name,blob in files.items(): (ROOT/name).write_bytes(blob)
    manifest["asphalt"]=True
    print("Baked 1K diffuse, OpenGL normal, roughness maps from Poly Haven.")
except Exception as error:
    print("Optional city texture bake unavailable; using built-in material:",str(error))
(ROOT/"manifest.json").write_text(json.dumps(manifest))
