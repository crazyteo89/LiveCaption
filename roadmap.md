# Roadmap
- [x] Live captioner screen (Web Speech API, autoscroll, dock)
- [x] Speaker tags (Voce 1, Voce 2…) per phrase + .txt export with labels
- [x] Shorten automatic line-break pauses from 1500 ms to 700 ms while retaining free browser recognition.
- [x] Switch transcription to Groq Whisper (5 s chunks, one line per chunk)
- [x] Language auto-detect option (omit language param to Whisper)
- [x] Usage indicator for free transcription limits
- [x] Merge consecutive transcription chunks until a 700 ms pause starts a new line
- [x] Keep the pending indicator inline so audio chunks do not appear as separate lines.
- [x] Keep the original meter sampling and 10-second chunk timing running in background tabs.
