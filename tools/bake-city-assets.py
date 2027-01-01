"""Prepare static, legally redistributable city assets. No third-party runtime calls."""
import hashlib,json,pathlib,struct,urllib.request,time
ROOT=pathlib.Path("public/data/city")
ROOT.mkdir(parents=True,exist_ok=True)
UA="Hulaki/1.0 (https://github.com/aayushpoudel877-collab/hulaki; original browser game)"
def get(url,limit=20_000_000):
    if not url.startswith("https://"): raise ValueError("HTTPS required")
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":UA,"Accept":"*/*"}),timeout=20) as r: data=r.read(limit+1)
    if len(data)>limit: raise ValueError("Asset exceeds size limit")
    return data
manifest={"asphalt":False,"pavement":False,"heroCar":False,"source":"Poly Haven / Asphalt 01 and Concrete Pavement / CC0"}
# Pinned CC BY 4.0 model. Its wheel nodes are inspected before the game can use it.
url="https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/6927e3f720516e33929f0361d564a2c075f4b3d2/Models/CarConcept/glTF-Binary/CarConcept.glb"
try:
    blob=get(url)
    assert blob[:4]==b'glTF' and struct.unpack_from('<I',blob,8)[0]==len(blob)
    length,chunk=struct.unpack_from('<II',blob,12)
    assert chunk==0x4E4F534A
    doc=json.loads(blob[20:20+length])
    names={n.get("name") for n in doc["nodes"]}
    assert {"WheelFrontL","WheelFrontR","WheelRearL","WheelRearR"}<=names
    (ROOT/"hero-car.glb").write_bytes(blob)
    manifest["heroCar"]=True
    manifest["heroCarSha256"]=hashlib.sha256(blob).hexdigest()
    print("Verified detailed touring car:",len(blob),"bytes")
except Exception as error:
    print("Detailed vehicle download unavailable:",str(error))
    # Do not silently publish another procedural-car build.
    raise
def texture(asset,prefix):
    files={}
    for key,name in [("diff","color"),("nor_gl","normal"),("rough","roughness")]:
        # Direct CDN path avoids changing API response shape.
        direct=f"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/{asset}/{asset}_{key}_1k.jpg"
        try: blob=get(direct,9_000_000)
        except Exception:
            info=json.loads(get("https://api.polyhaven.com/files/"+asset,2_000_000))
            obj=info[key]["1k"]["jpg"];blob=get(obj["url"],9_000_000)
            if obj.get("md5") and hashlib.md5(blob).hexdigest()!=obj["md5"]: raise ValueError("checksum mismatch")
        if blob[:2]!=b"\xff\xd8": raise ValueError("Invalid JPG")
        files[f"{prefix}-{name}.jpg"]=blob
    for name,blob in files.items(): (ROOT/name).write_bytes(blob)
    print("Baked 1K PBR:",asset)
for asset,prefix in [("asphalt_01","asphalt"),("concrete_pavement","pavement")]:
    try:
        texture(asset,prefix);manifest[prefix]=True
    except Exception as error:
        print("Optional texture unavailable:",prefix,str(error))
(ROOT/"manifest.json").write_text(json.dumps(manifest))
(ROOT/"ASSET-CREDITS.txt").write_text("""Hulaki third-party assets
Car Concept by Eric Chadwick / Darmstadt Graphics Group GmbH, 2024 — CC BY 4.0
https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept
https://creativecommons.org/licenses/by/4.0/
Modified at runtime: wheel pivots and steering, paint, glazing, and plate material.
Poly Haven Asphalt 01 and Concrete Pavement — CC0
https://polyhaven.com/a/asphalt_01
https://polyhaven.com/a/concrete_pavement
https://creativecommons.org/publicdomain/zero/1.0/
""")
