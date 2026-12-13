
// Lecture et vérification de la configuration (variables d'environnement, voir .env.example).
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export type Mode = "validation" | "auto";

export interface Config {
  mode: Mode;
  port: number;
  trustProxy: number;
  dryRun: boolean;
  logLevel: string;
  fuseau: string;

  plateformes: { facebook: boolean; instagram: boolean; tiktok: boolean; whatsapp: boolean };

  appSecret: string;
  verifyToken: string;
  graphVersion: string;
  graphBaseUrl: string;
  fbPageId: string;
  fbPageToken: string;
  igAccountId: string;
  igUsername: string;
  igToken: string;
  repondreAuxReponses: boolean;

  waPhoneNumberId: string;
  waToken: string;
  waContexteMessages: number;

  tiktokBusinessId: string;
  tiktokAccessToken: string;
  tiktokRefreshToken: string;
  tiktokClientId: string;
  tiktokClientSecret: string;
  tiktokBaseUrl: string;
  tiktokIntervalleMin: number;
  tiktokNbVideos: number;
  tiktokVideoIds: string[];
  tiktokAgeMaxHeures: number;
  tiktokJetonsFichier: string;

  geminiApiKey: string;
  geminiModel: string;
  geminiBaseUrl: string;
  geminiIntervalleMs: number;
  geminiRetryBaseMs: number;
  promptSysteme: string;
  maxCaracteres: number;

  reviewUser: string;
  reviewPassword: string;
  dataFile: string;
  autoMaxParHeure: number;
  limiteWebhookParMinute: number;
  limiteReviewParMinute: number;
}

export class ErreurConfig extends Error {
  constructor(public problemes: string[]) {
    super("Configuration invalide :\n - " + problemes.join("\n - "));
  }
}

function bool(v: string | undefined, defaut: boolean): boolean {
  if (v === undefined || v.trim() === "") return defaut;
  return ["1", "true", "vrai", "oui", "yes", "on"].includes(v.trim().toLowerCase());
}

function entier(v: string | undefined, defaut: number): number {
  if (v === undefined || v.trim() === "") return defaut;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : defaut;
}

function lireTexteFichier(chemin: string): string | null {
  const complet = path.resolve(chemin);
  if (!existsSync(complet)) return null;
  return readFileSync(complet, "utf8");
}

/** Retire les lignes de commentaire (# ...) d'un fichier texte. */
function sansCommentaires(texte: string): string {
  return texte
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith("#"))
    .join("\n")
    .trim();
}

export const PROMPT_PAR_DEFAUT =
  "Tu réponds aux commentaires des réseaux sociaux au nom de la marque, en français, " +
  "de façon polie et courte (1 à 3 phrases). N'invente jamais de prix ni d'information.";

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const problemes: string[] = [];
  const dryRun = bool(env.DRY_RUN, false);
  const modeBrut = (env.MODE ?? "validation").trim().toLowerCase();
  if (modeBrut !== "validation" && modeBrut !== "auto") {
    problemes.push("MODE doit valoir « validation » ou « auto » (valeur reçue : « " + modeBrut + " »).");
  }
  const mode: Mode = modeBrut === "auto" ? "auto" : "validation";

  const get = (k: string): string => (env[k] ?? "").trim();
  const exiger = (k: string, aide: string): string => {
    const v = get(k);
    if (!v && !dryRun) problemes.push(k + " est obligatoire : " + aide);
    return v;
  };

