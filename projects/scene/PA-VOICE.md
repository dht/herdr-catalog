# Company PA

**Mac** is the default. It uses an installed English voice with a slightly lower pitch and slower cadence. The speaker starts or stops the schedule. **PA demo** plays one line without enabling the schedule. Both modes show captions and pause when the scene is hidden.

**ElevenLabs** selects **Relay Six**, an original facility announcer. The concept is a courteous machine issuing absurd instructions with complete composure. The preset uses the stock Sarah voice, English speech, measured robotic delivery, high stability and reduced similarity. The brief intercom click is synthesized locally. The scene does not record a microphone.

## Play and prepare clips

1. Select **ElevenLabs**. Selecting a voice does not generate speech.
2. Click **PA demo**. A saved clip plays immediately. If none exists, review the exact line in the dialog. **Cancel** stops the demo. **Generate once** sends that line for speech synthesis and may consume credits. Stopping playback cannot reverse a submitted charge.
3. Turn on the speaker for scheduled announcements. Scheduled script lines use saved clips or captions. Queued agent announcements ask before generating new speech. Each click on **PA demo** may pick a different line.

The shared settings store holds `pa.voice`, `pa.voiceId`, `pa.volume` (0–1), `pa.minSeconds` and `pa.maxSeconds`. Defaults are Mac, Sarah, 0.65 and a two-to-five-minute interval. The speaker starts off. Switching voices stops playback and turns off the schedule.

## Queued agent announcements

Only enqueue a **public English sentence** that is safe to read aloud and send to a speech service. Never include private messages, prompts, credentials, logs or ticket details. The queue accepts up to 180 characters of plain text. Its character checks cannot determine whether a sentence is confidential.

When the speaker is on, a visible, available scene claims one line at a time. Mac speaks it locally. ElevenLabs playback first asks the server for a saved clip using the claim ID. The server obtains the text from the local queue. On a miss, **Generate once** approves one paid request for the displayed line. The streaming handler defaults to cache-only playback. Only an explicit `cacheOnly: false` permits new generation.

The server sends the approved sentence, English language and voice settings to the ElevenLabs HTTP text-to-speech `/stream` endpoint using `eleven_flash_v2_5`. It forwards MP3 chunks as they arrive. Browsers supporting MP3 MediaSource can begin playback before the response finishes. Other browsers decode the complete response with Web Audio. This fallback reuses the same response and only runs before playback starts. The local queue in `private/pa-queue.sqlite` stores creation, claim, successful playback and dismissal times in milliseconds. A successful end event marks the row played. Dismissing a message records a separate outcome. Failures release the claim or allow its 90-second lease to expire. A lost acknowledgment can lead to a repeat. Each queue operation prunes settled history to the last 24 hours and at most 128 rows. The WebKit SQLite reader shows metadata under **PA queue**. It omits text and leases.

The server verifies the completed clip before caching it. If a listener disconnects, generation can still finish and be saved. A failed provider stream leaves no partial clip in the cache. Concurrent listeners for the same message share one generation.

## Local setup and limits

For new clips the server checks `ELEVENLABS_API_KEY` in the process environment, then in an owner-only `.env` at the catalog root, then in the same type of file at `~/projects/scratchpad/.env`. Keep the credential private on the server. macOS Python 3 and `afconvert` handle the single speech request and verify MP3 decoding. Saved clips work without a key.

For the built-in script, the client posts a line index, voice ID and cache flag to the local Company PA route. The server checks the approved script and uses the original `eleven_v4` preset. To change the script, review the whole array in `src/pa-lines.json` and update the digest of its compact JSON in `server/pa-voice.mjs`. Increment the preset version if the delivery or model changes.

The private working cache lives at `~/projects/scratchpad/voice-and-audio-outputs/private/clay-company-pa/speech.sqlite`. It stores MP3 data keyed by preset, voice and line, plus attempt timestamps. The streaming key includes the model so an agent message cannot replace a prepared script recording. Keep this file out of Git. The server admits one generation at a time and reserves up to ten attempts across voices in a rolling 24 hours. Failed attempts count. A failed line cannot be retried with the same preset and voice for 24 hours. These limits count attempts. Actual charges depend on the provider. The speech transport never retries a provider request.

## Verify without using credits

Run `node --experimental-strip-types --test projects/scene/test/{company-pa,pa-player,pa-voice}.test.mjs` at the catalog root. The tests use simulated speech, requests, audio playback and an isolated cache. They do not verify the live voice or account access.
