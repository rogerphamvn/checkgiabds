#!/usr/bin/env python3
"""Tải RANH THỬA ĐẤT toàn quốc từ vector tile z16 (ranhthua_tq).

Mỗi thửa trả về: diện tích (m²), toạ độ tâm, polygon thật, phường/tỉnh.
Không cần đăng nhập, không rate-limit theo thửa (chỉ tải tile).

  python3 harvest_parcels.py --province "Hồ Chí Minh" --out data_parcels
  python3 harvest_parcels.py --bbox 107.75,11.50,107.86,11.58 --out data_parcels/test
"""
import argparse, asyncio, gzip, json, math, sys, time
from pathlib import Path

import aiohttp
import mapbox_vector_tile
from shapely.geometry import shape, Point, Polygon
from shapely.strtree import STRtree

TILE = "https://mapv3.meeymap.com/data/HT_TOANQUOC/{z}/{x}/{y}.pbf"
Z = 16
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"


def lonlat2tile(lon, lat, z=Z):
    n = 2 ** z
    x = int((lon + 180.0) / 360.0 * n)
    y = int((1.0 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2.0 * n)
    return x, y


def tile2lon(x, z=Z):
    return x / (2 ** z) * 360.0 - 180.0


def tile2lat(y, z=Z):
    n = math.pi - 2.0 * math.pi * y / (2 ** z)
    return math.degrees(math.atan(math.sinh(n)))


def tile_bounds(x, y, z=Z):
    return (tile2lon(x, z), tile2lat(y + 1, z), tile2lon(x + 1, z), tile2lat(y, z))


def geom_to_lonlat(coords, x, y, extent, z=Z):
    """chuyển toạ độ trong tile (0..extent) sang lng/lat"""
    n = 2 ** z * extent
    out_o = []
    for ring in coords:
        r = []
        for px, py in ring:
            gx = x * extent + px
            gy = y * extent + py
            lon = gx / n * 360.0 - 180.0
            lat = math.degrees(math.atan(math.sinh(math.pi - 2.0 * math.pi * gy / n)))
            r.append([round(lon, 7), round(lat, 7)])
        out_o.append(r)
    return out_o


async def fetch(session, x, y, sem, stat):
    url = TILE.format(z=Z, x=x, y=y)
    async with sem:
        for attempt in range(5):
            try:
                async with session.get(url, timeout=aiohttp.ClientTimeout(total=25)) as r:
                    if r.status == 404:
                        stat["empty"] += 1
                        return x, y, None
                    if r.status != 200:
                        await asyncio.sleep(2 + attempt*2)
                        continue
                    b = await r.read()
                    if b[:2] == b"\x1f\x8b":
                        b = gzip.decompress(b)
                    stat["ok"] += 1
                    return x, y, b
            except Exception:
                await asyncio.sleep(2 + attempt*2)
        stat["fail"] += 1
        return x, y, None


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--province", default=None)
    ap.add_argument("--bbox", default=None, help="lng_min,lat_min,lng_max,lat_max")
    ap.add_argument("--wards", default="wardgeo/wards_boundary.geojson")
    ap.add_argument("--out", default="data_parcels")
    ap.add_argument("--workers", type=int, default=24)
    a = ap.parse_args()

    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    done_f = out / "tiles_done.jsonl"
    parc_f = out / "parcels.jsonl"

    # --- khu vực + ranh giới phường để gán tên
    wards = []
    wp = Path(a.wards)
    if wp.exists():
        g = json.loads(wp.read_text(encoding="utf8"))
        for f in g["features"]:
            pr = f.get("properties") or {}
            if a.province and pr.get("province") != a.province:
                continue
            try:
                wards.append((shape(f["geometry"]), pr))
            except Exception:
                pass
    tree = STRtree([w[0] for w in wards]) if wards else None

    if a.bbox:
        lng0, lat0, lng1, lat1 = [float(v) for v in a.bbox.split(",")]
    else:
        if not wards:
            sys.exit("khong co ranh gioi phuong cho tinh nay")
        b = [w[0].bounds for w in wards]
        lng0 = min(x[0] for x in b); lat0 = min(x[1] for x in b)
        lng1 = max(x[2] for x in b); lat1 = max(x[3] for x in b)

    x0, y0 = lonlat2tile(lng0, lat1)
    x1, y1 = lonlat2tile(lng1, lat0)
    tiles = [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]

    done = set()
    if done_f.exists():
        for line in done_f.read_text(encoding="utf8").splitlines():
            try:
                d = json.loads(line); done.add((d["x"], d["y"]))
            except Exception:
                pass
    todo = [t for t in tiles if t not in done]
    print(f"{a.province or a.bbox}: {len(tiles)} tile, da co {len(done)}, con {len(todo)}", flush=True)
    if not todo:
        print("DONE nothing to do")
        return

    stat = {"ok": 0, "empty": 0, "fail": 0, "parcels": 0}
    t0 = time.time()
    sem = asyncio.Semaphore(a.workers)
    lock = asyncio.Lock()
    f_p = open(parc_f, "a", encoding="utf8")
    f_d = open(done_f, "a", encoding="utf8")

    async with aiohttp.ClientSession(headers={"User-Agent": UA}) as sess:
        async def work(x, y):
            rx, ry, body = await fetch(sess, x, y, sem, stat)
            rows = []
            n = 0
            if body:
                try:
                    m = mapbox_vector_tile.decode(body)
                except Exception:
                    m = {}
                for name, layer in m.items():
                    extent = layer.get("extent", 4096)
                    for ft in layer["features"]:
                        pr = ft["properties"]
                        lat = pr.get("lat_cen"); lng = pr.get("long_cen")
                        if lat is None or lng is None:
                            continue
                        wname = None; pname = a.province
                        if tree is not None:
                            try:
                                idx = tree.nearest(Point(lng, lat))
                                if tree.geometries[idx].contains(Point(lng, lat)):
                                    wname = wards[idx][1].get("ward_name")
                                    pname = wards[idx][1].get("province")
                            except Exception:
                                pass
                        g = ft["geometry"]
                        poly = None
                        if g["type"] == "Polygon":
                            poly = geom_to_lonlat(g["coordinates"], x, y, extent)
                        elif g["type"] == "MultiPolygon":
                            poly = [geom_to_lonlat(p, x, y, extent) for p in g["coordinates"]]
                        rows.append({"lat": round(lat, 7), "lng": round(lng, 7),
                                     "area_m2": round(float(pr.get("Shape_Area") or 0), 1),
                                     "in_qhxd": pr.get("inQHXD"),
                                     "ward": wname, "province": pname,
                                     "tile": f"{Z}/{x}/{y}", "poly": poly})
                        n += 1
            async with lock:
                for r in rows:
                    try:
                        f_p.write(json.dumps(r, ensure_ascii=False) + "\n")
                    except Exception:
                        pass
                stat["parcels"] += n
                f_d.write(json.dumps({"x": x, "y": y, "n": n}) + "\n")
                done.add((x, y))
                if len(done) % 200 == 0:
                    f_p.flush(); f_d.flush()
                    el = time.time() - t0
                    print(f"tiles {len(done)}/{len(tiles)} | thua {stat['parcels']} | "
                          f"ok {stat['ok']} empty {stat['empty']} fail {stat['fail']} | {el:.0f}s", flush=True)

        await asyncio.gather(*[work(x, y) for x, y in todo])

    f_p.close(); f_d.close()
    print("DONE", json.dumps(stat, ensure_ascii=False), f"{time.time()-t0:.0f}s", flush=True)


if __name__ == "__main__":
    asyncio.run(main())
