# Trascrizione che non si perde righe

## Cosa è successo (dal codice attuale)
1. **Pagina in secondo piano = tutto scartato.** Il controllo del volume gira solo mentre la pagina è visibile (il browser lo mette in pausa quando cambi scheda o app). Senza quel controllo ogni blocco sembra "silenzio" e non viene mai inviato. È quasi certamente la causa principale.
2. **Microfono staccato = ascolto morto.** Quando scolleghi il microfono, la registrazione si ferma ma l'app continua a mostrare «Ascolto attivo»; quando lo ricolleghi non riparte da sola.
3. **Voce bassa = blocchi saltati.** La soglia del silenzio è fissa; con un ingresso debole alcuni blocchi parlati vengono scartati.
4. Nessun avviso quando succede una di queste cose, quindi non te ne accorgi.

## Cosa cambio
- Misurare il volume in modo che funzioni anche con la pagina in secondo piano, e decidere "silenzio sì/no" sull'audio del blocco stesso.
- Tempo dei blocchi gestito in modo che non si allunghi quando la pagina non è visibile.
- Se l'ingresso audio sparisce: avviso chiaro e ripresa automatica quando torna (o sul microfono predefinito), senza perdere il testo.
- Soglia del silenzio più bassa; il filtro sulle frasi inventate resta.
- Piccolo avviso se per molto tempo nessun blocco viene inviato mentre si ascolta.

## Dettagli tecnici
- Sostituire il loop requestAnimationFrame per il picco con un campionamento via setInterval su AnalyserNode (getFloatTimeDomainData, RMS), separato dal meter visivo; resume() dell'AudioContext su visibilitychange.
- Usare un unico MediaRecorder con `start(CHUNK_MS)` non va (chunk webm senza header): mantenere stop/restart ma con Date-based timeout e ripresa su `track.onended` / `devicechange`.
- `track.onended` → stato "reconnecting", nuovo getUserMedia con retry, poi recordChunk sul nuovo stream; try/catch su recordChunk in onstop.
- Test per la decisione "blocco silenzioso" (soglia RMS) in src/test.
