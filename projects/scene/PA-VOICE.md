# Company PA

**Mac** is the default. It uses an installed English voice with a slightly lower pitch and slower cadence. The speaker starts or stops the schedule. **PA demo** plays one line without enabling the schedule. Both modes show captions and pause when the scene is hidden.

**ElevenLabs** selects **Relay Six**, an original facility announcer. The concept is a courteous machine issuing absurd instructions with complete composure. The preset uses the stock Sarah voice, English speech, measured robotic delivery, high stability and reduced similarity. The brief intercom click is synthesized locally. The scene does not record a microphone.

## Play and prepare clips

1. Select **ElevenLabs**. Selecting a voice does not generate speech.
2. Click **PA demo**. A saved clip plays immediately. If none exists, review the exact line in the dialog. **Cancel** stops the demo. **Generate once** sends that line for speech synthesis and may consume credits. Stopping playback cannot reverse a submitted charge.
3. Turn on the speaker for scheduled announcements. The schedule only reads saved clips. Missing clips appear as captions. Each click on **PA demo** may pick a different line.

The shared settings store holds `pa.voice`, `pa.voiceId`, `pa.volume` (0–1), `pa.minSeconds` and `pa.maxSeconds`. Defaults are Mac, Sarah, 0.65 and a two-to-five-minute interval. The speaker starts off. Switching voices stops playback and turns off the schedule.

## Local setup and limits

For new clips the server checks `ELEVENLABS_API_KEY` in the process environment, then in an owner-only `.env` at the catalog root, then in the same type of file at `~/projects/scratchpad/.env`. Keep the credential private on the server. macOS Python 3 and `afconvert` handle the single speech request and verify MP3 decoding. Saved clips work without a key.

The client posts only a line index, voice ID and cache flag to the local Company PA route. The server checks the approved script and uses a single speech-only endpoint. No prompts, ticket text, project names or activity logs are included. To change the script, review the whole array in `src/pa-lines.json` and update the digest of its compact JSON in `server/pa-voice.mjs`. Increment the preset version if the delivery or model changes.

The private working cache lives at `~/projects/scratchpad/voice-and-audio-outputs/private/clay-company-pa/speech.sqlite`. It stores MP3 data keyed by preset, voice and line, plus attempt timestamps. Keep this file out of Git. The server admits one generation at a time and reserves up to ten attempts across voices in a rolling 24 hours. Failed attempts count. A failed line cannot be retried with the same preset and voice for 24 hours. These limits count attempts, not currency. There are no automatic retries.

## Verify without using credits

Run `node --experimental-strip-types --test projects/scene/test/{company-pa,pa-voice}.test.mjs` at the catalog root. The tests use simulated speech, requests, audio playback and an isolated cache. They do not verify the live voice or account access.
