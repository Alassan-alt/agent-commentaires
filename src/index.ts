
import "dotenv/config";
import { ErreurConfig, loadConfig, type Config } from "./config.js";
import { definirNiveauLog, journal } from "./logger.js";
import { creerApplication } from "./server.js";

let cfg: Config;
try {
  cfg = loadConfig();
} catch (err) {
  if (err instanceof ErreurConfig) {
    console.error("\n❌ " + err.message + "\n\nCorrigez votre fichier .env (voir .env.example) puis relancez.\n");
    process.exit(1);
  }
  throw err;
}
definirNiveauLog(cfg.logLevel);

const { app, store, agent, tiktok } = creerApplication(cfg);
const actives = Object.entries(cfg.plateformes).filter(([, v]) => v).map(([k]) => k).join(", ");
const serveur = app.listen(cfg.port, () => {
  journal.info("Agent démarré sur le port " + cfg.port + " - mode : " + cfg.mode + (cfg.dryRun ? " (TEST, aucun appel réseau)" : ""));
  journal.info("Plateformes activées : " + actives);
  journal.info("Page de validation : http://localhost:" + cfg.port + "/review  |  Webhook : /webhook");
  if (cfg.mode === "auto") journal.warn("MODE=auto : les réponses sont publiées SANS validation.");
});

// TikTok n'a pas toujours de webhook : on relit régulièrement les commentaires récents (sondage).
const arreterSondage = tiktok ? tiktok.demarrerSondage(agent) : () => {};

async function arret(signal: string): Promise<void> {
  journal.info("Arrêt demandé (" + signal + ")...");
  arreterSondage();
  serveur.close();
  await store.vider();
  process.exit(0);
}
process.on("SIGINT", () => void arret("SIGINT"));
process.on("SIGTERM", () => void arret("SIGTERM"));
process.on("unhandledRejection", (e) => journal.error("Promesse rejetée non gérée", String(e)));
