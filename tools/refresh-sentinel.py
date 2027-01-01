"""Create a dated, redistributable Sentinel-2 atlas overlay from the open archive.
No Google content, keys or browser scraping. Keep the previous atlas if any
network, cloud mask, coverage or validation check fails.
"""
import datetime as dt, json, math, os, pathlib, sys, urllib.request, urllib.parse

ROOT=pathlib.Path("public/data/phewa")
API="https://earth-search.aws.element84.com/v1/search"
def request_json(url, payload=None):
    req=urllib.request.Request(url,data=json.dumps(payload).encode() if payload else None,headers={"Content-Type":"application/json","User-Agent":"Hulaki-open-atlas/1.0"})
    with urllib.request.urlopen(req,timeout=20) as response:
        return json.load(response)
def source_url(href):
    p=urllib.parse.urlsplit(href)
    if p.scheme=="s3": href=f"https://{p.netloc}.s3.amazonaws.com{p.path}";p=urllib.parse.urlsplit(href)
    if p.scheme!="https" or not (p.hostname or "").endswith(".amazonaws.com"):
        raise ValueError("Unexpected asset host")
    return href
def main():
    import numpy as np
    import rasterio
    from rasterio.vrt import WarpedVRT
    from rasterio.transform import from_bounds
    from rasterio.enums import Resampling
    from PIL import Image
    meta=json.loads((ROOT/"meta.json").read_text())
    lon,lat=meta["lon"],meta["lat"]; half=meta["near"]/2
    dx=half/(111320*math.cos(math.radians(lat)));dy=half/110574
    bbox=[lon-dx,lat-dy,lon+dx,lat+dy]
    now=dt.datetime.now(dt.timezone.utc);start=now-dt.timedelta(days=90)
    body={"collections":["sentinel-2-l2a"],"bbox":bbox,"datetime":f"{start.isoformat().replace('+00:00','Z')}/{now.isoformat().replace('+00:00','Z')}","query":{"eo:cloud_cover":{"lt":20}},"sortby":[{"field":"properties.datetime","direction":"desc"}],"limit":30}
    items=request_json(API,body).get("features",[])
    N=768; transform=from_bounds(*bbox,N,N)
    def read(asset,kind):
        with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif,.TIF",GDAL_HTTP_TIMEOUT="15",GDAL_HTTP_MAX_RETRY="1"):
            with rasterio.open(source_url(asset["href"])) as src:
                with WarpedVRT(src,crs="EPSG:4326",transform=transform,width=N,height=N,resampling=kind) as vrt:
                    return vrt.read(masked=True)
    for item in items[:10]:
        a=item.get("assets",{});b=item.get("bbox",[])
        if len(b)!=4 or b[0]>bbox[0] or b[1]>bbox[1] or b[2]<bbox[2] or b[3]<bbox[3] or "visual" not in a or "scl" not in a:continue
        try:
            scl=read(a["scl"],Resampling.nearest)[0]
            bad=np.ma.getmaskarray(scl)|np.isin(scl.filled(0),[0,1,3,8,9,10])
            if float(bad.mean())>.08:continue
            rgb=read(a["visual"],Resampling.bilinear)[:3]
            if rgb.shape!=(3,N,N) or np.ma.getmaskarray(rgb).mean()>.01:continue
            arr=np.moveaxis(rgb.filled(0).astype(np.uint8),0,2)
            img=Image.fromarray(arr,"RGB")
            tmp=ROOT/"sentinel-latest.tmp.webp";img.save(tmp,"WEBP",quality=91)
            manifest={"available":True,"source":"Copernicus Sentinel-2 L2A (modified imagery), Earth Search","scene":item["id"],"acquired":item["properties"]["datetime"],"local_cloud_fraction":round(float(bad.mean()),4),"ground_resolution_m":10,"image":"sentinel-latest.webp","bounds":bbox,"retrieved":now.isoformat()}
            os.replace(tmp,ROOT/"sentinel-latest.webp")
            (ROOT/"sentinel-latest.json").write_text(json.dumps(manifest,indent=2))
            print("Atlas updated:",manifest["acquired"],manifest["scene"]);return
        except Exception as ex:
            print("Skipping candidate:",type(ex).__name__,str(ex)[:180])
    raise RuntimeError("No recent scene passed coverage and local cloud-mask checks")
if __name__=="__main__":
    try:main()
    except Exception as ex:
        print("Satellite refresh unavailable; retaining bundled terrain:",type(ex).__name__,str(ex)[:250])
        sys.exit(1)
