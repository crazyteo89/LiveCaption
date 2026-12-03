// Soglia in px entro cui la vista si considera già in fondo.
export const BOTTOM_SLACK = 40;

/** Decide se seguire il testo nuovo: smette quando l'utente sale, riprende quando torna in fondo. */
export function nextFollow(prev: boolean, top: number, lastTop: number, height: number, view: number): boolean {
  if (height - top - view <= BOTTOM_SLACK) return true;
  // Lo scroll animato verso il basso non deve spegnere il seguimento.
  return top < lastTop ? false : prev;
}
