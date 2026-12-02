# Migliorare a capo e qualità, prendendo Maestra come riferimento

## Come fa Maestra (in breve)
- Usa un motore di trascrizione **in streaming**: l'audio scorre senza tagli fissi, quindi nessuna parola viene spezzata a metà e il modello vede sempre il contesto.
- Gli "a capo" non dipendono dal volume del microfono: il motore restituisce frasi complete con punteggiatura e tempi per parola, e l'app va a capo **a fine frase** (punto, punto interrogativo) e quando c'è una pausa tra le parole.
- È un servizio a pagamento: la stessa cosa con un motore streaming (es. Deepgram, AssemblyAI) costerebbe. Restando gratis, possiamo avvicinarci molto.

## Cosa cambia per te
1. **A capo come Maestra**: si va a capo a fine frase (dopo ". ? !") quando segue una pausa, e comunque dopo una pausa lunga; frasi molto lunghe vengono chiuse al primo punto dopo circa 3 righe. Non dipende più solo dall'inizio del blocco da 10 secondi, motivo per cui oggi non spezza mai.
2. **Qualità migliore**: oggi uso la versione "veloce" del modello (turbo). Passo alla versione completa, più precisa in italiano, sempre gratuita sullo stesso account (limite giornaliero un po' più basso, che vedrai nell'indicatore Consumo).
3. Registrazione, blocchi da 10 s, microfono, filtro "Grazie" e anteprima restano identici.

## Dettagli tecnici
- `src/lib/transcribe.functions.ts`: model `whisper-large-v3` al posto di `whisper-large-v3-turbo`; aggiungere `timestamp_granularities[]=segment` (già verbose_json). Nessun prompt.
- `src/lib/line-break.ts`: nuova funzione `splitSentences(parts, pauses)` che divide il testo di un blocco su: gap tra segmenti ≥ 700 ms, oppure fine frase (`/[.?!…]$/`) seguita da gap ≥ 300 ms o da pausa del meter; riga corrente oltre ~250 caratteri si chiude alla prossima punteggiatura finale. Il primo pezzo di un blocco si unisce all'ultima riga salvo `startsNewLine` o riga precedente terminata con punteggiatura + pausa iniziale.
- `src/routes/index.tsx`: usare `splitSentences` dove oggi si usa `appendText`/`splitAtPauses`; solo display, pipeline audio invariata.
- Test in `src/test/line-break.test.ts`: fine frase + pausa → nuova riga; frase senza punto → stessa riga; riga lunga chiusa al punto.
- AGENTS.md: registrare il modello scelto e la regola di a capo.

## Opzionale (non incluso)
- Motore streaming a pagamento tipo Maestra, se un giorno vorrai la qualità identica.
