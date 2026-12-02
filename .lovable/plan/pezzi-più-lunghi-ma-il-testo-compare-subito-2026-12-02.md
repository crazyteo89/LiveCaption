# Pezzi più lunghi, ma il testo compare subito

## Cosa cambia per te
- L'audio viene mandato a pezzi da **10 secondi**, così la trascrizione è più precisa.
- Mentre il pezzo si registra, la frase compare **subito, parola per parola**, in grigio chiaro. La scrive il riconoscimento vocale gratuito del browser, quello della primissima versione.
- Quando arriva il testo del pezzo, quello grigio viene **sostituito** dalla versione precisa, nella stessa riga.
- Copia ed export contengono solo il testo preciso, mai quello provvisorio.
- Andare a capo resta legato alle pause.
- Se il browser non ha il riconoscimento gratuito (per esempio Firefox), tutto funziona come ora, solo senza l'anteprima.

## Dettagli tecnici
- `src/routes/index.tsx`: `CHUNK_MS` passa da 5000 a 10000. `recordUsage` resta calcolato su `CHUNK_MS`.
- Anteprima: istanza `webkitSpeechRecognition`/`SpeechRecognition` con `continuous` e `interimResults`, avviata e fermata insieme all'ascolto e riavviata su `onend` finché si ascolta. Una sua `onerror` non blocca mai la registrazione.
- Stato `preview`: testo finale e provvisorio del riconoscimento dall'inizio del pezzo corrente. Si azzera alla chiusura del pezzo e si sostituisce quando arriva la risposta di Whisper.
- Rendering: `preview` appare inline in fondo all'ultima riga, con uno stile attenuato, prima di «…» e del cursore. Non va in `segs` né in `toText`.
- La pipeline dell'audio inviato a Whisper (MediaRecorder, filtro, logica dell'andare a capo) non cambia.
- AGENTS.md: aggiorno la regola dei 5 secondi e aggiungo quella dell'anteprima.
