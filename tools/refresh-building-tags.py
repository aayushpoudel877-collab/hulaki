"""Refresh real mapped architectural attributes, without inventing missing data.
Only match existing polygons with a close centroid and similar area. Do not
replace the hand-curated region geometry, roads, or story landmarks."""
import datetime as dt,json,math,pathlib,urllib.request,urllib.parse,sys
ROOT=pathlib.Path("public/data/phewa")
KEYS=("height","building:levels","building:colour","building:material","roof:shape","roof:material","roof:colour","building:use","shop","amenity","tourism")
def geom(p):
    # Exclude repeated closing vertex for centroid. Polygon area for matching.
    if len(p)>3 and p[0]==p[-1]:p=p[:-1]
    if len(p)<3:return None
    x=sum(a for a,b in p)/len(p);z=sum(b for a,b in p)/len(p)
    area=abs(sum(a*d-c*b for (a,b),(c,d) in zip(p,p[1:]+p[:1])))*.5
    return x,z,area
def main():
    meta=json.loads((ROOT/"meta.json").read_text());lat,lon=meta["lat"],meta["lon"]
    dx=111320*math.cos(math.radians(lat));dy=110574;half=meta["near"]/2
    bbox=f"{lat-half/dy},{lon-half/dx},{lat+half/dy},{lon+half/dx}"
    query="[out:json][timeout:35];("+''.join(f'way["building"]["{key}"]({bbox});' for key in KEYS)+");out geom;"
    req=urllib.request.Request("https://overpass-api.de/api/interpreter",data=urllib.parse.urlencode({"data":query}).encode(),headers={"User-Agent":"Hulaki-open-atlas/1.0","Content-Type":"application/x-www-form-urlencoded"})
    with urllib.request.urlopen(req,timeout=45) as r: data=json.load(r)
    if data.get("remark") or not data.get("elements"):raise RuntimeError("Incomplete Overpass response")
    existing=json.loads((ROOT/"osm.json").read_text())
    grid={}
    for w in existing["ways"]:
        if not w.get("c") or not w.get("t",{}).get("building"):continue
        g=geom(list(zip(w["p"][::2],w["p"][1::2])))
        if g and g[2]>5:grid.setdefault((math.floor(g[0]/12),math.floor(g[1]/12)),[]).append((g,w))
    enriched=0;changes=0;seen=set()
    for el in data["elements"]:
        if el.get("type")!="way" or not el.get("geometry"):continue
        p=[((q["lon"]-lon)*dx,(lat-q["lat"])*dy) for q in el["geometry"]]
        g=geom(p)
        if not g or g[2]<5:continue
        x,z,A=g;ix,iz=math.floor(x/12),math.floor(z/12);best=None;score=6
        for i in (-1,0,1):
            for j in (-1,0,1):
                for (a,b,B),w in grid.get((ix+i,iz+j),[]):
                    d=math.hypot(a-x,b-z)
                    if d<score and .72<A/B<1.39:score=d;best=w
        if best is None or id(best) in seen:continue
        seen.add(id(best));attrs={k:str(el["tags"][k])[:100] for k in KEYS if k in el.get("tags",{})}
        if attrs:
            enriched+=1
            for k,v in attrs.items():
                if best["t"].get(k)!=v:best["t"][k]=v;changes+=1
    if enriched<10:raise RuntimeError("Too few validated matching footprints")
    path=ROOT/"osm.json";tmp=ROOT/"osm.tmp.json";tmp.write_text(json.dumps(existing,separators=(",",":")));tmp.replace(path)
    manifest={"available":True,"source":"OpenStreetMap contributors, ODbL via Overpass","snapshot":data.get("osm3s",{}).get("timestamp_osm_base"),"retrieved":dt.datetime.now(dt.timezone.utc).isoformat(),"matched":enriched,"changed_tags":changes}
    (ROOT/"building-refresh.json").write_text(json.dumps(manifest,indent=2))
    print("Validated building metadata:",manifest)
if __name__=="__main__":
    try:main()
    except Exception as ex:
        print("OpenStreetMap metadata refresh unavailable; using original:",type(ex).__name__,str(ex)[:250]);sys.exit(1)
