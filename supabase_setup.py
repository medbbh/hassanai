"""Fills the Supabase database: sentences, proverbs, words, your corrections and the Colab voice link.

    python supabase_setup.py          everything
    python supabase_setup.py voice    only the voice link and token
    python supabase_setup.py admin you@example.com    let this account use the admin page
    python supabase_setup.py reader her@example.com   let this account use the recording page
    python supabase_setup.py lines                    upload reading_list.txt, the lines to record
    python supabase_setup.py recordings               download the recordings into recording/

Reads SUPABASE_URL, SUPABASE_SECRET_KEY, VOICE_SERVER_URL and VOICE_TOKEN from .env.
"""
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent


def load_env():
    """Reads KEY=value lines from .env. A variable already set in the terminal wins."""
    path = HERE / ".env"
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if line == "" or line.startswith("#") or "=" not in line:
            continue
        name, value = line.split("=", 1)
        name = name.strip()
        if name not in os.environ:
            os.environ[name] = value.strip().strip('"').strip("'")


def read_dataset(name):
    """One JSON object per line. These files are not in git, so a fresh copy may not have them."""
    path = HERE / name
    if not path.exists():
        print(name, "is not here, skipped (see Data and credits in the README)")
        return []
    rows = []
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        if line.strip() != "":
            rows.append(json.loads(line))
    return rows


def upsert(table, rows, unique_columns, update=False):
    url = os.environ["SUPABASE_URL"].rstrip("/") + "/rest/v1/" + table + "?on_conflict=" + unique_columns
    key = os.environ["SUPABASE_SECRET_KEY"]
    action = "merge-duplicates" if update else "ignore-duplicates"
    headers = {"apikey": key, "Content-Type": "application/json", "Prefer": "return=minimal,resolution=" + action}
    if not key.startswith("sb_"):  # the older service_role key also goes here
        headers["Authorization"] = "Bearer " + key
    for start in range(0, len(rows), 500):
        body = json.dumps(rows[start:start + 500]).encode("utf-8")
        request = urllib.request.Request(url, data=body, headers=headers, method="POST")
        try:
            urllib.request.urlopen(request, timeout=60).read()
        except urllib.error.HTTPError as error:
            sys.exit(table + ": " + str(error.code) + " " + error.read().decode("utf-8", "replace")[:300])
    print(table, ":", len(rows), "rows sent")


def give_access(table, email):
    """Adds the account to "admins" or "readers". It must exist first (dashboard > Authentication > Users > Add user)."""
    key = os.environ["SUPABASE_SECRET_KEY"]
    headers = {"apikey": key}
    if not key.startswith("sb_"):
        headers["Authorization"] = "Bearer " + key
    base = os.environ["SUPABASE_URL"].rstrip("/") + "/auth/v1/admin/users?per_page=1000&page="
    page = 1
    while True:
        request = urllib.request.Request(base + str(page), headers=headers)
        users = json.loads(urllib.request.urlopen(request, timeout=60).read())["users"]
        for user in users:
            if (user.get("email") or "").lower() == email.lower():
                upsert(table, [{"user_id": user["id"]}], "user_id")
                return
        if len(users) == 0:
            sys.exit("No user with that email. Add it in the dashboard first.")
        page = page + 1


def secret_request(path, body=None):
    """One request with the secret key. Returns the bytes of the answer."""
    key = os.environ["SUPABASE_SECRET_KEY"]
    headers = {"apikey": key, "Content-Type": "application/json"}
    if not key.startswith("sb_"):
        headers["Authorization"] = "Bearer " + key
    url = os.environ["SUPABASE_URL"].rstrip("/") + path
    request = urllib.request.Request(url, data=body, headers=headers)
    return urllib.request.urlopen(request, timeout=60).read()


def upload_lines():
    rows = []
    for line in (HERE / "reading_list.txt").read_text(encoding="utf-8-sig").splitlines():
        if line.strip() != "":
            rows.append({"text": line.strip()})
    upsert("reading_lines", rows, "text")


