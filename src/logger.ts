
// Journal (logs) en français. Les secrets (jetons, clés) sont masqués automatiquement.
type Niveau = "debug" | "info" | "warn" | "error";
const ordre: Record<Niveau, number> = { debug: 0, info: 1, warn: 2, error: 3 };
const etiquettes: Record<Niveau, string> = { debug: "DEBUG", info: "INFO", warn: "ATTENTION", error: "ERREUR" };
let niveauActuel: Niveau = "info";

export function definirNiveauLog(n: string): void {
  if (n === "debug" || n === "info" || n === "warn" || n === "error") niveauActuel = n;
}

export function masquer(texte: string): string {
  return texte
    .replace(/(access_token=|key=|client_secret=)[^&\s"']+/gi, "$1***")
    .replace(/EA[A-Za-z0-9]{40,}/g, "EA***")
    .replace(/AIza[0-9A-Za-z_-]{30,}/g, "AIza***");
}

function ecrire(niveau: Niveau, message: string, details?: unknown): void {
  if (ordre[niveau] < ordre[niveauActuel]) return;
  let suite = "";
  if (details !== undefined) {
    try {
      suite = " " + (typeof details === "string" ? details : JSON.stringify(details));
    } catch {
      suite = " " + String(details);
    }
  }
  const ligne = masquer(`[${new Date().toISOString()}] ${etiquettes[niveau]} - ${message}${suite}`);
  if (niveau === "error") console.error(ligne);
  else if (niveau === "warn") console.warn(ligne);
  else console.log(ligne);
}

export const journal = {
  debug: (m: string, d?: unknown) => ecrire("debug", m, d),
  info: (m: string, d?: unknown) => ecrire("info", m, d),
  warn: (m: string, d?: unknown) => ecrire("warn", m, d),
  error: (m: string, d?: unknown) => ecrire("error", m, d),
};
