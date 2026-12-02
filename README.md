# LiveCaption

Trascrizione vocale live nel browser (Groq Whisper). Nata su Lovable, ora pubblicata come sito statico su GitHub Pages.

## Sviluppo

```sh
bun install
bun run dev
```

Per la trascrizione serve `VITE_GROQ_API_KEY` in un file `.env.local` (non versionato).

## Deploy

Ogni push su `main` esegue test e build e pubblica su GitHub Pages (`.github/workflows/deploy.yml`).
La chiave Groq va salvata nei secret della repo come `VITE_GROQ_API_KEY`: finisce nel JavaScript pubblicato, quindi è leggibile da chi visita il sito.

## Stack

- React + TanStack Router (SPA)
- Vite
- TypeScript
- Tailwind CSS
