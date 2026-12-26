"""Single-use, speech-only transport for the Company intercom."""
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

MAX_BYTES = 512 * 1024
LINES = Path(__file__).resolve().parents[1] / "src" / "pa-lines.json"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def read_stream(response, output):
    audio = bytearray()
    sent = 0
    while True:
        chunk = response.read1(8192)
        if not chunk:
            break
        audio.extend(chunk)
        if len(audio) > MAX_BYTES:
            raise ValueError()
        if len(audio) < 3:
            continue
        if not sent and not audio.startswith((b"ID3", b"\xff\xfb", b"\xff\xfa")):
            raise ValueError()
        output.write(audio[sent:])
        output.flush()
        sent = len(audio)
    if response.headers.get("Content-Length") and int(response.headers["Content-Length"]) != sent:
        raise ValueError()
    return bytes(audio)


def convert(data, output=None):
    voice = data["voiceId"]
    text = data["text"]
    if not re.fullmatch(r"[a-zA-Z0-9]{20}", voice) or not re.fullmatch(r"[!-~]+", data["key"]):
        raise ValueError()
    if not re.fullmatch(r"[A-Za-z0-9 ,.'?!-]{1,180}", text):
        raise ValueError()
    streaming = "model" in data
    if streaming:
        if data["model"] != "eleven_flash_v2_5" or "index" in data or output is None:
            raise ValueError()
        if not re.search(r"[a-zA-Z]", text) or re.search(r"[a-zA-Z0-9]{24}", text):
            raise ValueError()
    else:
        lines = json.loads(LINES.read_text(encoding="utf-8"))
        index = data["index"]
        if type(index) is not int or not 0 <= index < len(lines) or lines[index] != text:
            raise ValueError()
    payload = {
        "model_id": "eleven_flash_v2_5" if streaming else "eleven_v4", "language_code": "en",
        "text": text if streaming else "[deadpan] [measured robotic delivery] " + text,
        "voice_settings": {"stability": 1.0, "similarity_boost": 0.45},
    }
    path = "/stream" if streaming else ""
    request = Request(
        "https://api.elevenlabs.io/v1/text-to-speech/" + voice + path + "?output_format=mp3_44100_128",
        data=json.dumps(payload).encode("utf-8"), method="POST",
        headers={"Content-Type": "application/json", "Accept": "audio/mpeg", "xi-api-key": data["key"]},
    )
    with build_opener(ProxyHandler({}), NoRedirect()).open(request, timeout=12) as response:
        if response.status != 200 or response.headers.get_content_type() != "audio/mpeg":
            raise ValueError()
        audio = read_stream(response, output) if streaming else response.read(MAX_BYTES + 1)
    if not 1024 <= len(audio) <= MAX_BYTES:
        raise ValueError()
    verify_audio(audio)
    return b"" if streaming else audio


def verify_audio(audio):
    # Confirm macOS can actually decode the clip before handing it to the cache.
    cache = Path.home() / "projects/scratchpad/voice-and-audio-outputs/private/clay-company-pa"
    with tempfile.TemporaryDirectory(dir=cache) as folder:
        clip = Path(folder) / "speech.mp3"
        decoded = Path(folder) / "decoded.wav"
        clip.write_bytes(audio)
        subprocess.run(["/usr/bin/afconvert", "-f", "WAVE", "-d", "LEI16", str(clip), str(decoded)],
                       check=True, timeout=4, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if decoded.stat().st_size < 1024:
            raise ValueError()


if __name__ == "__main__":
    try:
        sys.stdout.buffer.write(convert(json.load(sys.stdin), sys.stdout.buffer))
    except Exception:
        # Never relay a provider response, credential or diagnostic.
        sys.exit(1)
