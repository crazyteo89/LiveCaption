# Migliorare la qualità della trascrizione

## Perché è peggiorata (ipotesi da verificare)
- L'audio viene tagliato a 5 secondi esatti, anche a metà parola. Whisper riceve ogni pezzo senza sapere cosa c'era prima, quindi la parola tagliata esce sbagliata o sparisce.
- Prima ogni pezzo andava su una riga sua e i tagli si notavano meno; ora i pezzi sono uniti nella stessa frase, quindi gli errori ai bordi saltano all'occhio.
- Ieri ho abbassato la soglia del silenzio: ora partono anche pezzi con solo rumore o voce lontana, che Whisper trascrive male o scarta in parte.

## Cosa cambio
1. **Taglio sulle pause, non a orologio**: il pezzo si chiude alla prima breve pausa dopo almeno 4 secondi, con un massimo di 12 secondi. Così nessuna parola viene spezzata.
2. **Contesto a Whisper**: con ogni pezzo invio le ultime frasi già trascritte, così capisce l'argomento, i nomi e la punteggiatura e continua la frase in modo coerente.
3. **Soglia del silenzio rivista**: la riporto a un valore intermedio, così il rumore di fondo non viene inviato ma la voce bassa sì.
4. L'andare a capo resta legato alle pause vere (700 ms), come ora.

Il consumo resta simile o scende leggermente (pezzi un po' più lunghi, meno invii).

## Dettagli tecnici
- `src/routes/index.tsx`: `recordChunk` usa il meter RMS (bg-timer) per fermare il MediaRecorder quando, dopo `MIN_CHUNK_MS=4000`, si rilevano ~300 ms sotto soglia; stop forzato a `MAX_CHUNK_MS=12000`. `recordUsage` usa la durata reale del pezzo.
- `src/lib/transcribe.functions.ts`: nuovo campo `prompt` (ultimi ~200 caratteri del transcript, troncati) passato come `prompt` a Groq.
- `src/lib/audio-level.ts`: `SILENCE_RMS` alzato da 0.012 a ~0.018; test aggiornati.
- Test per la logica di chiusura del pezzo (min/pausa/max).
- AGENTS.md: sostituisco la regola dei "blocchi a durata fissa".
