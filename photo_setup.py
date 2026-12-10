"""The photo game's starting photos, listed in photos.tsv with their names and credits.

    python photo_setup.py           download and prepare them in photo_game/ (git ignores it)
    python photo_setup.py upload    the same, then upload the ones the database does not have yet

Needs Pillow. Uploading reads SUPABASE_URL and SUPABASE_SECRET_KEY from .env.
After the first upload, add and change photos on the admin page.
"""
import json
import os
import secrets
import sys
import time
import urllib.error
import urllib.request

from PIL import Image, ImageOps

from supabase_setup import HERE, load_env, secret_request, upsert

FOLDER = HERE / "photo_game"
LONGEST_SIDE = 900  # pixels: small files keep the free plan's storage and traffic low
WAIT = 5            # seconds between downloads, so the photo sites do not refuse us


def read_list():
    lines = (HERE / "photos.tsv").read_text(encoding="utf-8-sig").splitlines()
    columns = lines[0].split("\t")
    return [dict(zip(columns, line.split("\t"))) for line in lines[1:] if line.strip() != ""]


def download(address, target):
    request = urllib.request.Request(address, headers={"User-Agent": "photo-game-setup/1.0"})
    for attempt in range(4):
        time.sleep(WAIT)
        try:
            target.write_bytes(urllib.request.urlopen(request, timeout=60).read())
            return
        except urllib.error.HTTPError as error:
            if error.code != 429:  # 429: too many requests, so wait longer
                raise
            time.sleep(45)
    sys.exit("The site keeps refusing, try again later: " + address)


def prepare(photo):
    """Downloads once, then crops and shrinks. The new copy drops the camera's hidden details."""
    original = FOLDER / "original" / (photo["file"] + ".img")
    if not original.exists():
        address = photo["download"]
        if address == "":  # Wikimedia Commons: ask for a 960 pixel copy
            name = photo["source"].split("/wiki/File:")[1]
            address = "https://commons.wikimedia.org/wiki/Special:FilePath/" + name + "?width=960"
        download(address, original)
    picture = ImageOps.exif_transpose(Image.open(original)).convert("RGB")
    if photo["crop"] != "":
        left, top, right, bottom = [float(part) for part in photo["crop"].split(",")]
        width, height = picture.size
        picture = picture.crop((round(left * width), round(top * height), round(right * width), round(bottom * height)))
    picture.thumbnail((LONGEST_SIDE, LONGEST_SIDE))
    ready = FOLDER / (photo["file"] + ".jpg")
    picture.save(ready, "JPEG", quality=80)
    print(photo["file"], picture.size, ready.stat().st_size // 1024, "KB")
    return ready


def upload_file(path, content):
    key = os.environ["SUPABASE_SECRET_KEY"]
    headers = {"apikey": key, "Content-Type": "image/jpeg", "Cache-Control": "max-age=31536000"}
    if not key.startswith("sb_"):
        headers["Authorization"] = "Bearer " + key
    url = os.environ["SUPABASE_URL"].rstrip("/") + "/storage/v1/object/photos/" + path
    request = urllib.request.Request(url, data=content, headers=headers, method="POST")
    urllib.request.urlopen(request, timeout=60).read()


def main():
    uploading = sys.argv[1:] == ["upload"]
    if uploading:
        load_env()
        present = {row["source"] for row in json.loads(secret_request("/rest/v1/photos?select=source"))}

    (FOLDER / "original").mkdir(parents=True, exist_ok=True)
    for photo in read_list():
        ready = prepare(photo)
        if not uploading or photo["source"] in present:
            continue
        path = secrets.token_hex(16) + ".jpg"  # a random name, so the address tells nothing
        upload_file(path, ready.read_bytes())
        upsert("photos", [{"path": path, "names": photo["names"].split("|"), "credit": photo["credit"],
                           "source": photo["source"], "active": photo["show"] == "on"}], "path")


if __name__ == "__main__":
    main()
