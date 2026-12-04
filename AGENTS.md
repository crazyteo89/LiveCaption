<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->
- Transcription uses Groq Whisper via src/lib/transcribe.functions.ts (called from the browser; VITE_GROQ_API_KEY injected at build by the GitHub Pages workflow) with the original pipeline: whisper-large-v3 (full model, user chose it over turbo for Italian quality; falls back to turbo only on 429), 10 s MediaRecorder chunks that each record 1 s longer and overlap the next (user approved overlap so words are not cut; dropOverlap removes the repeated words; results are applied in chunk order), getUserMedia({ audio: true }), only the short Italian punctuation prompt PUNCTUATION_PROMPT_IT (user approved it on 2026-12-02 because Whisper returned no punctuation; echoes of it are filtered), plus the user's glossary (user asked 2026-12-03 because Groq misheard technical terms: «Glossario» button opens a Dialog, one term per line or comma-separated, saved in localStorage lc-glossario, src/lib/glossary.ts appends the terms after the punctuation prompt, or alone for other languages; the dialog shows estimated tokens (estimateTokens, calibrated on the real Whisper tokenizer, ~10% over) and terms that push the whole prompt, punctuation sentence included, past Groq's 224-token limit are kept but not sent; an echo made only of glossary terms is filtered), no RMS gating changes. Why: the user found later tweaks to audio capture, chunking, prompts and filtering lowered quality; do not reintroduce them without asking. Web Worker timers are allowed only to keep the existing meter sampling and chunk boundaries running in background tabs, without changing the audio algorithm.
- Additions kept on top of the original pipeline: the usage indicator (src/lib/usage.ts) and the Whisper hallucination filter (src/lib/whisper-filter.ts, user confirmed it works well).
- The transcript lives only in memory: a reload starts empty (user chose no autosave).
- Line breaks are display-only (src/lib/line-break.ts): new line at a sentence end followed by a ≥700 ms pause, always after a ≥1.5 s pause, at the first sentence end once a line passes ~220 chars (~3 lines), after a ≥700 ms pause even without punctuation once the line has ≥60 chars, and always past ~330 chars. Pauses come from Whisper segment timings and from pauseDetector (meter threshold relative to background noise, display-only; the 0.25 send gate is unchanged); the audio pipeline is untouched.
- While a chunk records, browser SpeechRecognition shows a muted inline preview that Whisper's text replaces; its errors never affect recording. Its text enters segs only as the last fallback, when Groq fails for that chunk even with turbo (user asked for this chain: full → turbo → browser), with a toast. On stop the recognizer is aborted and its late results are ignored, so the last chunk still goes to Groq and its text replaces the preview.
- Voices (user asked 2026-12-02, browser-only, no external service): the «Voci» toggle (on by default since the user asked; turning it off is saved in localStorage lc-voci) lazily loads onnx-community/wespeaker-voxceleb-resnet34-LM (fp32, ~26 MB) with @huggingface/transformers; src/lib/voice-embed.ts embeds each Whisper part ≥1 s from the chunk audio, src/lib/speakers.ts clusters them online (cosine ≥0.45, max 6 voices (user asked 2026-12-03, was 4); a new voice opens only from a piece ≥3 s (user asked 2026-12-04: two words gave an unreliable print); a shorter piece unlike all voices gets -1, a shorter one like an existing voice still goes to it; once 6 exist, a voice unlike all of them gets speaker -1 = UNKNOWN_VOICE: gray line, no color, centroids untouched). Lines get a speaker, a new line starts when the speaker changes, and lines are colored (--speaker-1..6) as soon as one voice exists (user asked 2026-12-04: with one voice the chips and color must stay). If the model fails, text arrives without colors. With at least one voice a legend next to «Trascrizione» shows one chip per voice in its color; clicking a chip renames it inline (Enter/blur saves, Esc cancels, empty = back to «Voce N»). Voices (centroids, counts) and names are saved in localStorage lc-voci-salvate and reloaded at start (user asked 2026-12-03, replacing the earlier memory-only choice); one profile only. Cancella opens an AlertDialog (user chose it 2026-12-03): «Svuota testo» clears text and timer but keeps voices, centroids and names; «Reset completo» also resets voices and names and deletes the saved ones. The × on a chip deletes that voice after a confirm (user asked 2026-12-03, to free a slot filled by a misheard voice): its centroid becomes null so the slot is free for the next new voice, other voices keep their number and color, its name is cleared, and its lines (also chunks still queued) become -1 «Voce sconosciuta», in export too. The merge icon on a chip (user asked 2026-12-04, same person recognized as two voices) opens a Dialog to pick the voice that stays: mergeVoices averages the two centroids weighted by counts (capped at 20 like assignVoice), sums the counts and frees the merged slot; its lines (also queued chunks) take the kept voice, which keeps its name or takes the merged one's if it had none. Export .txt and Copia write the name, or «Voce N:» (or «Voce sconosciuta:» for -1), at each speaker change when at least two voices exist (transcriptText(segs, voiceCount, names) in speakers.ts).
- The transcript view follows new text only while the user is at the bottom (src/lib/follow-scroll.ts); scrolling up stops it and shows «Torna in fondo». Text size starts at the minimum, 18 (user asked 2026-12-03).