const explicite = (k: string): boolean | undefined => (get(k) === "" ? undefined : bool(env[k], false));

  const fbPageId = get("FB_PAGE_ID");
  const fbPageToken = get("FB_PAGE_ACCESS_TOKEN");
  const igAccountId = get("IG_ACCOUNT_ID");
  const igToken = get("IG_ACCESS_TOKEN") || fbPageToken;
  const waPhoneNumberId = get("WHATSAPP_PHONE_NUMBER_ID");
  const waToken = get("WHATSAPP_ACCESS_TOKEN");
  const ttBusinessId = get("TIKTOK_BUSINESS_ID");
  const ttAccess = get("TIKTOK_ACCESS_TOKEN");
  const ttRefresh = get("TIKTOK_REFRESH_TOKEN");
  const ttClientId = get("TIKTOK_CLIENT_ID");
  const ttClientSecret = get("TIKTOK_CLIENT_SECRET");

  // Chaque plateforme s'active avec ACTIVER_<PLATEFORME>=true/false.
  // Par défaut : Facebook et Instagram s'activent si leurs identifiants sont présents ; TikTok et WhatsApp restent désactivés ;
  // en mode DRY_RUN (test), tout est activé.
  const plateformes = {
    facebook: explicite("ACTIVER_FACEBOOK") ?? (dryRun ? true : Boolean(fbPageId && fbPageToken)),
    instagram: explicite("ACTIVER_INSTAGRAM") ?? (dryRun ? true : Boolean(igAccountId && igToken)),
    tiktok: explicite("ACTIVER_TIKTOK") ?? dryRun,
    whatsapp: explicite("ACTIVER_WHATSAPP") ?? dryRun,
  };
  const besoin = (condition: boolean, message: string): void => {
    if (!condition && !dryRun) problemes.push(message);
  };

  if (!plateformes.facebook && !plateformes.instagram && !plateformes.tiktok && !plateformes.whatsapp) {
    problemes.push(
      "Aucune plateforme activée : mettez ACTIVER_FACEBOOK, ACTIVER_INSTAGRAM, ACTIVER_TIKTOK et/ou ACTIVER_WHATSAPP à true " +
        "et renseignez les variables correspondantes.",
    );
  }
  const utiliseMeta = plateformes.facebook || plateformes.instagram || plateformes.whatsapp;
  let appSecret = "";
  let verifyToken = "";
  if (utiliseMeta) {
    appSecret = exiger("META_APP_SECRET", "« Secret de l'app » dans Paramètres > Général de votre app Meta.") || (dryRun ? "secret-test" : "");
    verifyToken = exiger("META_VERIFY_TOKEN", "choisissez un mot de passe quelconque, à recopier dans Meta.") || (dryRun ? "jeton-test" : "");
  }
  if (plateformes.facebook) {
    besoin(Boolean(fbPageId), "Facebook est activé : FB_PAGE_ID est obligatoire.");
    besoin(Boolean(fbPageToken), "Facebook est activé : FB_PAGE_ACCESS_TOKEN est obligatoire.");
  }
  if (plateformes.instagram) {
    besoin(Boolean(igAccountId), "Instagram est activé : IG_ACCOUNT_ID est obligatoire.");
    besoin(Boolean(igToken), "Instagram est activé : IG_ACCESS_TOKEN (ou FB_PAGE_ACCESS_TOKEN) est obligatoire.");
  }
  if (plateformes.whatsapp) {
    besoin(Boolean(waPhoneNumberId), "WhatsApp est activé : WHATSAPP_PHONE_NUMBER_ID est obligatoire.");
    besoin(Boolean(waToken), "WhatsApp est activé : WHATSAPP_ACCESS_TOKEN est obligatoire.");
  }
  if (plateformes.tiktok) {
    besoin(Boolean(ttBusinessId), "TikTok est activé : TIKTOK_BUSINESS_ID est obligatoire.");
    besoin(
      Boolean(ttAccess || (ttRefresh && ttClientId && ttClientSecret)),
      "TikTok est activé : renseignez TIKTOK_ACCESS_TOKEN, ou TIKTOK_REFRESH_TOKEN + TIKTOK_CLIENT_ID + TIKTOK_CLIENT_SECRET.",
    );
  }

  const geminiApiKey = exiger("GEMINI_API_KEY", "clé gratuite à créer sur https://aistudio.google.com/apikey");

  const reviewPassword = get("REVIEW_PASSWORD");
  if (reviewPassword.length < 8) problemes.push("REVIEW_PASSWORD est obligatoire (8 caractères minimum) : il protège la page de validation.");
  if (reviewPassword === "changez-moi-svp") {
    problemes.push("REVIEW_PASSWORD a encore la valeur d'exemple : choisissez votre propre mot de passe.");
  }

  const fichierPrompt = get("PROMPT_FILE") || "config/prompt-systeme.txt";
  const fichierInfos = get("INFOS_FILE") || "config/infos-entreprise.txt";
  const promptBrut = get("SYSTEM_PROMPT") || lireTexteFichier(fichierPrompt) || PROMPT_PAR_DEFAUT;
  const infosBrut = lireTexteFichier(fichierInfos);
  const infos = infosBrut ? sansCommentaires(infosBrut) : "";
  const promptSysteme = promptBrut.trim() + (infos ? "\n\nINFORMATIONS VÉRIFIÉES (seules sources autorisées pour les faits) :\n" + infos : "");

  if (problemes.length > 0) throw new ErreurConfig(problemes);

  return {
    mode,
    port: entier(env.PORT, 3000),
    trustProxy: entier(env.TRUST_PROXY, 0),
    dryRun,
    logLevel: get("LOG_LEVEL") || "info",
    fuseau: get("FUSEAU_HORAIRE") || "Africa/Abidjan",

    plateformes,
    appSecret,
    verifyToken,
    graphVersion: get("GRAPH_API_VERSION") || "v25.0",
    graphBaseUrl: (get("GRAPH_BASE_URL") || "https://graph.facebook.com").replace(/\/+$/, ""),
    fbPageId,
    fbPageToken,
    igAccountId,
    igUsername: get("IG_USERNAME").replace(/^@/, "").toLowerCase(),
    igToken,
    repondreAuxReponses: bool(env.REPONDRE_AUX_REPONSES, false),

    waPhoneNumberId,
    waToken,
    waContexteMessages: Math.max(0, entier(env.WHATSAPP_MESSAGES_CONTEXTE, 6)),

    tiktokBusinessId: ttBusinessId,
    tiktokAccessToken: ttAccess,
    tiktokRefreshToken: ttRefresh,
    tiktokClientId: ttClientId,
    tiktokClientSecret: ttClientSecret,
    tiktokBaseUrl: (get("TIKTOK_BASE_URL") || "https://business-api.tiktok.com/open_api/v1.3").replace(/\/+$/, ""),
    tiktokIntervalleMin: Math.max(1, entier(env.TIKTOK_INTERVALLE_MIN, 5)),
    tiktokNbVideos: Math.max(1, entier(env.TIKTOK_NB_VIDEOS, 5)),
    tiktokVideoIds: get("TIKTOK_VIDEO_IDS").split(",").map((x) => x.trim()).filter(Boolean),
    tiktokAgeMaxHeures: Math.max(1, entier(env.TIKTOK_AGE_MAX_HEURES, 24)),
    tiktokJetonsFichier: get("TIKTOK_JETONS_FICHIER") || "data/tiktok-jetons.json",

    geminiApiKey,
    geminiModel: get("GEMINI_MODEL") || "gemini-3.5-flash-lite",
    geminiBaseUrl: (get("GEMINI_BASE_URL") || "https://generativelanguage.googleapis.com").replace(/\/+$/, ""),
    geminiIntervalleMs: entier(env.GEMINI_INTERVALLE_MS, 4000),
    geminiRetryBaseMs: entier(env.GEMINI_RETRY_BASE_MS, 5000),
    promptSysteme,
    maxCaracteres: Math.max(50, entier(env.MAX_CARACTERES, 500)),

    reviewUser: get("REVIEW_USER") || "admin",
    reviewPassword,
    dataFile: get("DATA_FILE") || "data/commentaires.json",
    autoMaxParHeure: entier(env.AUTO_MAX_PAR_HEURE, 30),
    limiteWebhookParMinute: entier(env.LIMITE_WEBHOOK_PAR_MINUTE, 300),
    limiteReviewParMinute: entier(env.LIMITE_REVIEW_PAR_MINUTE, 120),
  };
}
