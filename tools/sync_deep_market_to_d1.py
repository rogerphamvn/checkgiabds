#!/usr/bin/env python3
"""
Chuẩn hoá, lọc rác, phân loại nghiêm ngặt (o / nn / nha / can_ho) và đồng bộ toàn bộ tin mới
từ 2 động cơ cào sâu:
  1) data/deep_crawl_chotot/listings_chotot_deep.jsonl (Chợ Tốt / Nhà Tốt 63 tỉnh + quận/huyện)
  2) data/deep_crawl_guland/listings.jsonl (Guland 114.960 khu vực con 64 tỉnh)
lên Cloudflare D1 (checkgiabds), đồng thời chuẩn hoá province_new về đúng 34 tỉnh/thành mới.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile
import unicodedata
from datetime import datetime, timezone

ROOT = pathlib.Path(r"d:\antigravity\app 27 - check giá đất")
CHOTOT_FILE = ROOT / "data" / "deep_crawl_chotot" / "listings_chotot_deep.jsonl"
GULAND_FILE = ROOT / "data" / "deep_crawl_guland" / "listings.jsonl"
MULTIBDS_FILE = ROOT / "data" / "deep_crawl_multibds" / "listings_multibds.jsonl"
BDS_FILE = ROOT / "data" / "deep_crawl_bds" / "listings_bds.jsonl"
OLD_TO_NEW_JSON = ROOT / "frontend" / "public" / "data" / "old_to_new.json"
WORKER = ROOT / "worker"
WRANGLER = WORKER / "node_modules" / ".bin" / "wrangler.cmd"

UNIT = {"tỷ": 1e9, "ty": 1e9, "triệu": 1e6, "trieu": 1e6, "tr": 1e6, "nghìn": 1e3, "nghin": 1e3, "ngàn": 1e3}
POLLUTED_RE = re.compile(r"\d+\s*(?:tỷ|ty|triệu|trieu|tr|m2|m²|ha)|https?://|0\d{8,}", re.I)
NN_RE = re.compile(r"cây lâu năm|cln\b|nông nghiệp|đất vườn|đất rẫy|đất ruộng|đất rừng|trồng lúa|luc\b|rsx\b|đất lúa|đất trồng cây", re.I)
URBAN_BLOCK_NN_RE = re.compile(r"biệt thự|villa|shophouse|nhà phố|căn hộ|chung cư|mặt tiền.*thổ cư|100%\s*thổ cư|full\s*thổ cư|đất ở đô thị|odt\b", re.I)
CANHO_RE = re.compile(r"căn hộ|chung cư|penthouse|duplex|officetel|studio\b", re.I)
NHA_RE = re.compile(r"bán nhà|nhà riêng|nhà mặt phố|nhà phố|biệt thự|nhà cấp 4|nhà \d+\s*tầng|nhà \d+\s*lầu|shophouse|liền kề", re.I)


def slugify(s: str) -> str:
    s = (s or "").replace("đ", "d").replace("Đ", "D")
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-zA-Z0-9]+", "-", s).strip("-").lower()


def clean_prov_short(name: str) -> str:
    n = (name or "").strip()
    for pre in ("Thành phố ", "Tỉnh ", "TP. ", "TP ", "Tp. ", "Tp "):
        if n.startswith(pre):
            n = n[len(pre):].strip()
    return n


def build_prov_map() -> dict[str, tuple[str, str]]:
    """Map any slug/alias -> (old_display, canonical_new_34_short)."""
    raw = json.loads(OLD_TO_NEW_JSON.read_text(encoding="utf-8"))
    mp: dict[str, tuple[str, str]] = {}
    for old_full, info in raw.items():
        old_s = clean_prov_short(old_full)
        new_s = clean_prov_short(info["new"])
        for alias in (old_full, old_s, info["new"], new_s):
            k = slugify(alias)
            if k:
                mp[k] = (old_s, new_s)
    # Explicit extras & Chợ Tốt aliases
    extras = {
        "tp-ho-chi-minh": ("Hồ Chí Minh", "Hồ Chí Minh"),
        "ho-chi-minh": ("Hồ Chí Minh", "Hồ Chí Minh"),
        "tphcm": ("Hồ Chí Minh", "Hồ Chí Minh"),
        "ha-noi": ("Hà Nội", "Hà Nội"),
        "tp-ha-noi": ("Hà Nội", "Hà Nội"),
        "da-nang": ("Đà Nẵng", "Đà Nẵng"),
        "hai-phong": ("Hải Phòng", "Hải Phòng"),
        "can-tho": ("Cần Thơ", "Cần Thơ"),
        "hue": ("Huế", "Huế"),
        "thua-thien-hue": ("Thừa Thiên Huế", "Huế"),
        "ba-ria-vung-tau": ("Bà Rịa - Vũng Tàu", "Hồ Chí Minh"),
        "binh-duong": ("Bình Dương", "Hồ Chí Minh"),
        "binh-thuan": ("Bình Thuận", "Lâm Đồng"),
        "dak-nong": ("Đắk Nông", "Lâm Đồng"),
        "binh-phuoc": ("Bình Phước", "Đồng Nai"),
        "long-an": ("Long An", "Tây Ninh"),
        "quang-nam": ("Quảng Nam", "Đà Nẵng"),
        "hai-duong": ("Hải Dương", "Hải Phòng"),
        "vinh-phuc": ("Vĩnh Phúc", "Phú Thọ"),
        "hoa-binh": ("Hòa Bình", "Phú Thọ"),
        "ha-giang": ("Hà Giang", "Tuyên Quang"),
        "yen-bai": ("Yên Bái", "Lào Cai"),
        "bac-kan": ("Bắc Kạn", "Thái Nguyên"),
        "bac-giang": ("Bắc Giang", "Bắc Ninh"),
        "thai-binh": ("Thái Bình", "Hưng Yên"),
        "ha-nam": ("Hà Nam", "Ninh Bình"),
        "nam-dinh": ("Nam Định", "Ninh Bình"),
        "quang-binh": ("Quảng Bình", "Quảng Trị"),
        "kon-tum": ("Kon Tum", "Quảng Ngãi"),
        "binh-dinh": ("Bình Định", "Gia Lai"),
        "phu-yen": ("Phú Yên", "Đắk Lắk"),
        "ninh-thuan": ("Ninh Thuận", "Khánh Hòa"),
        "tien-giang": ("Tiền Giang", "Đồng Tháp"),
        "ben-tre": ("Bến Tre", "Vĩnh Long"),
        "tra-vinh": ("Trà Vinh", "Vĩnh Long"),
        "hau-giang": ("Hậu Giang", "Cần Thơ"),
        "soc-trang": ("Sóc Trăng", "Cần Thơ"),
        "kien-giang": ("Kiên Giang", "An Giang"),
        "bac-lieu": ("Bạc Liêu", "Cà Mau"),
    }
    mp.update(extras)
    return mp


def clean_admin_name(val: str) -> str:
    s = re.sub(r"\s+", " ", (val or "").strip())
    if not s or len(s) > 55 or POLLUTED_RE.search(s):
        return ""
    return s


def parse_num(s: str | None) -> float | None:
    if not s:
        return None
    s = s.strip().replace(" ", "")
    if "," in s and "." in s:
        s = s.replace(".", "").replace(",", ".") if s.rfind(",") > s.rfind(".") else s.replace(",", "")
    elif "," in s:
        s = s.replace(",", ".")
    try:
        v = float(s)
        return v if v > 0 else None
    except ValueError:
        return None


def parse_guland_text(t: str) -> dict:
    out: dict = {}
    m = re.search(r"([\d.,]+)\s*(tỷ|triệu|tr)\b", t, re.I)
    if m:
        v = parse_num(m.group(1))
        if v:
            out["price_vnd"] = v * UNIT.get(m.group(2).lower(), 1)
    m = re.search(r"([\d.,]+)\s*m²", t, re.I)
    if m:
        out["area_m2"] = parse_num(m.group(1))
    m = re.search(r"([\d.,]+)\s*(nghìn|triệu|tr|ngàn)\s*/\s*m²", t, re.I)
    if m:
        v = parse_num(m.group(1))
        if v:
            out["price_per_m2"] = v * UNIT.get(m.group(2).lower(), 1)
    # Extract clean old address (right after "(Mới)") and new address (right before "(Mới)")
    if "(Mới)" in t:
        pre, post = t.split("(Mới)", 1)
        # Old address is between (Mới) and "Mã tin:"
        old_part = post.split("Mã tin:")[0].strip()
        out["addr_old"] = old_part[:180]
        # New address usually starts with Phường / Xã / Thị trấn near end of pre
        m_new = re.search(r"((?:Phường|Xã|Thị trấn|Đặc khu)[^/]{4,90})$", pre.strip())
        out["addr_new"] = m_new.group(1).strip() if m_new else pre.strip()[-100:]
    else:
        out["addr_old"] = ""
        out["addr_new"] = ""
    return out


def sql_str(v: str | None) -> str:
    if v is None:
        return "NULL"
    return "'" + str(v).replace("'", "''") + "'"


def sql_num(v: float | int | None) -> str:
    if v is None:
        return "NULL"
    return str(v)


def run_d1_file(sql_path: pathlib.Path, label: str) -> None:
    cmd = [str(WRANGLER), "d1", "execute", "checkgiabds", "--remote", "--yes", "--file", str(sql_path)]
    res = subprocess.run(cmd, cwd=str(WORKER), capture_output=True, text=True, encoding="utf-8", errors="replace")
    if res.returncode != 0:
        print(f"D1_FAIL [{label}]:\n{res.stdout[-500:]}\n{res.stderr[-500:]}", file=sys.stderr)
        raise RuntimeError(f"D1 execute failed for {label}")


def chunk_and_exec(stmts: list[str], prefix: str, batch_size: int = 1000) -> None:
    if not stmts:
        return
    with tempfile.TemporaryDirectory() as td:
        tdir = pathlib.Path(td)
        total_batches = (len(stmts) + batch_size - 1) // batch_size
        for i in range(0, len(stmts), batch_size):
            bidx = i // batch_size + 1
            batch = stmts[i : i + batch_size]
            fpath = tdir / f"{prefix}_{bidx:03d}.sql"
            fpath.write_text("\n".join(batch), encoding="utf-8")
            run_d1_file(fpath, f"{prefix} {bidx}/{total_batches}")
            if bidx % 5 == 0 or bidx == total_batches:
                print(
                    f"  [{prefix}] batch {bidx}/{total_batches} OK ({min(i + batch_size, len(stmts)):,}/{len(stmts):,} rows)",
                    flush=True,
                )


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--sources", default="chotot,guland,multibds,bds", help="Comma-separated sources to sync")
    args = ap.parse_args()
    enabled_sources = {s.strip().lower() for s in args.sources.split(",") if s.strip()}

    prov_map = build_prov_map()
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    stmts: list[str] = []
    seen_ids: set[str] = set()
    counts = {"chotot": 0, "guland": 0, "muaban": 0, "mogi": 0, "bds": 0, "o": 0, "nn": 0, "nha": 0, "can_ho": 0, "skipped": 0}
    tp_tw = {"Hồ Chí Minh", "Hà Nội", "Đà Nẵng", "Hải Phòng", "Cần Thơ", "Huế"}

    # 1) Process Chợ Tốt / Nhà Tốt deep crawl
    if "chotot" in enabled_sources and CHOTOT_FILE.exists():
        with open(CHOTOT_FILE, encoding="utf-8") as f:
            for line in f:
                try:
                    r = json.loads(line)
                except Exception:
                    continue
                lid = str(r.get("list_id") or "").strip()
                if not lid:
                    continue
                rec_id = f"ct_{lid}"
                if rec_id in seen_ids:
                    continue

                rname = str(r.get("region_name") or "").strip()
                pslug = slugify(rname)
                if pslug not in prov_map:
                    counts["skipped"] += 1
                    continue
                prov_old, prov_new = prov_map[pslug]

                price_vnd = r.get("price")
                area_m2 = r.get("size")
                pm2 = r.get("price_per_m2")
                if not price_vnd or not area_m2 or not pm2:
                    counts["skipped"] += 1
                    continue
                if area_m2 < 10 or area_m2 > 500_000 or pm2 < 100_000 or pm2 > 1_500_000_000:
                    counts["skipped"] += 1
                    continue

                cg = int(r.get("cg") or 1040)
                subj = str(r.get("subject") or "").strip()[:160]
                body = str(r.get("body") or "").strip()[:200]
                combined = f"{subj} {body}"
                lt_code = r.get("land_type")

                if cg == 1010 or CANHO_RE.search(subj):
                    land_group, land_type, kind = "can_ho", "Căn hộ", "can_ho"
                elif cg == 1020 or (NHA_RE.search(subj) and cg != 1040):
                    land_group, land_type, kind = "nha", "Nhà ở", "nha"
                else:
                    is_nn = (lt_code == 3 or bool(NN_RE.search(combined))) and not URBAN_BLOCK_NN_RE.search(combined)
                    if is_nn and pm2 <= 50_000_000:
                        land_group, land_type, kind = "nn", "CLN", "dat"
                    elif lt_code == 4:
                        land_group, land_type, kind = "o", "SKC", "dat"
                    else:
                        land_group = "o"
                        land_type = "ODT" if prov_new in tp_tw else "ONT"
                        kind = "dat"

                dist = clean_admin_name(r.get("area_name") or "")
                ward = clean_admin_name(r.get("ward_name") or "")
                street = clean_admin_name(r.get("street_name") or "")
                addr_parts = [x for x in (street, ward, dist, prov_old) if x]
                addr = ", ".join(addr_parts)[:180] or f"{dist}, {prov_old}"
                title = subj or addr
                url = f"https://www.nhatot.com/{lid}.htm"
                lat = r.get("lat")
                lng = r.get("lng")
                if lat is not None and not (8.0 <= float(lat) <= 23.6):
                    lat, lng = None, None
                if lng is not None and not (102.0 <= float(lng) <= 110.0):
                    lat, lng = None, None

                collected_at = today
                lt_ms = r.get("list_time")
                if lt_ms:
                    try:
                        ts_s = float(lt_ms) / 1000.0 if float(lt_ms) > 1e12 else float(lt_ms)
                        dt = datetime.fromtimestamp(ts_s, tz=timezone.utc)
                        if 2025 <= dt.year <= 2027:
                            collected_at = dt.strftime("%Y-%m-%d")
                    except Exception:
                        pass

                seen_ids.add(rec_id)
                counts["chotot"] += 1
                counts[land_group] += 1
                stmts.append(
                    f"INSERT OR IGNORE INTO listings(id,source,url,title,addr,district,province,province_new,ward,land_type,land_group,area_m2,price_vnd,price_per_m2,price_kind,posted_text,image,kind,collected_at,lat,lng,created,updated) "
                    f"VALUES({sql_str(rec_id)},'nhatot.com',{sql_str(url)},{sql_str(title)},{sql_str(addr)},{sql_str(dist)},{sql_str(prov_old)},{sql_str(prov_new)},{sql_str(ward)},{sql_str(land_type)},{sql_str(land_group)},{sql_num(round(area_m2, 1))},{sql_num(round(price_vnd))},{sql_num(round(pm2))},'total',{sql_str(str(r.get('date') or today)[:40])},{sql_str(str(r.get('image') or '')[:220])},{sql_str(kind)},{sql_str(collected_at)},{sql_num(lat)},{sql_num(lng)},{sql_str(now_iso)},{sql_str(now_iso)});"
                )

    # 2) Process Guland deep subarea crawl
    if "guland" in enabled_sources and GULAND_FILE.exists():
        with open(GULAND_FILE, encoding="utf-8") as f:
            for line in f:
                try:
                    r = json.loads(line)
                except Exception:
                    continue
                ma = str(r.get("ma_tin") or "").strip()
                link = str(r.get("link") or "").strip()
                if not ma and not link:
                    continue
                rec_id = f"gl_{ma}" if ma else "gl_" + hashlib.md5(link.encode()).hexdigest()[:12]
                if rec_id in seen_ids:
                    continue

                ps = str(r.get("province_slug") or "").strip()
                if ps not in prov_map:
                    counts["skipped"] += 1
                    continue
                prov_old, prov_new = prov_map[ps]

                txt = str(r.get("text") or "")
                parsed = parse_guland_text(txt)
                price_vnd = parsed.get("price_vnd")
                area_m2 = parsed.get("area_m2")
                pm2 = parsed.get("price_per_m2")
                if pm2 is None and price_vnd and area_m2 and area_m2 > 0:
                    pm2 = round(price_vnd / area_m2)
                if not pm2 or not area_m2 or area_m2 < 10 or area_m2 > 500_000 or pm2 < 100_000 or pm2 > 1_500_000_000:
                    counts["skipped"] += 1
                    continue

                pu = str(r.get("page_url") or "")
                if CANHO_RE.search(txt):
                    land_group, land_type, kind = "can_ho", "Căn hộ", "can_ho"
                elif "mua-ban-nha-dat" in pu or NHA_RE.search(txt):
                    land_group, land_type, kind = "nha", "Nhà ở", "nha"
                elif NN_RE.search(txt) and not URBAN_BLOCK_NN_RE.search(txt) and pm2 <= 50_000_000:
                    land_group, land_type, kind = "nn", "CLN", "dat"
                else:
                    land_group = "o"
                    land_type = "ODT" if prov_new in tp_tw else "ONT"
                    kind = "dat"

                addr_old = parsed.get("addr_old") or ""
                addr_new = parsed.get("addr_new") or ""
                ward, dist = "", ""
                for seg in [p.strip() for p in (addr_old + "," + addr_new).split(",") if p.strip()]:
                    sl = seg.lower()
                    c = clean_admin_name(seg)
                    if not c:
                        continue
                    if not ward and (sl.startswith("phường ") or sl.startswith("xã ") or sl.startswith("thị trấn ")):
                        ward = c
                    elif not dist and (sl.startswith("quận ") or sl.startswith("huyện ") or sl.startswith("thị xã ") or sl.startswith("thành phố ")):
                        if slugify(clean_prov_short(c)) != slugify(prov_new):
                            dist = c

                addr = (addr_old or addr_new or f"{dist}, {prov_old}")[:180]
                # Clean title from text before VIP / price
                title_m = re.search(r"Chỉ đường\s+(.{12,130}?)(?:\s+VIP|\s+[\d.,]+\s*(?:tỷ|triệu))", txt)
                title = (title_m.group(1).strip() if title_m else addr)[:160]

                seen_ids.add(rec_id)
                counts["guland"] += 1
                counts[land_group] += 1
                stmts.append(
                    f"INSERT OR IGNORE INTO listings(id,source,url,title,addr,district,province,province_new,ward,land_type,land_group,area_m2,price_vnd,price_per_m2,price_kind,posted_text,image,kind,collected_at,lat,lng,created,updated) "
                    f"VALUES({sql_str(rec_id)},'guland.vn',{sql_str(link or pu)},{sql_str(title)},{sql_str(addr)},{sql_str(dist)},{sql_str(prov_old)},{sql_str(prov_new)},{sql_str(ward)},{sql_str(land_type)},{sql_str(land_group)},{sql_num(round(area_m2, 1))},{sql_num(round(price_vnd) if price_vnd else None)},{sql_num(round(pm2))},'total',{sql_str(today)},'',{sql_str(kind)},{sql_str(today)},NULL,NULL,{sql_str(now_iso)},{sql_str(now_iso)});"
                )

    # 3) Process Muaban.net & Mogi.vn multi-source crawl
    if "multibds" in enabled_sources and MULTIBDS_FILE.exists():
        with open(MULTIBDS_FILE, encoding="utf-8") as f:
            for line in f:
                try:
                    r = json.loads(line)
                except Exception:
                    continue
                src = str(r.get("source") or "").strip()
                ext_id = str(r.get("ext_id") or "").strip()
                if not src or not ext_id:
                    continue
                prefix = "mb_" if src == "muaban.net" else "mg_"
                rec_id = f"{prefix}{ext_id}"
                if rec_id in seen_ids:
                    continue

                price_vnd = r.get("price_vnd")
                area_m2 = r.get("area_m2")
                pm2 = r.get("price_per_m2")
                if not pm2 or not area_m2 or area_m2 < 10 or area_m2 > 500_000 or pm2 < 100_000 or pm2 > 1_500_000_000:
                    counts["skipped"] += 1
                    continue

                addr = str(r.get("addr") or "").strip()
                locs = r.get("locs") or []
                # Resolve province from locs[-1] or comma-separated addr[-1]
                prov_raw = ""
                dist, ward = "", ""
                if locs:
                    prov_raw = locs[-1]
                    if len(locs) >= 2:
                        dist = clean_admin_name(locs[-2])
                    if len(locs) >= 3:
                        ward = clean_admin_name(locs[-3])
                else:
                    parts = [p.strip() for p in addr.split(",") if p.strip()]
                    if parts:
                        prov_raw = parts[-1]
                    if len(parts) >= 2:
                        dist = clean_admin_name(parts[-2])
                    if len(parts) >= 3:
                        ward = clean_admin_name(parts[-3])

                pslug = slugify(clean_prov_short(prov_raw))
                if pslug not in prov_map:
                    # Fallback aliases like "tphcm", "tp-hcm", "br-vt"
                    alias_fix = {"tphcm": "ho-chi-minh", "tp-hcm": "ho-chi-minh", "hcm": "ho-chi-minh", "hn": "ha-noi", "br-vt": "ba-ria-vung-tau"}
                    pslug = alias_fix.get(pslug, pslug)
                if pslug not in prov_map:
                    counts["skipped"] += 1
                    continue
                prov_old, prov_new = prov_map[pslug]
                if slugify(clean_prov_short(dist)) == slugify(prov_new):
                    dist = ""

                title = str(r.get("title") or addr)[:160]
                cat_name = str(r.get("category_name") or "").lower()
                def_kind = str(r.get("default_kind") or "").lower()
                combined = f"{cat_name} {title} {str(r.get('summary') or '')[:140]}"

                if def_kind == "can_ho" or "căn hộ" in cat_name or "chung cư" in cat_name or "tập thể" in cat_name or CANHO_RE.search(title):
                    land_group, land_type, kind = "can_ho", "Căn hộ", "can_ho"
                elif def_kind == "nha" or "nhà " in cat_name or "biệt thự" in cat_name or (src == "muaban.net" and "đất" not in cat_name and NHA_RE.search(combined)):
                    land_group, land_type, kind = "nha", "Nhà ở", "nha"
                elif def_kind == "dat_nn" or (("nông nghiệp" in cat_name or NN_RE.search(combined)) and not URBAN_BLOCK_NN_RE.search(combined) and pm2 <= 50_000_000):
                    land_group, land_type, kind = "nn", "CLN", "dat"
                else:
                    land_group = "o"
                    land_type = "ODT" if prov_new in tp_tw else "ONT"
                    kind = "dat"

                pub = str(r.get("publish_at") or "")
                collected_at = pub[:10] if len(pub) >= 10 and pub[:4].isdigit() else today

                seen_ids.add(rec_id)
                counts["muaban" if src == "muaban.net" else "mogi"] += 1
                counts[land_group] += 1
                stmts.append(
                    f"INSERT OR IGNORE INTO listings(id,source,url,title,addr,district,province,province_new,ward,land_type,land_group,area_m2,price_vnd,price_per_m2,price_kind,posted_text,image,kind,collected_at,lat,lng,created,updated) "
                    f"VALUES({sql_str(rec_id)},{sql_str(src)},{sql_str(str(r.get('url') or '')[:240])},{sql_str(title)},{sql_str(addr[:180])},{sql_str(dist)},{sql_str(prov_old)},{sql_str(prov_new)},{sql_str(ward)},{sql_str(land_type)},{sql_str(land_group)},{sql_num(round(area_m2, 1))},{sql_num(round(price_vnd) if price_vnd else None)},{sql_num(round(pm2))},'total',{sql_str(str(r.get('posted') or today)[:40])},'',{sql_str(kind)},{sql_str(collected_at)},NULL,NULL,{sql_str(now_iso)},{sql_str(now_iso)});"
                )

    # 4) Process Batdongsan.com.vn crawl
    if "bds" in enabled_sources and BDS_FILE.exists():
        # Build district -> (prov_old, prov_new) reverse map from Chợ Tốt 700-district taxonomy
        dist_to_prov: dict[str, tuple[str, str, str]] = {}
        rc_path = ROOT / "data" / "deep_crawl_chotot" / "regions_cache.json"
        if rc_path.exists():
            rc_data = json.loads(rc_path.read_text(encoding="utf-8"))
            for rinfo in ((rc_data.get("regionFollowId") or {}).get("entities", {}).get("regions", {})).values():
                rname = str(rinfo.get("name") or "").strip()
                rps = slugify(clean_prov_short(rname))
                if rps not in prov_map:
                    continue
                p_old, p_new = prov_map[rps]
                for ainfo in (rinfo.get("area") or {}).values():
                    aname = str(ainfo.get("name") or "").strip()
                    if not aname:
                        continue
                    bare = re.sub(r"^(?:Quận|Huyện|Thị xã|Thành phố|TP\.|TX\.|Q\.|H\.)\s+", "", aname, flags=re.I).strip()
                    for k in (slugify(aname), slugify(bare)):
                        if k and k not in dist_to_prov:
                            dist_to_prov[k] = (aname, p_old, p_new)
        # Explicit aliases for Thu Duc & numbered HCM districts
        dist_to_prov["thu-duc"] = ("Thành phố Thủ Đức", "Hồ Chí Minh", "Hồ Chí Minh")
        dist_to_prov["quan-2"] = ("Thành phố Thủ Đức", "Hồ Chí Minh", "Hồ Chí Minh")
        dist_to_prov["quan-9"] = ("Thành phố Thủ Đức", "Hồ Chí Minh", "Hồ Chí Minh")
        for num_q in range(1, 13):
            dist_to_prov[f"quan-{num_q}"] = (f"Quận {num_q}", "Hồ Chí Minh", "Hồ Chí Minh")
            dist_to_prov[f"q-{num_q}"] = (f"Quận {num_q}", "Hồ Chí Minh", "Hồ Chí Minh")

        with open(BDS_FILE, encoding="utf-8") as f:
            for line in f:
                try:
                    r = json.loads(line)
                except Exception:
                    continue
                pid = str(r.get("pid") or "").strip()
                if not pid:
                    continue
                rec_id = f"bds_{pid}"
                if rec_id in seen_ids:
                    continue

                price_vnd = r.get("price_vnd")
                area_m2 = r.get("area_m2")
                pm2 = r.get("price_per_m2")
                if not pm2 or not area_m2 or area_m2 < 10 or area_m2 > 500_000 or pm2 < 100_000 or pm2 > 1_500_000_000:
                    counts["skipped"] += 1
                    continue

                loc = str(r.get("loc") or "").strip()
                # Extract new ward inside "(P. Hiệp Bình mới)" if present
                ward_in_paren = ""
                m_wp = re.search(r"\(((?:P\.|X\.|Phường|Xã|Thị trấn|Đặc khu)\s*[^)]+?)\s+mới\)", loc, re.I)
                if m_wp:
                    wraw = m_wp.group(1).strip()
                    wraw = re.sub(r"^P\.\s*", "Phường ", wraw, flags=re.I)
                    wraw = re.sub(r"^X\.\s*", "Xã ", wraw, flags=re.I)
                    ward_in_paren = clean_admin_name(wraw)

                loc_clean = re.sub(r"\([^)]*\)", "", loc).strip()
                parts = [p.strip() for p in re.split(r"[,·•]", loc_clean) if p.strip()]
                prov_raw = parts[-1] if parts else ""
                dist = clean_admin_name(parts[-2]) if len(parts) >= 2 else ""
                ward = ward_in_paren or (clean_admin_name(parts[-3]) if len(parts) >= 3 else "")

                pslug = slugify(clean_prov_short(prov_raw))
                alias_fix = {"tphcm": "ho-chi-minh", "tp-hcm": "ho-chi-minh", "hcm": "ho-chi-minh", "hn": "ha-noi", "br-vt": "ba-ria-vung-tau"}
                pslug = alias_fix.get(pslug, pslug)
                if pslug in prov_map:
                    prov_old, prov_new = prov_map[pslug]
                else:
                    # Try matching as a district name (e.g., "H. Nhà Bè", "Q. Bình Tân", "TP. Thủ Đức")
                    d_bare = re.sub(r"^(?:Quận|Huyện|Thị xã|Thành phố|TP\.|TX\.|Q\.|H\.)\s*", "", prov_raw, flags=re.I).strip()
                    hit = dist_to_prov.get(slugify(prov_raw)) or dist_to_prov.get(slugify(d_bare))
                    if not hit:
                        counts["skipped"] += 1
                        continue
                    dist, prov_old, prov_new = hit
                if slugify(clean_prov_short(dist)) == slugify(prov_new):
                    dist = ""

                title = str(r.get("title") or loc)[:160]
                desc = str(r.get("desc") or "")[:180]
                def_kind = str(r.get("default_kind") or "").lower()
                combined = f"{title} {desc}"

                if def_kind == "can_ho" or CANHO_RE.search(title):
                    land_group, land_type, kind = "can_ho", "Căn hộ", "can_ho"
                elif def_kind == "nha" or (def_kind != "dat" and NHA_RE.search(title)):
                    land_group, land_type, kind = "nha", "Nhà ở", "nha"
                elif NN_RE.search(combined) and not URBAN_BLOCK_NN_RE.search(combined) and pm2 <= 50_000_000:
                    land_group, land_type, kind = "nn", "CLN", "dat"
                else:
                    land_group = "o"
                    land_type = "ODT" if prov_new in tp_tw else "ONT"
                    kind = "dat"

                pub = str(r.get("pub") or "").strip()
                collected_at = today
                m_dt = re.match(r"(\d{2})/(\d{2})/(\d{4})", pub)
                if m_dt:
                    collected_at = f"{m_dt.group(3)}-{m_dt.group(2)}-{m_dt.group(1)}"

                seen_ids.add(rec_id)
                counts["bds"] += 1
                counts[land_group] += 1
                stmts.append(
                    f"INSERT OR IGNORE INTO listings(id,source,url,title,addr,district,province,province_new,ward,land_type,land_group,area_m2,price_vnd,price_per_m2,price_kind,posted_text,image,kind,collected_at,lat,lng,created,updated) "
                    f"VALUES({sql_str(rec_id)},'batdongsan.com.vn',{sql_str(str(r.get('url') or '')[:240])},{sql_str(title)},{sql_str(loc[:180])},{sql_str(dist)},{sql_str(prov_old)},{sql_str(prov_new)},{sql_str(ward)},{sql_str(land_type)},{sql_str(land_group)},{sql_num(round(area_m2, 1))},{sql_num(round(price_vnd) if price_vnd else None)},{sql_num(round(pm2))},'total',{sql_str(pub[:40] or today)},'',{sql_str(kind)},{sql_str(collected_at)},NULL,NULL,{sql_str(now_iso)},{sql_str(now_iso)});"
                )

    print(
        f"Prepared {len(stmts):,} clean unique listings: chotot={counts['chotot']:,}, guland={counts['guland']:,}, muaban={counts['muaban']:,}, mogi={counts['mogi']:,}, bds={counts['bds']:,} | "
        f"o={counts['o']:,}, nn={counts['nn']:,}, nha={counts['nha']:,}, can_ho={counts['can_ho']:,} | skipped={counts['skipped']:,}",
        flush=True,
    )
    if args.dry_run:
        return 0

    # 3) Push batches to remote D1
    chunk_and_exec(stmts, "deep_market", batch_size=900)

    # 4) Normalize any legacy unmerged province_new names in D1 -> canonical 34 provinces!
    norm_sql: list[str] = [
        "UPDATE listings SET province_new = TRIM(REPLACE(REPLACE(REPLACE(province_new, 'Thành phố ', ''), 'Tỉnh ', ''), 'TP. ', '')) WHERE province_new LIKE 'Tỉnh %' OR province_new LIKE 'Thành phố %' OR province_new LIKE 'TP. %';"
    ]
    legacy_merges = {
        "Bà Rịa - Vũng Tàu": "Hồ Chí Minh",
        "Bình Dương": "Hồ Chí Minh",
        "Bình Thuận": "Lâm Đồng",
        "Đắk Nông": "Lâm Đồng",
        "Bình Phước": "Đồng Nai",
        "Long An": "Tây Ninh",
        "Quảng Nam": "Đà Nẵng",
        "Hải Dương": "Hải Phòng",
        "Vĩnh Phúc": "Phú Thọ",
        "Hòa Bình": "Phú Thọ",
        "Hà Giang": "Tuyên Quang",
        "Yên Bái": "Lào Cai",
        "Bắc Kạn": "Thái Nguyên",
        "Bắc Giang": "Bắc Ninh",
        "Thái Bình": "Hưng Yên",
        "Hà Nam": "Ninh Bình",
        "Nam Định": "Ninh Bình",
        "Quảng Bình": "Quảng Trị",
        "Kon Tum": "Quảng Ngãi",
        "Bình Định": "Gia Lai",
        "Phú Yên": "Đắk Lắk",
        "Ninh Thuận": "Khánh Hòa",
        "Tiền Giang": "Đồng Tháp",
        "Bến Tre": "Vĩnh Long",
        "Trà Vinh": "Vĩnh Long",
        "Hậu Giang": "Cần Thơ",
        "Sóc Trăng": "Cần Thơ",
        "Kiên Giang": "An Giang",
        "Bạc Liêu": "Cà Mau",
        "Thừa Thiên Huế": "Huế",
    }
    for old_p, new_p in legacy_merges.items():
        norm_sql.append(f"UPDATE listings SET province_new = {sql_str(new_p)} WHERE province_new = {sql_str(old_p)};")

    print("Running canonical 34-province normalization pass on D1 listings...", flush=True)
    chunk_and_exec(norm_sql, "norm_provinces", batch_size=50)
    print("SYNC_DEEP_MARKET_DONE", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
