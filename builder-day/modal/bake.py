"""Runs once while the Modal image is built: downloads the voice models into the image, so a cold start only loads them."""
from huggingface_hub import snapshot_download

import hassaniya_omnivoice as hv

snapshot_download(hv.BASE_REPO, revision=hv.BASE_REV)
hv.download_voice("zein")
print("models baked into the image")
