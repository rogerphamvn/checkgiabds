#!/usr/bin/env python3
"""Cào RANH THỬA ĐẤT toàn quốc từ vector tile z16 (MeeyMap ranhthua_tq).

Đặc điểm:
- Dùng danh sách tile đất liền (geo/vn_tiles_z16.json) -> 982k tile.
- Chống trùng: chỉ nhận thửa có TÂM nằm trong tile hiện tại (mỗi thửa đúng 1 lần).
- Chia shard nhiều tiến trình, mỗi tiến trình ghi csv.gz riêng + tile_done riêng.
- Resume: đọc tile_done đã có, bỏ qua.
- Tự hạ tốc khi bị chặn (429/403/503), tự chờ.

Output: out/shard{i}/parcels.csv.gz  (lat,lng,area_m2,in_qhxd)
        out/shard{i}/tiles_done.csv   (x,y,n)
"""
import argparse, asyncio, gzip, io, json, math, sys, time
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

import aiohttp
import mapbox_vector_tile

Z = 16
TILE = "https://mapv3.meeymap.com/data/HT_TOANQUOC/{z}/{x}/{y}.pbf"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"


def tile2lon(x, z=Z):
    return x / (2 ** z) * 360.0 - 180.0


def tile2lat(y, z=Z):
    n = math.pi - 2.0 * math.pi * y / (2 ** z)
    return math.degrees(math.atan(math.sinh(n)))


def decode_tile(body):
    """-> list (lat, lng, area, qhxd) với tâm nằm trong tile. Trả (rows, n_feat)."""
    if body[:2] == b"\x1f\x8b":
        try:
            body = gzip.decompress(body)
        except Exception:
            return [], 0
    try:
        m = mapbox_vector_tile.decode(body)
    except Exception:
        return [], 0
    out = []
    n = 0
    for _name, layer in m.items():
        for ft in layer["features"]:
            n += 1
            pr = ft["properties"]
            lat = pr.get("lat_cen")
            lng = pr.get("long_cen")
            if lat is None or lng is None:
                continue
            out.append((lat, lng, pr.get("Shape_Area") or 0, pr.get("inQHXD") or ""))
    return out, n


async def worker_main(args):
    out = Path(args.out) / f"shard{args.shard}"
    out.mkdir(parents=True, exist_ok=True)
    done_f = out / "tiles_done.csv"
    parc_f = out / "parcels.csv.gz"

    tiles = [tuple(t) for t in json.load(open(args.tiles))]
    tiles = tiles[args.shard::args.nshards]

    done = set()
    if done_f.exists():
        with open(done_f) as f:
            for line in f:
                p = line.split(",")
                if len(p) >= 2:
                    done.add((int(p[0]), int(p[1])))
    todo = [t for t in tiles if t not in done]
    print(f"[shard{args.shard}] {len(tiles)} tile, xong {len(done)}, con {len(todo)}", flush=True)
    if not todo:
        return

    sem = asyncio.Semaphore(args.workers)
    f_parc = gzip.open(parc_f, "at", compresslevel=5)
    f_done = open(done_f, "a")
    stat = {"tiles": 0, "ok": 0, "empty": 0, "err": 0, "blocked": 0, "rows": 0}
    t0 = time.time()
    delay = [0.0]

    async with aiohttp.ClientSession(headers={"User-Agent": UA},
                                     connector=aiohttp.TCPConnector(limit=args.workers + 8)) as sess:
        pool = ThreadPoolExecutor(max_workers=args.decode_threads)
        lock = asyncio.Lock()

        async def get_tile(x, y):
            url = TILE.format(z=Z, x=x, y=y)
            for attempt in range(4):
                if delay[0]:
                    await asyncio.sleep(delay[0])
                try:
                    async with sess.get(url, timeout=aiohttp.ClientTimeout(total=25)) as r:
                        if r.status == 200:
                            return await r.read()
                        if r.status == 204:
                            return b""
                        if r.status in (429, 403, 503):
                            stat["blocked"] += 1
                            delay[0] = min(5.0, delay[0] + 0.05)
                            await asyncio.sleep(2 + attempt * 3)
                            continue
                        await asyncio.sleep(1 + attempt)
                except Exception:
                    await asyncio.sleep(1 + attempt * 2)
            return None

        async def work(x, y):
            async with sem:
                body = await get_tile(x, y)
                if body is None:
                    stat["err"] += 1
                    return
                if not body:
                    rows, nf = [], 0
                    stat["empty"] += 1
                else:
                    loop = asyncio.get_running_loop()
                    rows, nf = await loop.run_in_executor(pool, decode_tile, body)
                    stat["ok"] += 1
                # chống trùng: tâm phải nằm trong tile
                lo0, lo1 = tile2lon(x), tile2lon(x + 1)
                la0, la1 = tile2lat(y + 1), tile2lat(y)
                keep = [r for r in rows if lo0 <= r[1] < lo1 and la0 <= r[0] < la1]
                async with lock:
                    buf = io.StringIO()
                    for lat, lng, ar, qh in keep:
                        buf.write(f"{lat:.7f},{lng:.7f},{ar},{qh}\n")
                    f_parc.write(buf.getvalue())
                    f_done.write(f"{x},{y},{len(keep)}\n")
                    stat["rows"] += len(keep)
                    stat["tiles"] += 1
                    if stat["tiles"] % 2000 == 0:
                        f_parc.flush(); f_done.flush()
                        el = time.time() - t0
                        rate = stat["tiles"] / el
                        left = (len(todo) - stat["tiles"]) / max(rate, 0.01) / 60
                        print(f"[shard{args.shard}] {stat['tiles']}/{len(todo)} tile | "
                              f"thua {stat['rows']:,} | ok {stat['ok']} empty {stat['empty']} "
                              f"err {stat['err']} block {stat['blocked']} | "
                              f"{rate:.0f} tile/s | con {left:.0f} phut", flush=True)

        await asyncio.gather(*[work(x, y) for x, y in todo])
        pool.shutdown(wait=True)

    f_parc.close(); f_done.close()
    print(f"[shard{args.shard}] DONE {stat} {time.time()-t0:.0f}s", flush=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--tiles", default="geo/vn_tiles_z16.json")
    ap.add_argument("--out", default="data_national")
    ap.add_argument("--shard", type=int, default=0)
    ap.add_argument("--nshards", type=int, default=1)
    ap.add_argument("--workers", type=int, default=32)
    ap.add_argument("--decode-threads", type=int, default=3)
    a = ap.parse_args()
    asyncio.run(worker_main(a))
