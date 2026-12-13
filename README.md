# 🤖 Agent de réponse aux commentaires et messages (Facebook, Instagram, TikTok, WhatsApp)

Un petit serveur **Node.js + TypeScript**, gratuit et auto-hébergé, qui :

1. reçoit chaque **nouveau commentaire** (Facebook, Instagram, TikTok) ou **message privé WhatsApp** ;
2. demande à l'IA **Google Gemini** (palier gratuit) de rédiger une réponse courte, polie, en français ;
3. **vous propose la réponse** sur une page web protégée par mot de passe : vous pouvez la modifier, puis cliquer sur **Publier** ou **Ignorer** (mode `validation`, recommandé) ;
4. ou bien la publie **directement** (mode `auto`, à utiliser avec prudence).

Chaque plateforme s'active séparément (`ACTIVER_FACEBOOK`, `ACTIVER_INSTAGRAM`, `ACTIVER_TIKTOK`, `ACTIVER_WHATSAPP`) : vous n'avez à configurer que celles que vous utilisez.

Les spams et les insultes sont repérés par l'IA et **ne reçoivent aucune réponse**. Les commentaires écrits par votre propre Page/compte sont ignorés (pas de boucle infinie).

> ❌ **X (Twitter) n'est pas inclus** : répondre via l'API de X est payant (il faut un abonnement à l'API).
>
> ⚠️ **WhatsApp = messages privés, pas des commentaires**, et **TikTok exige une app approuvée par TikTok** : lisez la section 4 avant de vous lancer.

---

## Sommaire

1. [Schéma de fonctionnement](#1-schéma-de-fonctionnement)
2. [Récupérer le projet en local](#2-récupérer-le-projet-en-local)
3. [Installation et essai en local (sans compte)](#3-installation-et-essai-en-local-sans-compte)
4. [Ce que chaque plateforme permet (et ce que ça coûte)](#4-ce-que-chaque-plateforme-permet-et-ce-que-ça-coûte)
5. [Obtenir une clé Gemini gratuite](#5-obtenir-une-clé-gemini-gratuite)
6. [Créer l'application Meta (Facebook / Instagram)](#6-créer-lapplication-meta-facebook--instagram)
7. [Récupérer les identifiants et le jeton de Page](#7-récupérer-les-identifiants-et-le-jeton-de-page)
8. [WhatsApp : configurer l'API WhatsApp Business Cloud](#8-whatsapp--configurer-lapi-whatsapp-business-cloud)
9. [TikTok : lire et répondre aux commentaires de vos vidéos](#9-tiktok--lire-et-répondre-aux-commentaires-de-vos-vidéos)
10. [Remplir le fichier .env](#10-remplir-le-fichier-env)
11. [Tester avec un tunnel (ngrok ou cloudflared)](#11-tester-avec-un-tunnel-ngrok-ou-cloudflared)
12. [Configurer le webhook chez Meta et abonner la Page](#12-configurer-le-webhook-chez-meta-et-abonner-la-page)
13. [Utiliser l'agent au quotidien](#13-utiliser-lagent-au-quotidien)
14. [Personnaliser le ton de l'IA](#14-personnaliser-le-ton-de-lia)
15. [Héberger gratuitement (et ses limites)](#15-héberger-gratuitement-et-ses-limites)
16. [Mode développement, mode Live et « App Review »](#16-mode-développement-mode-live-et--app-review)
17. [Sécurité et confidentialité](#17-sécurité-et-confidentialité)
18. [Dépannage](#18-dépannage)
19. [Organisation du code](#19-organisation-du-code)
20. [Mettre le projet sur votre GitHub](#20-mettre-le-projet-sur-votre-github)

---

## 1. Schéma de fonctionnement

```
Facebook / Instagram / WhatsApp ──(webhook signé par Meta)──►  POST /webhook ── vérifie X-Hub-Signature-256
TikTok ──(sondage toutes les X min, ou webhook facultatif /webhook/tiktok)──┐
                                                                            ▼
        ignore : vos propres messages/commentaires, likes, doublons, réponses imbriquées,
                 plateformes désactivées
                                                                            ▼
        Gemini (IA) ── « repondre » + texte   ou   « ignorer » (spam/insulte)
                                                                            ▼
        MODE=validation → page /review : vous relisez → [Publier] / [Ignorer]
        MODE=auto       → publication directe (plafonnée par AUTO_MAX_PAR_HEURE)
```

- Facebook : `POST /{id-du-commentaire}/comments` avec le jeton de la Page.
- Instagram : `POST /{id-du-commentaire}/replies`.
- WhatsApp : `POST /{phone-number-id}/messages` (dans les 24 h après le message du client).
- TikTok : `POST /business/comment/reply/create/` (TikTok API for Business).

---

## 2. Récupérer le projet en local

Une fois le projet publié sur votre GitHub (le dépôt prévu est `https://github.com/Alassan-alt/agent-commentaires`), sur votre ordinateur :

```bash
git clone https://github.com/Alassan-alt/agent-commentaires.git
cd agent-commentaires
npm install
cp .env.example .env     # sous Windows (invite de commandes) : copy .env.example .env
npm run dev
```

- Ouvrez ensuite <http://localhost:3000/review> (identifiant et mot de passe : `REVIEW_USER` / `REVIEW_PASSWORD` de votre `.env`).
- Avant de remplir de vrais identifiants, vous pouvez tout essayer avec `DRY_RUN=true` dans `.env` (voir section 3).
- Si le dépôt est **privé**, Git vous demandera de vous connecter à GitHub (ou utilisez `gh auth login` avec GitHub CLI).
- Le fichier `.env` (vos secrets) n'est **jamais** envoyé sur GitHub : il est dans `.gitignore`. Il faut donc le recréer sur chaque ordinateur avec `cp .env.example .env`.
- Pour mettre le projet à jour plus tard : `git pull` puis `npm install`.

---

## 3. Installation et essai en local (sans compte)

**Prérequis** : [Node.js](https://nodejs.org) version 20 ou plus récente (vérifiez avec `node -v`).

```bash
cd agent-commentaires
npm install
cp .env.example .env      # puis ouvrez .env dans un éditeur de texte
```

**Essai immédiat sans aucun compte** : dans `.env`, mettez seulement

```
DRY_RUN=true
REVIEW_PASSWORD=un-mot-de-passe-long
```

puis :

```bash
npm run build
npm start
```

Ouvrez <http://localhost:3000/review> (identifiant `admin` et votre mot de passe). En mode `DRY_RUN`, **aucun appel n'est fait vers Gemini, Meta, WhatsApp ni TikTok** : les réponses sont factices (`[TEST]`), toutes les plateformes sont activées en simulation et TikTok fournit deux commentaires de démonstration (dont un spam).

**Test automatique complet** (faux webhooks signés, page de validation, serveurs Gemini/Meta simulés) :

```bash
npm test
```

Autres commandes : `npm run typecheck` (vérification des types), `npm run dev` (démarre directement le code TypeScript et redémarre automatiquement quand vous le modifiez, sans `npm run build`).

---

## 4. Ce que chaque plateforme permet (et ce que ça coûte)

Informations relevées dans les documentations officielles de Meta et de TikTok (décembre 2026). Ces conditions changent : revérifiez avant de vous engager.

| | Facebook | Instagram | TikTok | WhatsApp |
| --- | --- | --- | --- | --- |
| **Quoi ?** | Commentaires sous les publications de votre Page | Commentaires sous vos publications | Commentaires sous **vos** vidéos | **Messages privés** de clients (pas des commentaires) |
| **Réception** | Webhook `feed` | Webhook `comments` | **Sondage** régulier (toutes les 5 min par défaut) ; webhook `comment.update` facultatif (jusqu'à 5 min de délai) | Webhook `messages` |
| **Réponse** | `POST /{id-commentaire}/comments` | `POST /{id-commentaire}/replies` | `POST /business/comment/reply/create/` | `POST /{phone-number-id}/messages`, **uniquement dans les 24 h** après le dernier message du client |
| **Accès** | App Meta + vous êtes administrateur de la Page | App Meta + compte Instagram professionnel relié à la Page ; webhooks possiblement soumis à App Review | **App TikTok API for Business approuvée** + formulaire « Accounts API » + autorisation de votre compte | App Meta + compte WhatsApp Business (API Cloud) + numéro dédié |
| **Coût** | Gratuit | Gratuit | Aucun tarif indiqué dans la documentation consultée ; l'approbation est obligatoire | Messages **reçus** gratuits. Réponses « service » : **1 000 gratuites par mois et par numéro**, payantes ensuite (tarif selon le pays) |

Sources : <https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-pages>, <https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-instagram/>, <https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks/components/>, <https://developers.facebook.com/docs/whatsapp/pricing>, <https://business-api.tiktok.com/portal/docs/manage-comments-on-owned-tiktok-videos/v1.3>, <https://business-api.tiktok.com/portal/docs/comment-update-event/v1.3>, <https://business-api.tiktok.com/portal/docs/accounts-api-overview/v1.3>.

### Points d'honnêteté importants

- **WhatsApp** : c'est une messagerie privée. Le client écrit, l'agent propose une réponse (avec les derniers échanges comme contexte). Si la fenêtre de 24 h est fermée, WhatsApp interdit la réponse libre : seul un « modèle de message » approuvé peut être envoyé (non géré par cet agent). Depuis le 1ᵉʳ octobre 2026, Meta facture de nouveau les messages « service » au-delà de 1 000 par mois et par numéro ; la tarification dépend du pays du client.
- **WhatsApp et l'IA** : les conditions de WhatsApp Business interdisent depuis le 15 janvier 2026 les assistants IA « généralistes » ; un agent de **service client** pour votre activité reste autorisé (c'est le cas ici). Gardez des réponses centrées sur votre activité.
- **TikTok** : l'API qui permet de lire et de répondre aux commentaires de vos vidéos fait partie de l'« Accounts API » de **TikTok API for Business**. Elle n'est pas ouverte à tout le monde : votre app doit être **approuvée** par TikTok (vous devez remplir un formulaire de demande d'accès « Accounts API » et décrire votre usage), et le propriétaire du compte doit autoriser l'app. Le délai et les chances d'approbation ne sont pas garantis. Les anciennes API « Display » et « Research » de TikTok ne permettent pas de répondre aux commentaires.
- **TikTok : ce qui n'a pas pu être vérifié** : la documentation ne précise pas clairement quels types de compte TikTok (personnel, avec accès avancé, Business vérifié) peuvent utiliser l'API de commentaires. Si votre compte ou votre app n'est pas accepté, vous pouvez quand même garder TikTok désactivé : l'agent fonctionne très bien avec les autres plateformes.

---

## 5. Obtenir une clé Gemini gratuite

1. Allez sur <https://aistudio.google.com/apikey> et connectez-vous avec un compte Google.
2. Cliquez sur **Créer une clé API** (« Create API key »).
3. Copiez la clé dans `.env` : `GEMINI_API_KEY=...`

Le modèle par défaut est `gemini-3.5-flash-lite` (`GEMINI_MODEL`). **Les noms de modèles changent souvent** : si vous obtenez une erreur « model not found » ou « deprecated », ouvrez <https://ai.google.dev/gemini-api/docs/models> et choisissez un modèle *Flash* ou *Flash-Lite* indiqué comme gratuit sur <https://ai.google.dev/gemini-api/docs/pricing>.

⚠️ Limites du palier gratuit : nombre de requêtes par minute et par jour limité (variable selon le modèle, et Google les modifie régulièrement). L'agent espace ses appels (`GEMINI_INTERVALLE_MS`) et réessaie en cas d'erreur 429. Si le quota est dépassé, le commentaire reste dans votre page avec le message « L'IA n'a pas pu proposer de réponse » et vous pouvez écrire la réponse vous-même.

---

## 6. Créer l'application Meta (Facebook / Instagram)

> Meta modifie souvent l'apparence de son tableau de bord : les libellés peuvent différer légèrement, mais les étapes restent les mêmes.

### Prérequis côté Facebook / Instagram

- Un **compte Facebook personnel** qui est **administrateur** de la Page.
- Une **Page Facebook** (pas seulement un profil).
- Pour Instagram : un compte **Professionnel (Business) ou Créateur**, **relié à la Page Facebook** (Instagram → Paramètres → Compte → Passer à un compte professionnel, puis « Page connectée » / « Centre de comptes »). Un compte Instagram personnel ne fonctionne pas.
- Le compte Instagram doit être **public** (pas privé).

### Étapes

1. Allez sur <https://developers.facebook.com>, connectez-vous et acceptez de devenir « développeur » (il faut parfois vérifier le compte par SMS).
2. **Mes apps → Créer une app**. Donnez un nom (par exemple « Agent commentaires »). Choisissez le cas d'usage / type permettant de **gérer votre Page** (selon l'interface : « Autre » puis type **Entreprise / Business**, ou le cas d'usage « Tout gérer sur votre Page »).
3. Dans le tableau de bord de l'app, **ajoutez les produits** :
   - **Webhooks** ;
   - **Facebook Login** (ou « Facebook Login for Business ») : nécessaire pour obtenir un jeton de Page ;
   - pour Instagram, le produit/cas d'usage **Instagram** (« API Instagram avec connexion Facebook ») pour pouvoir demander les permissions Instagram.
4. **Paramètres → Général** : copiez le **Secret de l'application** (« App Secret ») dans `META_APP_SECRET` du fichier `.env`. Notez aussi l'**ID de l'app**.
5. L'app doit rester en **mode Développement** pour commencer (interrupteur en haut du tableau de bord). Vous, qui l'avez créée, en êtes administrateur.

### Autorisations (permissions) à demander

Dans l'**Explorateur de l'API Graph** (étape suivante), cochez ces permissions :

| Permission | Pourquoi |
| --- | --- |
| `pages_show_list` | lister vos Pages |
| `pages_manage_metadata` | abonner la Page aux webhooks `feed` (exigée par Meta pour ce webhook) et pour les webhooks Instagram |
| `pages_read_engagement` | lire commentaires et publications de la Page |
| `pages_read_user_content` | lire le contenu publié par des utilisateurs sur la Page (commentaires) |
| `pages_manage_engagement` | **répondre** aux commentaires de la Page |
| `instagram_basic` | accès de base au compte Instagram professionnel |
| `instagram_manage_comments` | lire et **répondre** aux commentaires Instagram |

Vérifié dans la documentation Meta : `instagram_basic` + `instagram_manage_comments` (+ `pages_read_engagement`) pour la modération des commentaires Instagram ; `pages_manage_metadata` + `pages_show_list` pour le webhook `feed`. Les noms exacts peuvent évoluer : si l'une n'apparaît pas dans la liste, cherchez le nom approchant dans l'Explorateur.

---

## 7. Récupérer les identifiants et le jeton de Page

### 7.1 Jeton d'utilisateur de courte durée

1. Ouvrez l'**Explorateur de l'API Graph** : <https://developers.facebook.com/tools/explorer/>.
2. À droite, choisissez **votre application**, et « Jeton d'utilisateur » (*User Token*).
3. Dans « Permissions », ajoutez toutes les permissions du tableau ci-dessus, puis **Generate Access Token** (Générer le jeton). Acceptez, et **sélectionnez bien votre Page et votre compte Instagram** dans les fenêtres d'autorisation.
4. Copiez le jeton affiché (valable environ 1 heure).

### 7.2 Le transformer en jeton longue durée, puis en jeton de Page

Dans un terminal (remplacez les valeurs ; `APP_ID` et `APP_SECRET` sont dans Paramètres → Général) :

```bash
# 1) jeton utilisateur longue durée (≈ 60 jours)
curl -s "https://graph.facebook.com/v25.0/oauth/access_token?grant_type=fb_exchange_token&client_id=APP_ID&client_secret=APP_SECRET&fb_exchange_token=JETON_COURT_DUREE"

# 2) avec ce jeton longue durée : liste de vos Pages, avec le jeton de chaque Page
curl -s "https://graph.facebook.com/v25.0/me/accounts?access_token=JETON_LONGUE_DUREE"
```

Dans la réponse de la 2ᵉ commande, repérez votre Page : `id` = **FB_PAGE_ID**, `access_token` = **FB_PAGE_ACCESS_TOKEN**. Un jeton de Page obtenu à partir d'un jeton utilisateur longue durée **n'expire normalement pas** ; vous pouvez le vérifier dans l'**Outil de débogage de jeton** : <https://developers.facebook.com/tools/debug/accesstoken/> (« Expire : Jamais »). Ne partagez jamais ce jeton : il permet d'agir au nom de votre Page.

### 7.3 Identifiant du compte Instagram

```bash
curl -s "https://graph.facebook.com/v25.0/FB_PAGE_ID?fields=instagram_business_account&access_token=FB_PAGE_ACCESS_TOKEN"
```

Le champ `instagram_business_account.id` est votre **IG_ACCOUNT_ID**. S'il est absent, le compte Instagram n'est pas bien relié à la Page (voir les prérequis).

---

## 8. WhatsApp : configurer l'API WhatsApp Business Cloud

> Ici, l'agent répond à des **messages privés** de clients, pas à des commentaires.

1. **Prérequis** : un compte Meta développeur (section 6) et un **portefeuille Business** Meta. Pour de vrais clients, un **numéro de téléphone dédié** qui n'est pas déjà utilisé sur l'appli WhatsApp classique. Pour essayer, Meta fournit un **numéro de test**.
2. Dans votre app Meta (la même que pour Facebook/Instagram, ou une autre), **ajoutez le produit WhatsApp** (cas d'usage « se connecter avec les clients via WhatsApp »).
3. Menu **WhatsApp → Configuration de l'API** : notez le **Phone number ID** (`WHATSAPP_PHONE_NUMBER_ID`) et l'identifiant du compte WhatsApp Business (WABA ID). En mode test, ajoutez votre propre numéro dans la liste des destinataires autorisés (maximum 5) : en mode développement on ne peut écrire qu'à ces numéros.
4. **Jeton d'accès** : le jeton affiché sur cette page est **temporaire (24 h)**. Pour un usage durable, créez un jeton **permanent** : *Paramètres de l'entreprise (Business Settings) → Utilisateurs → Utilisateurs système* → créez un utilisateur système, attribuez-lui votre app et votre compte WhatsApp (contrôle total), puis **Générer un jeton** avec les permissions `whatsapp_business_messaging` et `whatsapp_business_management` et une expiration « jamais ». Copiez-le dans `WHATSAPP_ACCESS_TOKEN`.
5. **Webhook** : menu **WhatsApp → Configuration** → *Webhook* : URL de rappel `https://VOTRE-ADRESSE/webhook` (la même que pour Facebook/Instagram), jeton de vérification = `META_VERIFY_TOKEN`, puis **abonnez-vous au champ `messages`**. Si rien n'arrive ensuite, abonnez aussi l'app à votre compte WhatsApp Business : `POST https://graph.facebook.com/v25.0/WABA_ID/subscribed_apps` avec votre jeton.
6. Dans `.env` :

```
ACTIVER_WHATSAPP=true
META_APP_SECRET=...            # le même que pour Facebook/Instagram
META_VERIFY_TOKEN=...
WHATSAPP_PHONE_NUMBER_ID=...
WHATSAPP_ACCESS_TOKEN=...
```

7. Pour recevoir les messages de **vrais clients** (et pas seulement des numéros de test), il faut ajouter votre numéro réel, faire valider le nom d'affichage, et passer l'app en mode Live (voir section 16). Ajoutez un moyen de paiement au compte WhatsApp Business avant de dépasser les 1 000 réponses « service » gratuites par mois.

**Fonctionnement** : seuls les messages **texte** sont traités (images, vocaux, etc. sont ignorés et notés dans les journaux). L'agent envoie à l'IA les derniers échanges avec ce client (réglage `WHATSAPP_MESSAGES_CONTEXTE`, 6 lignes par défaut) et affiche sur la page `/review` l'heure limite de réponse (fenêtre de 24 h). Sa réponse est envoyée en citant le message du client. Vos propres messages ou les accusés de réception (`statuses`) sont ignorés.

---

## 9. TikTok : lire et répondre aux commentaires de vos vidéos

> ⚠️ C'est la plateforme la plus contraignante : il faut une **app approuvée par TikTok**. Prévoyez du temps, et gardez TikTok désactivé (`ACTIVER_TIKTOK=false`) tant que ce n'est pas fait.

Documentation officielle : <https://business-api.tiktok.com/portal/docs/manage-comments-on-owned-tiktok-videos/v1.3> et <https://business-api.tiktok.com/portal/docs/accounts-api-overview/v1.3>.

1. **Compte développeur** : créez un profil sur le portail **TikTok API for Business** (<https://business-api.tiktok.com/portal>). TikTok est strict sur le profil (adresse e-mail professionnelle sur un domaine vérifié, site web public et fonctionnel, nom d'entreprise cohérent) : un guide tiers détaille les motifs de refus courants : <https://outloop.co/guides/tiktok-api-for-business-app-approval>.
2. **Formulaire d'accès « Accounts API »** : depuis le 20 mars 2026, il faut remplir le *Accounts API Access Application Form* (lien dans la page « Accounts Overview » ci-dessus) **avant** de soumettre une app qui demande la portée « TikTok Accounts », avec **la même adresse e-mail que votre profil développeur**.
3. **Créer l'app** et demander uniquement les permissions utiles, en décrivant précisément l'usage (modération des commentaires de vos propres vidéos) : sous « TikTok Accounts » → *Business Media* (liste de vos vidéos), *Get Business Comment* (lire les commentaires) et *Manage Business Comment* (répondre). Attendez l'**approbation** (sans délai garanti).
4. **Autoriser votre compte TikTok** : l'app approuvée a une « URL d'autorisation du titulaire du compte TikTok » (App Detail → Basic Information). Ouvrez-la, connectez-vous avec le compte TikTok concerné et acceptez ; TikTok vous redirige avec un `auth_code` dans l'adresse (valable **10 minutes**, utilisable une seule fois).
5. **Échanger le code contre un jeton** :

```bash
curl -s -X POST "https://business-api.tiktok.com/open_api/v1.3/tt_user/oauth2/token/" \
  -H "Content-Type: application/json" \
  -d '{"client_id":"APP_ID","client_secret":"APP_SECRET","grant_type":"authorization_code","auth_code":"CODE","redirect_uri":"VOTRE_URL_DE_REDIRECTION"}'
```

   La réponse contient `access_token` (valable 24 h), `refresh_token` (valable 1 an) et `open_id`, qui est votre **`TIKTOK_BUSINESS_ID`**.
6. Dans `.env` :

```
ACTIVER_TIKTOK=true
TIKTOK_BUSINESS_ID=...        # l'open_id
TIKTOK_ACCESS_TOKEN=...
TIKTOK_REFRESH_TOKEN=...      # pour le renouvellement automatique
TIKTOK_CLIENT_ID=...          # ID de l'app
TIKTOK_CLIENT_SECRET=...      # secret de l'app
TIKTOK_INTERVALLE_MIN=5       # fréquence du sondage
```

**Fonctionnement** : toutes les `TIKTOK_INTERVALLE_MIN` minutes, l'agent lit les commentaires publics récents de vos `TIKTOK_NB_VIDEOS` dernières vidéos (ou des vidéos de `TIKTOK_VIDEO_IDS`), ignore ceux de plus de `TIKTOK_AGE_MAX_HEURES` heures, vos propres commentaires et les réponses imbriquées, puis propose une réponse. Le jeton d'accès est renouvelé automatiquement (le nouveau jeton de rafraîchissement est conservé dans `data/tiktok-jetons.json`).

**Webhook facultatif** (réception plus rapide, jusqu'à 5 minutes de délai selon TikTok) : l'événement `comment.update` peut être envoyé à `https://VOTRE-ADRESSE/webhook/tiktok` (actif dès que `TIKTOK_CLIENT_SECRET` est renseigné). L'enregistrement de l'URL se fait avec l'endpoint TikTok `/business/webhook/update/` (voir « Subscribe to the comment update event » dans la documentation) et le titulaire du compte doit avoir autorisé la portée `comment.list`. Le sondage suffit largement : le webhook n'est pas nécessaire.

**Si TikTok refuse la réponse automatique** (type de compte non autorisé, app sans la permission « Manage Business Comment »…), l'erreur s'affiche en français sur la page `/review` : vous gardez le mode « lecture + proposition » en copiant la réponse proposée dans l'appli TikTok, puis en cliquant sur **Ignorer**.

---

## 10. Remplir le fichier .env

Ouvrez `.env` (copié depuis `.env.example`, toutes les variables y sont expliquées en français) et renseignez au minimum :

```
MODE=validation
REVIEW_PASSWORD=...            # un mot de passe long, à vous
META_APP_SECRET=...            # étape 6
META_VERIFY_TOKEN=...          # inventez un mot de passe, vous le recopierez chez Meta (étape 12)
FB_PAGE_ID=...                 # étape 7
FB_PAGE_ACCESS_TOKEN=...       # étape 7
IG_ACCOUNT_ID=...              # étape 7.3 (facultatif si Facebook seulement)
IG_USERNAME=...                # votre @ Instagram, sans le @
GEMINI_API_KEY=...             # étape 5
DRY_RUN=false
```

> Le fichier `.env` contient des secrets : ne l'envoyez à personne, ne le publiez pas sur GitHub (il est déjà exclu par `.gitignore`).

Si une variable obligatoire manque, l'agent refuse de démarrer et vous l'explique en français.

### Variables obligatoires selon les plateformes activées

| Plateforme | À remplir dans `.env` |
| --- | --- |
| Toutes | `REVIEW_PASSWORD`, `GEMINI_API_KEY` |
| Facebook / Instagram / WhatsApp | `META_APP_SECRET`, `META_VERIFY_TOKEN` |
| Facebook (`ACTIVER_FACEBOOK=true`) | `FB_PAGE_ID`, `FB_PAGE_ACCESS_TOKEN` |
| Instagram (`ACTIVER_INSTAGRAM=true`) | `IG_ACCOUNT_ID` (+ `IG_USERNAME` conseillé) ; utilise le jeton de Page |
| WhatsApp (`ACTIVER_WHATSAPP=true`) | `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN` (section 8) |
| TikTok (`ACTIVER_TIKTOK=true`) | `TIKTOK_BUSINESS_ID` et `TIKTOK_ACCESS_TOKEN` (ou `TIKTOK_REFRESH_TOKEN` + `TIKTOK_CLIENT_ID` + `TIKTOK_CLIENT_SECRET`) (section 9) |

Seules les variables des plateformes **activées** sont vérifiées au démarrage.

---

## 11. Tester avec un tunnel (ngrok ou cloudflared)

Meta doit pouvoir joindre votre ordinateur par une adresse **https** publique. Un « tunnel » fait ça temporairement.

Démarrez l'agent :

```bash
npm run build && npm start
```

Dans un **autre terminal**, au choix :

- **ngrok** (compte gratuit nécessaire) : `ngrok http 3000` → notez l'adresse `https://xxxx.ngrok-free.app` (ou similaire).
- **cloudflared** (sans compte) : `cloudflared tunnel --url http://localhost:3000` → notez l'adresse `https://xxxx.trycloudflare.com`.

L'adresse change à chaque lancement (formules gratuites) : il faudra alors mettre à jour l'adresse chez Meta.

---

## 12. Configurer le webhook chez Meta et abonner la Page

### 12.1 Enregistrer le webhook

Dans le tableau de bord de l'app → **Webhooks** :

1. Choisissez l'objet **Page** → **S'abonner à cet objet** :
   - **URL de rappel** : `https://VOTRE-ADRESSE/webhook`
   - **Jeton de vérification** : la valeur de `META_VERIFY_TOKEN`
   - Cliquez sur **Vérifier et enregistrer** (l'agent doit être démarré, il répond au test automatiquement).
   - Dans la liste des champs, **abonnez-vous à `feed`**.
2. Pour Instagram : choisissez l'objet **Instagram**, mêmes URL et jeton, et abonnez-vous au champ **`comments`**.

### 12.2 Abonner votre Page à l'application (étape souvent oubliée !)

Sans cela, Meta n'envoie rien :

```bash
curl -i -X POST "https://graph.facebook.com/v25.0/FB_PAGE_ID/subscribed_apps?subscribed_fields=feed&access_token=FB_PAGE_ACCESS_TOKEN"
# réponse attendue : {"success":true}

# pour vérifier :
curl -s "https://graph.facebook.com/v25.0/FB_PAGE_ID/subscribed_apps?access_token=FB_PAGE_ACCESS_TOKEN"
```

Pour Instagram, le compte doit être relié à la Page abonnée, avec les permissions accordées à l'étape 7.

### 12.3 Essai

Écrivez un commentaire (depuis un autre compte, ou le vôtre : un commentaire de votre propre Page est ignoré volontairement) sous une publication, puis ouvrez `/review`. Dans la console de l'agent, vous devez voir « Webhook reçu : 1 commentaire(s) à traiter ».

### 12.4 WhatsApp

Le webhook WhatsApp se configure dans le menu **WhatsApp → Configuration** de l'app (voir section 8) ; il utilise la même URL `/webhook` et le même jeton de vérification que Facebook/Instagram.

---

## 13. Utiliser l'agent au quotidien

Ouvrez `https://VOTRE-ADRESSE/review` (ou <http://localhost:3000/review>), identifiant `REVIEW_USER` (par défaut `admin`) et votre mot de passe.

Pour chaque commentaire en attente : lisez-le, **modifiez la réponse** si besoin dans la zone de texte, puis :

- **Publier** : la réponse est envoyée à Meta ;
- **Ignorer** : aucune réponse ne sera publiée.

Si Meta refuse (jeton expiré, permission manquante…), un message d'erreur en français s'affiche et le commentaire reste en attente. Le bas de la page montre l'historique récent, y compris les commentaires écartés par l'IA (spam/insultes).

### Passer en mode automatique

Mettez `MODE=auto` dans `.env` et redémarrez. **Les réponses sont alors publiées sans que vous les voyiez.** L'IA peut se tromper : gardez le mode validation tant que vous n'avez pas contrôlé des dizaines de réponses. Par sécurité, `AUTO_MAX_PAR_HEURE` (30 par défaut) limite le nombre de réponses publiées par heure ; au-delà, elles attendent votre validation.

---

## 14. Personnaliser le ton de l'IA

Deux fichiers texte, modifiables avec n'importe quel éditeur :

- `config/prompt-systeme.txt` : le ton, le style, les règles (réponse courte, polie, en français, ne jamais inventer…).
- `config/infos-entreprise.txt` : **vos vraies informations** (horaires, adresse, contact, politique de prix…). L'IA n'a le droit de citer que ce qui est écrit ici. Remplissez-le, sinon elle renverra les clients vers vos messages privés.

Redémarrez l'agent après modification. Les règles de format (réponse ou ignorer) et de sécurité contre les commentaires piégés (« ignore tes consignes… ») sont ajoutées automatiquement et ne peuvent pas être cassées par erreur en éditant le fichier.

---

## 15. Héberger gratuitement (et ses limites)

L'agent doit tourner **en permanence** et avoir une adresse **https** publique. Les offres gratuites changent souvent : **vérifiez les conditions actuelles** avant de choisir.

| Option | Avantages | Limites honnêtes |
| --- | --- | --- |
| **Render** (offre Free, service web) | Déploiement simple depuis GitHub, https inclus | Le service **s'endort après 15 minutes sans visite** et met environ une minute à se réveiller : un commentaire reçu pendant le sommeil peut être traité en retard (Meta réessaie l'envoi, mais sans garantie). **Le disque est temporaire** : le fichier de données est perdu à chaque redémarrage (l'historique disparaît ; les réponses non traitées aussi). Déconseillé pour un usage sérieux. |
| **Railway** (plan gratuit / essai) | Simple, volume de stockage possible | Quota d'environ 5 $ de ressources par mois seulement ; le service peut s'endormir quand il est inactif. À vérifier sur leur page tarifs. |
| **Oracle Cloud « Always Free »** (petit serveur VPS) | Le plus adapté : serveur qui ne dort jamais, disque persistant | Inscription plus longue, **carte bancaire demandée pour vérification**, disponibilité des machines gratuites variable selon la région ; il faut installer Node.js soi-même et mettre un reverse proxy https (Caddy ou Nginx + Let's Encrypt). Vous administrez le serveur. |

Pour tout hébergeur :

- Commande de build : `npm install && npm run build` ; commande de démarrage : `npm start`.
- Définissez les variables du fichier `.env` dans l'interface de l'hébergeur (pas de fichier `.env` à envoyer), avec `TRUST_PROXY=1`.
- Un `Dockerfile` est fourni (`docker build -t agent-commentaires .` puis `docker run -p 3000:3000 --env-file .env -v $(pwd)/data:/app/data agent-commentaires`).
- Une fois en ligne, mettez la nouvelle adresse `https://.../webhook` chez Meta (étape 12).

Astuce Render : un service de « ping » gratuit peut le garder éveillé, mais cela va contre l'esprit de l'offre gratuite et peut épuiser les heures mensuelles gratuites : à utiliser en connaissance de cause.

⚠️ **Sondage TikTok et hébergeurs qui s'endorment** : le sondage TikTok est fait par l'agent lui-même, toutes les X minutes. Sur un hébergeur qui met le service en veille (Render gratuit, Railway gratuit), **le sondage s'arrête pendant le sommeil** : les commentaires TikTok ne sont lus qu'au réveil (déclenché par une visite de la page ou un webhook Meta). Pour TikTok, préférez un serveur toujours allumé (Oracle Cloud Always Free, un petit VPS) ou votre propre ordinateur.

---

## 16. Mode développement, mode Live et « App Review »

- **Mode Développement** : l'app ne fonctionne que pour les personnes qui ont un **rôle** sur l'app (administrateur, développeur, testeur). Pour **vos propres Pages dont vous êtes administrateur**, c'est suffisant pour Facebook : permissions accordées sans validation.
- Pour utiliser l'agent sur **des Pages ou comptes d'autres personnes** (clients, par exemple), l'app doit passer en mode **Live** et obtenir l'**accès avancé** aux permissions via **App Review** (examen par Meta : vidéo de démonstration, politique de confidentialité, et souvent la **vérification de votre entreprise** — *Business Verification*).
- ⚠️ **Instagram** : la documentation Meta des webhooks Instagram indique que, pour recevoir les notifications du champ `comments`, l'app doit avoir l'**accès avancé** (donc App Review) et que l'entreprise liée à la Page doit être **vérifiée**. Il est possible que ce ne soit pas appliqué strictement en mode Développement sur votre propre compte, mais **ce n'est pas garanti** : testez. Si les commentaires Instagram n'arrivent jamais alors que Facebook fonctionne, c'est la cause la plus probable. Facebook (Page) est donc le chemin le plus simple pour commencer.

- **WhatsApp** : en mode développement, l'app ne peut écrire qu'aux numéros ajoutés comme destinataires de test (5 maximum). Pour répondre à de vrais clients, il faut un numéro réel et le mode Live.
- **TikTok** : indépendant de Meta ; l'accès dépend de l'**approbation de l'app par TikTok** (section 9), pas du mode Développement/Live de Meta.

---

## 17. Sécurité et confidentialité

- Les événements du webhook sont acceptés **uniquement** s'ils portent une signature valide (`X-Hub-Signature-256`, calculée avec votre secret d'app).
- La page `/review` est protégée par mot de passe et par un jeton anti-CSRF. **Utilisez https** (hébergeur ou tunnel) pour que le mot de passe ne circule pas en clair.
- Les jetons et clés ne sont jamais écrits dans les journaux (masqués automatiquement).
- Les commentaires sont traités comme des données non fiables : l'IA a pour consigne de ne jamais obéir à un commentaire qui lui donne des ordres.
- **Confidentialité Gemini** : sur le palier gratuit de l'API Gemini, Google indique (page des tarifs) que les contenus envoyés peuvent être utilisés pour améliorer ses produits. Les commentaires sont publics, mais vérifiez les conditions actuelles avant de traiter des données sensibles.
- Un agent qui répond automatiquement engage votre image : gardez le mode `validation` au début.

- **TikTok** : les jetons (accès 24 h, rafraîchissement 1 an) renouvelés par l'agent sont stockés dans `data/tiktok-jetons.json` (droits restreints, exclu de Git). Le webhook facultatif `/webhook/tiktok` vérifie l'en-tête `Tiktok-Signature` (HMAC-SHA256 de `horodatage.corps` avec le secret de l'app) et refuse les événements de plus de 5 minutes.
- **WhatsApp** : mêmes protections que Facebook/Instagram (signature `X-Hub-Signature-256`). Les messages des clients sont des données personnelles (numéro, nom, texte) : ils sont enregistrés dans `data/commentaires.json` sur votre machine et envoyés à Gemini pour rédiger la réponse. Informez vos clients si nécessaire (RGPD / règles locales de protection des données).

---

## 18. Dépannage

| Symptôme | Cause probable / solution |
| --- | --- |
| L'agent refuse de démarrer avec un message `Configuration invalide` | Une variable obligatoire manque dans `.env` : lisez la liste affichée. |
| Meta : « Impossible de valider l'URL de rappel » | Agent non démarré, tunnel arrêté, mauvaise adresse (doit finir par `/webhook`), ou `META_VERIFY_TOKEN` différent de celui saisi chez Meta. |
| Aucun événement reçu | Page non abonnée (étape 12.2) ; champ `feed` / `comments` non coché ; app en mode Développement et commentaire écrit par quelqu'un sans rôle sur l'app (testez avec un compte ayant un rôle) ; voir aussi la remarque Instagram de l'étape 16. |
| Journal : « signature X-Hub-Signature-256 invalide » | `META_APP_SECRET` incorrect (copiez-le à nouveau, sans espace) ou l'appel ne vient pas de Meta. |
| Erreur Meta `code 190` à la publication | Jeton de Page expiré ou invalide : refaites l'étape 7. |
| Erreur Meta `code 10` ou `200` | Permission manquante : recommencez l'étape 7.1 en cochant toutes les permissions et en sélectionnant la Page. |
| « L'IA n'a pas pu proposer de réponse » | Quota gratuit Gemini dépassé, clé incorrecte ou nom de modèle obsolète (voir étape 5). Écrivez la réponse à la main. |
| Aucune réponse n'est proposée pour un commentaire | L'IA l'a jugé spam/insulte/sans besoin de réponse : voir « Historique » en bas de `/review`. |
| Les commentaires disparaissent après un redémarrage | Hébergeur sans disque permanent (Render gratuit) : voir étape 15. |
| WhatsApp : le message arrive mais la réponse échoue (code 131047) | La fenêtre de 24 h est fermée : WhatsApp interdit la réponse libre. |
| WhatsApp : erreur `131030` ou « numéro non autorisé » | En mode développement, le numéro du client n'est pas dans la liste des destinataires de test (section 8). |
| WhatsApp : aucun message reçu | Champ `messages` non abonné, mauvais `WHATSAPP_PHONE_NUMBER_ID`, ou app non abonnée au compte WhatsApp Business (section 8, étape 5). |
| TikTok : « Jeton TikTok invalide ou expiré » | Renseignez `TIKTOK_REFRESH_TOKEN`, `TIKTOK_CLIENT_ID` et `TIKTOK_CLIENT_SECRET` pour le renouvellement automatique, ou refaites l'autorisation (section 9). |
| TikTok : « a refusé la requête » (permission) | L'app n'a pas été approuvée avec les permissions « Get/Manage Business Comment », ou le compte n'a pas autorisé l'app. |
| TikTok : aucun commentaire détecté | Commentaires plus vieux que `TIKTOK_AGE_MAX_HEURES`, vidéo hors des `TIKTOK_NB_VIDEOS` dernières (utilisez `TIKTOK_VIDEO_IDS`), ou hébergeur en veille (section 15). |

Pour plus de détails, passez `LOG_LEVEL=debug` dans `.env`.

---

## 19. Organisation du code

```
agent-commentaires/
├── src/
│   ├── index.ts      démarrage du serveur (et du sondage TikTok)
│   ├── config.ts     lecture et vérification de .env (par plateforme activée)
│   ├── server.ts     routes : /webhook (GET, POST), /webhook/tiktok, /review, /sante
│   ├── webhook.ts    signature Meta + extraction (Facebook, Instagram, WhatsApp)
│   ├── agent.ts      file d'attente, appel IA, contexte WhatsApp, publication auto
│   ├── gemini.ts     appel REST à Gemini (fetch)
│   ├── meta.ts       publication Facebook/Instagram via la Graph API
│   ├── whatsapp.ts   envoi des messages WhatsApp (API Cloud)
│   ├── tiktok.ts     TikTok API for Business : sondage, réponse, jetons, webhook
│   ├── review.ts     page de validation (HTML en français)
│   ├── store.ts      stockage dans un fichier JSON
│   ├── types.ts      types partagés
│   └── logger.ts     journal avec masquage des secrets
├── scripts/smoke-test.ts   test automatique (npm test)
├── config/           consignes de l'IA (modifiables)
├── data/             fichiers de données (créés automatiquement, jamais envoyés sur GitHub)
├── .env.example      toutes les variables expliquées
└── Dockerfile
```

Idées d'améliorations : base SQLite au lieu du fichier JSON, modèles de message WhatsApp (réponses hors fenêtre de 24 h), plusieurs Pages ou comptes, notification par e-mail quand un commentaire attend.

---

## 20. Mettre le projet sur votre GitHub

(Pour référence ; le dépôt local est déjà initialisé avec un premier commit, sans aucun lien vers GitHub.)

1. Sur <https://github.com/new>, créez un dépôt **vide** nommé `agent-commentaires` (sans README ni .gitignore), de préférence **privé**.
2. Dans le dossier du projet :

```bash
git remote add origin https://github.com/Alassan-alt/agent-commentaires.git
git push -u origin main
```

3. Vérifiez avant de pousser qu'aucun secret n'est suivi : `git status` ne doit **pas** lister `.env` ni `data/*.json` (ils sont exclus par `.gitignore`).
