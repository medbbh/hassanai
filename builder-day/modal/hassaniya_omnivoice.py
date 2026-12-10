"""OmniVoice + a Hassaniya LoRA (SAWT RIM v3 or zein114/Hassaniya-TTS).

Used by the Colab and Modal voice servers.
Best on a GPU. On CPU it works but each line can take a while.
"""
import glob
import os

import numpy as np

BASE_REPO = "k2-fsa/OmniVoice"
BASE_REV = "3fc979d1cd72492cd679c5ac2611e0d7ac047ba1"  # the commit SAWT was trained on
SAMPLE_RATE = 24000
# Said once to create a designed voice; every later line copies that recording.
ANCHOR_TEXT = "السلام عليكم، أنا بيبو، روبو صغير من انواكشوط، شنهي اخبارك اليوم؟"

VOICES = {
    "sawt": ("oubeida/sawt-rim-hassaniya", ["main", "v3"]),  # same adapter; only main has a reference clip
    "zein": ("zein114/Hassaniya-TTS", ["main"]),
}


def download_voice(voice):
    from huggingface_hub import snapshot_download

    repo, revisions = VOICES[voice]
    last_error = None
    for revision in revisions:
        try:
            folder = snapshot_download(repo, revision=revision)
            print("[voice]", repo, "revision", revision, flush=True)
            return folder
        except Exception as error:
            last_error = error
    raise RuntimeError("Could not download " + repo + ": " + str(last_error))


def find_adapter(folder):
    configs = glob.glob(os.path.join(folder, "**", "adapter_config.json"), recursive=True)
    if len(configs) == 0:
        raise RuntimeError("No adapter_config.json in " + folder)
    return os.path.dirname(configs[0])


def find_reference(folder):
    """A short reference clip (wav) and its transcript (txt) from the voice repo."""
    wavs = []
    for path in glob.glob(os.path.join(folder, "**", "*.wav"), recursive=True):
        if os.path.basename(path).lower() == "speech.wav":  # the long competition recording
            continue
        wavs.append(path)
    wavs.sort(key=lambda p: (0 if "ref" in p.lower() else 1, p))
    for wav in wavs:
        txt = os.path.splitext(wav)[0] + ".txt"
        if os.path.exists(txt):
            with open(txt, encoding="utf-8") as f:
                return wav, f.read().strip()
    return None, None


class HassaniyaVoice:
    def __init__(self, voice="sawt", num_step=32, speed=0.95, device=None,
                 ref_audio=None, ref_text=None, instruct=None, seed=1):
        """Whose voice speaks (the same one on every line):
        ref_audio + ref_text: clone this 3 to 10 s clip.
        instruct: describe the voice, e.g. "female, young adult". It is designed once
                  with this seed, then copied.
        neither: the voice repo's own reference clip."""
        import torch
        from omnivoice import OmniVoice

        if device is None:
            device = "cuda:0" if torch.cuda.is_available() else "cpu"
        dtype = torch.float16 if device.startswith("cuda") else torch.float32
        self.num_step = num_step
        self.speed = speed
        self.instruct = instruct

        folder = download_voice(voice)
        adapter_dir = find_adapter(folder)

        try:
            self.model = OmniVoice.from_pretrained(BASE_REPO, revision=BASE_REV, device_map=device, dtype=dtype)
        except TypeError:
            self.model = OmniVoice.from_pretrained(BASE_REPO, device_map=device, dtype=dtype)
        # SAWT/zein adapters also save audio_embeddings + audio_heads (modules_to_save),
        # so use OmniVoice's own LoRA loader, like SAWT's read_speech.py does.
        from omnivoice.utils.lora import load_lora_adapter
        self.model = load_lora_adapter(self.model, adapter_dir)
        self.model.eval()

        self.prompt = None
        if ref_audio is not None:
            self.use_reference(ref_audio, ref_text)
            self.description = "cloned clip"
        elif instruct is not None:
            wave = self.design(instruct, seed)
            self.use_reference((wave, SAMPLE_RATE), ANCHOR_TEXT)
            self.description = instruct + ", seed " + str(seed)
        else:
            wav, text = find_reference(folder)
            if wav is None:
                wav, text = find_reference(download_voice("sawt"))
            if wav is None:
                raise RuntimeError("No reference clip found for the voice")
            self.use_reference(wav, text)
            self.description = "repo reference"
        print("[voice] OmniVoice +", voice, "on", device, "|", self.description, flush=True)

    def design(self, instruct, seed, text=ANCHOR_TEXT):
        """Invent a voice from a description. Each seed gives a different voice."""
        import torch

        torch.manual_seed(seed)
        return self._generate(text=text, instruct=instruct)

    def use_reference(self, ref_audio, ref_text=None):
        """ref_audio: a file path or (waveform, sample_rate). ref_text None = auto-transcribe."""
        self.prompt = self.model.create_voice_clone_prompt(ref_audio=ref_audio, ref_text=ref_text)

    def say(self, text):
        return self._generate(text=text, voice_clone_prompt=self.prompt)

    def _generate(self, **kwargs):
        import torch

        with torch.no_grad():
            audio = self.model.generate(num_step=self.num_step, speed=self.speed, **kwargs)
        return np.asarray(audio[0], dtype=np.float32)