def download_recordings():
    """The sound files go to recording/ (git ignores it), with metadata.csv: file name, then the text read.
    corrected_lines.tsv lists the reader's corrections: the old words, a Tab, the new words."""
    folder = HERE / "recording"
    folder.mkdir(exist_ok=True)
    takes = []
    while True:  # the database answers 1000 rows at most
        query = ("/rest/v1/reading_takes?select=user_id,line_id,text,path,reading_lines(text,fixed)"
                 "&path=not.is.null&order=user_id,line_id")
        page = json.loads(secret_request(query + "&limit=1000&offset=" + str(len(takes))))
        takes.extend(page)
        if len(page) < 1000:
            break
    lines = []
    outdated = 0
    for take in takes:
        line = take["reading_lines"]
        if take["text"] != (line["fixed"] or line["text"]):
            outdated = outdated + 1  # the words were corrected after this was recorded
            continue
        name = take["user_id"][:8] + "_" + str(take["line_id"]) + ".wav"
        sound = secret_request("/storage/v1/object/recordings/" + take["path"])
        (folder / name).write_bytes(sound)
        lines.append(f"{name}|{take['text']}\n")
    (folder / "metadata.csv").write_text("".join(lines), encoding="utf-8")
    print(len(lines), "recordings in", folder)
    if outdated > 0:
        print(outdated, "left out: their words were corrected afterwards and not recorded again")

    fixes = json.loads(secret_request("/rest/v1/reading_lines?select=text,fixed&fixed=not.is.null&order=id"))
    rows = "".join(f"{fix['text']}\t{fix['fixed']}\n" for fix in fixes)
    (folder / "corrected_lines.tsv").write_text(rows, encoding="utf-8")
    print(len(fixes), "corrected lines in corrected_lines.tsv")


def main():
    load_env()
    for name in ["SUPABASE_URL", "SUPABASE_SECRET_KEY"]:
        if os.getenv(name, "") == "":
            sys.exit("Set " + name + " in .env first.")

    command = sys.argv[1] if len(sys.argv) > 1 else ""
    if command == "admin" or command == "reader":
        if len(sys.argv) != 3:
            sys.exit("Usage: python supabase_setup.py " + command + " name@example.com")
        give_access(command + "s", sys.argv[2])
        return
    if command == "lines":
        upload_lines()
        return
    if command == "recordings":
        download_recordings()
        return

    token = os.getenv("VOICE_TOKEN", "")
    if token != "":
        upsert("settings", [{"key": "voice_token", "value": token}], "key", update=True)

    if len(sys.argv) < 2 or sys.argv[1] != "voice":
        examples = []
        for row in read_dataset("hassaniya_examples.jsonl"):
            examples.append({"hassaniya": row["hassaniya"], "source": row["source"]})
        upsert("examples", examples, "hassaniya")

        upsert("proverbs", read_dataset("hassaniya_proverbs.jsonl"), "proverb", update=True)

        words = []
        for line in (HERE / "words.tsv").read_text(encoding="utf-8-sig").splitlines():
            if "\t" in line:
                hassaniya, meaning = line.split("\t", 1)
                words.append({"hassaniya": hassaniya.strip(), "meaning": meaning.strip()})
        upsert("words", words, "hassaniya", update=True)

        fixes = []
        for line in (HERE / "corrections.tsv").read_text(encoding="utf-8-sig").splitlines():
            if "\t" in line:
                wrong, right = line.split("\t", 1)
                fixes.append({"wrong": wrong.strip(), "right_text": right.strip(), "approved": True})
        upsert("corrections", fixes, "wrong,right_text", update=True)

    voice = os.getenv("VOICE_SERVER_URL", "").strip().rstrip("/")
    if voice == "":
        print("No VOICE_SERVER_URL in .env: Hassan will use the Gemini backup voice.")
    else:
        upsert("settings", [{"key": "voice_url", "value": voice}], "key", update=True)


if __name__ == "__main__":
    main()
