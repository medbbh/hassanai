"""Hassan's voice on Modal: OmniVoice + the zein Hassaniya LoRA, speaking in the cloned clip of the sister's voice.

Same /tts and /health as the Colab notebook. It runs only while someone is talking to Hassan and costs nothing
when idle. Deploy (from the repo root):

    python -m modal deploy builder-day/modal/voice_server.py

Keep one copy always ready (for a demo, so the first answer is not slow):  HASSAN_WARM=1 python -m modal deploy ...
Back to sleeping when idle: deploy again without HASSAN_WARM.

The secret "hassan-voice" holds VOICE_TOKEN. /tts needs it in the X-Voice-Token header, so nobody else can spend the credits.
"""
import os

import modal

HERE = os.path.dirname(os.path.abspath(__file__))
CLIP_FOLDER = os.path.join(HERE, "..", "..", "recording", "Bibo voice")  # not in git: it is her voice
WARM = os.environ.get("HASSAN_WARM") == "1"

OMNIVOICE = "omnivoice[lora] @ git+https://github.com/k2-fsa/OmniVoice.git@4d5ed0f0621507e8aebd4560bde316549e85c553"

image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("git", "ffmpeg", "libsndfile1")
    .pip_install(OMNIVOICE, "peft", "fastapi", "uvicorn", "soundfile", "huggingface_hub")
    .add_local_file(os.path.join(HERE, "hassaniya_omnivoice.py"), "/root/hassaniya_omnivoice.py", copy=True)
    .add_local_file(os.path.join(HERE, "bake.py"), "/root/bake.py", copy=True)
    .run_commands("cd /root && python bake.py")
    .add_local_file(os.path.join(CLIP_FOLDER, "bibo_ref.wav"), "/root/bibo_ref.wav")
    .add_local_file(os.path.join(CLIP_FOLDER, "bibo_ref.txt"), "/root/bibo_ref.txt")
)

app = modal.App("hassan-voice", image=image)


@app.cls(
    gpu="T4",
    secrets=[modal.Secret.from_name("hassan-voice")],
    min_containers=1 if WARM else 0,
    max_containers=2,
    scaledown_window=300,
    timeout=600,
)
class Voice:
    @modal.enter()
    def load(self):
        import sys
        import threading

        sys.path.insert(0, "/root")
        import hassaniya_omnivoice as hv

        with open("/root/bibo_ref.txt", encoding="utf-8") as file:
            ref_text = file.read().strip()
        self.voice = hv.HassaniyaVoice(voice="zein", num_step=32, speed=0.95,
                                       ref_audio="/root/bibo_ref.wav", ref_text=ref_text)
        self.lock = threading.Lock()

    @modal.asgi_app()
    def web(self):
        import io

        import soundfile
        from fastapi import Body, FastAPI, HTTPException, Request
        from fastapi.responses import Response

        api = FastAPI()
        token = os.environ["VOICE_TOKEN"]

        @api.get("/health")
        def health():
            return {"ok": True, "voice": "zein", "speaker": self.voice.description, "host": "modal"}

        @api.post("/tts")
        def tts(request: Request, payload: dict = Body(...)):
            if request.headers.get("x-voice-token") != token:
                raise HTTPException(status_code=401, detail="wrong token")
            text = str(payload.get("text", "")).strip()[:350]
            with self.lock:
                wave = self.voice.say(text)
            buffer = io.BytesIO()
            soundfile.write(buffer, wave, 24000, format="WAV", subtype="PCM_16")
            return Response(content=buffer.getvalue(), media_type="audio/wav",
                            headers={"X-Bibo-Voice": "zein, cloned clip, modal"})

        return api
