# Budget Familial 2026 — Tchamfong

Application de suivi budgétaire familial connectée à Airtable et alimentée par Finary.

## Stack

- **Frontend** : Next.js 14 + React 18 + Recharts
- **Backend** : routes API Next.js (session, lecture des tables Finary, assistant IA, DVF)
- **Données** : Airtable (tables `Finary_*` recopiées chaque semaine depuis Finary), DVF via l'API tabulaire de data.gouv.fr
- **Hébergement** : Vercel

## Sécurité

- Le jeton Airtable et la clé Anthropic restent côté serveur. Le navigateur ne les voit jamais.
- Connexion Google vérifiée côté serveur (`/api/auth/login`), puis cookie de session httpOnly signé (14 jours).
- Toutes les routes `/api/*` exigent une session valide.
- Le site ne fait que lire Airtable, côté serveur, via `/api/finary`. Il n'a plus d'accès en écriture depuis le navigateur.
- L'ancien budget prévisionnel a été archivé en CSV puis retiré d'Airtable (novembre 2026).
- L'assistant IA joue l'analyste financier de la famille. Il reçoit toutes les données du site (comptes un par un avec leur état de synchro, lignes détenues avec ISIN et frais, courbe du patrimoine sur 12 mois, budget, opérations, prêt, objectifs) et le profil d'investisseur saisi dans l'onglet (gardé dans le navigateur).
- Il cherche et lit le web, limité aux sites de référence listés dans `lib/conseiller.js` (INSEE, Banque de France, BCE, Fed, presse économique, fiches de fonds et d'ETF), et cite ses sources sous chaque réponse. Ses consignes (rien d'inventé, chaque chiffre daté et sourcé, méthode d'analyse d'allocation) sont dans le même fichier.
- Il consulte aussi les données publiques de data.gouv.fr (ventes DVF) via le serveur MCP officiel, en lecture seule. Si ce serveur ou la recherche web refusent la requête, l'assistant répond sans eux et le signale.
- La réponse arrive en flux (`/api/chat` renvoie une ligne JSON par événement : texte, avancement, source). Une réponse peut durer plusieurs minutes, d'où `maxDuration = 300`, le maximum du plan Vercel Hobby.

## Onglets Finary

- **Patrimoine** : patrimoine net, répartition, évolution (un relevé par semaine), patrimoine de chacun avec ou sans la maison, objectifs Finary, puis le prêt immobilier et son tableau d'amortissement (voir plus bas).
- **Budget réel** : la semaine écoulée (dimanche au samedi) comparée à la semaine d'avant et à la moyenne des 12 dernières semaines, les commerçants suivis, les plafonds Finary du mois, puis revenus et dépenses réels par mois et par catégorie.
- **Opérations** : une semaine (dimanche au samedi), un mois, 6 ou 12 mois, avec des flèches pour passer d'une semaine ou d'un mois à l'autre. Filtres par personne et par compte. Entrées (dont salaires), quotidien, charges et mis de côté en cartes avec leur courbe, une courbe d'évolution par semaine ou par mois (sorties empilées, entrées en ligne), qui dépense (toucher un nom ouvre ses opérations), les postes en anneau, les mouvements entre comptes, le bilan par étiquette, puis toutes les opérations, filtrées par étiquette, par sous-étiquette et par libellé ou montant.
- **Comptes** : patrimoine net et sa courbe sur 3, 6 ou 12 mois, actifs, dettes, épargne, comptes dont la synchro bancaire est en erreur, patrimoine par personne, répartition, établissements, prêt, épargne des filles, puis tous les comptes avec leur dernière mise à jour. Au-dessus de la liste, un seul anneau répartit les comptes en courants, livrets, placements et crypto : toute la famille par défaut, ou les personnes choisies. On peut en choisir plusieurs (touche pour ajouter ou retirer), avec deux raccourcis : Parents (Lionel et Ophélie, comptes communs compris) et Les filles. Un compte commun n'y compte qu'une fois.

Un compte qui porte le prénom d'une fille est à elle, même si Finary le range chez un parent (`lib/comptes.js`). Le site le range chez elle dans Comptes et dans Patrimoine, et déplace son solde du patrimoine du parent vers celui de la fille. Le total du foyer ne change pas. Une note le signale tant que Finary n'est pas corrigé.

### Mouvements entre comptes

`lib/flux.js` relie le départ et l'arrivée d'un même virement entre deux comptes de la famille : même montant, arrivée entre 1 jour avant et 4 jours après le départ. Quand plusieurs paires sont possibles, il retient la plus probable (prénom d'une fille dans le libellé, livret au nom de « MME » ou « MLLE », émetteur cité, même titulaire). Un virement relié n'est affiché qu'une fois.

- Un virement d'un compte courant vers un livret, un placement ou un compte d'une fille compte dans « Mis de côté », au moment où l'argent quitte le compte courant. Un achat dans un placement déjà alimenté reste un mouvement interne.
- Un retrait d'un livret vers un compte courant est signalé « retrait d'épargne ». Il n'est pas déduit du mis de côté, qui ne compte que les versements vers l'épargne.
- Un virement sans arrivée dans la famille dont le libellé nomme une fille (CTO saisi à la main) compte aussi dans « Mis de côté ».
- Un virement à une autre personne compte dans les charges.
- Deux lignes identiques sur un même livret (doublon Finary) ne comptent qu'une fois. Le site le signale sous la liste des opérations.

`lib/postes.js` donne le nom français de chaque poste et son icône.

### Étiquettes et bilan

`lib/tags.js` donne à chaque opération une étiquette et une famille :

- **Salaire** : les virements reçus de RENNER ENERGIES FRANCE (Ophélie), de PORTAD, EPSA et HIWAY (Lionel). Finary les range dans « Revenus » sans sous-catégorie, le site les étiquette lui-même. Pour un autre employeur, ajoute son libellé dans `SALAIRES`.
- **Autres entrées** : CAF, remboursements, virements reçus de l'extérieur.
- **Quotidien** et **Charges** : comme dans Budget réel. Une charge garde son poste (Électricité, Prêt, Abonnements et contrats...) avec la mention « charge ». Le filtre « Charges » les prend toutes, la sous-étiquette choisit un poste.
- **Mis de côté** et **Entre vos comptes** : voir plus haut.

Le bilan croise ces familles avec quatre périodes : la dernière semaine, le dernier mois complet, les 6 et les 12 derniers mois complets, avec la moyenne par mois. Toucher un montant ouvre la liste filtrée sur cette période et cette étiquette. Une famille se déplie en postes (ou en salaire par personne). Quand les opérations recopiées ne couvrent pas toute la période, la colonne l'indique (« depuis le 25 oct. »).

### Prêt immobilier

`lib/pret.js` reconstruit le tableau d'amortissement de la Caisse d'Epargne (prêt PRIMO+ n° 5663126, tableau prévisionnel du 7 décembre 2018) : 417 833,33 € à 1,60 % sur 300 mois, 1 690,77 € par mois hors assurance, première échéance le 5 juin 2019, dernière le 5 mai 2044. Le calcul se fait au centime comme la banque. Les 300 lignes et les 25 sous-totaux annuels du PDF sont retrouvés à l'identique.

`app/PretSection.js` l'affiche en bas de l'onglet Patrimoine :

- Un curseur pour avancer dans le temps, mois par mois ou an par an, avec un bouton qui fait défiler le prêt jusqu'à la fin.
- Ce qui est déjà payé et ce qui reste, au choix : capital, intérêts, capital et intérêts, ou avec l'assurance.
- La part capital et la part intérêts de l'échéance choisie, les indemnités maximales en cas de vente à cette date et la part de la maison qui vous appartient (valeur saisie dans Finary).
- La courbe du capital restant dû et des montants payés, qu'on fait glisser au doigt ou à la souris.
- Le tableau par année, qui s'ouvre sur ses mensualités, et son export en CSV.

L'assurance vient des prélèvements Kereis France sur le compte commun (Ophélie 51,46 €, Lionel 48,34 € par mois). Les relevés remontent à février 2026 : avant, l'assurance n'est pas comptée. Si un tarif change, mets à jour `ASSURANCES`.

Finary calcule lui-même un capital restant dû sur 305 mois, plus bas que celui de la banque (304 118,92 € contre 309 506,49 € en novembre 2026, chiffre confirmé dans l'appli Caisse d'Epargne). `alignerSurBanque` remplace le chiffre de Finary dès le chargement des données : compte du prêt, dettes et patrimoine net du foyer et de chaque titulaire (selon sa part), courbe du patrimoine sur 12 mois. Chaque relevé prend la dernière échéance prélevée à sa date, donc le chiffre baisse chaque mois à la synchro qui suit le 5. `crdFinary` reproduit la formule de Finary au centime pour retirer son chiffre des points passés de la courbe. Le simulateur immobilier et l'assistant IA prennent aussi le tableau de la banque.

### Simulateur IR

`app/SimulateurIR.js` affiche le calcul, `lib/impot.js` le fait. Les saisies restent dans le navigateur.

- Deux barèmes : revenus 2026 (impôt 2027) avec les seuils du projet de loi de finances pour 2027, pas encore voté, et revenus 2025 (impôt 2026) avec la loi de finances pour 2026.
- On saisit le salaire net imposable de l'année (cumul du bulletin de décembre). Le site retire la déduction de 10 % (minimum et maximum de l'article 83 du CGI), puis le déficit foncier (jusqu'à 10 700 €), applique le barème, le plafonnement du quotient familial et la décote.
- Réductions (dons) bornées à l'impôt. Crédits (emploi à domicile, garde d'enfants de moins de 6 ans) remboursés au-delà.
- Prélèvement à la source : le montant prélevé sur l'année, saisi par personne. Sans ce montant, le taux est appliqué au salaire net imposable, comme le fait l'employeur. L'avance de janvier sur les crédits, déjà touchée, est reprise dans le solde.
- Le bouton « Mettre à jour le barème » lit sur OpenFisca France (`/api/bareme`) le dernier barème publié par une loi de finances : tranches, plafond par demi-part, décote, déduction de 10 %. Les valeurs sont contrôlées avant usage. Un barème voté remplace le projet de la même année. Tant que la loi de finances pour 2027 n'est pas publiée, OpenFisca renvoie le barème des revenus 2025 et le simulateur garde le projet pour 2026.
- Quand OpenFisca n'a pas encore le minimum et le maximum de la déduction de 10 % (décret de fin mai), la route les relève comme la première tranche, année par année, et le signale.

### Masquer les montants

Le bouton œil du bandeau masque tous les montants du site (« 214 380 € » devient « ••• € »), sur tous les onglets, réponses de l'assistant et infobulles des graphiques comprises. Les pourcentages, dates et libellés restent lisibles. Les champs de saisie numériques sont floutés tant qu'on ne clique pas dedans, l'axe des montants des graphiques est caché. Le choix est gardé dans le navigateur.

Le masque agit sur le texte affiché (`app/discret.js`), sans toucher aux composants : un nouveau montant affiché en euros est masqué d'office. Un montant affiché sans devise (« 214 k ») échappe au masque, d'où l'axe caché en CSS.

### Design

Les composants partagés (cartes, pilules, sphères des personnes, jauges, anneaux, bandeau) sont dans `app/ui.js`, les styles globaux dans `GlobalStyles` de `app/BudgetApp.js`. Polices Manrope et JetBrains Mono. Couleurs des personnes : Lionel bleu, Ophélie turquoise, Communs ambre, les filles violet. Couleurs des familles d'opérations : quotidien bleu, charges ambre, mis de côté violet, entrées vert (palette vérifiée pour le daltonisme).

Téléphone : tous les onglets sont vérifiés à 390, 360 et 320 px de large, sans défilement horizontal ni texte qui sort de sa carte. Sous 768 px, les grilles passent sur une ou deux colonnes, le bouton de déconnexion devient une icône et les montants des cartes s'adaptent à la largeur. Sous 400 px, les formulaires du simulateur immobilier passent sur une colonne.

Le site relit Airtable une fois par semaine, à la première visite après le dimanche 7 h (heure de Paris), puis garde le résultat dans le cache de données de Next, commun à toutes les instances Vercel. Le bouton « Recharger » vide ce cache. Il ne lit que les 6 derniers mois de `Finary_Semaine`, les 5 dernières semaines de `Finary_Marchands` et les 370 derniers jours de `Finary_Transactions`. L'historique complet reste dans Airtable. `Finary_Historique` est facultative : sans elle, la courbe de l'onglet Comptes part des relevés de `Finary_Patrimoine`.

Les tables `Finary_*` de la base Airtable sont mises à jour chaque dimanche à 6 h par une tâche planifiée Claude. Ne pas les modifier à la main, sauf `Finary_Marchands_Suivis` : c'est la liste des commerçants suivis (nom affiché, texte recherché dans le libellé des opérations, groupe, case « actif »). Elle est prise en compte au passage suivant.

`Finary_Comptes` reçoit aussi l'état de synchro bancaire de chaque compte (`etat_synchro` : `ok`, `manuel` ou la raison de l'erreur, et `synchro_ok` : la dernière synchro réussie). `Finary_Historique` garde la courbe du patrimoine net du foyer sur 12 mois, un point tous les 10 à 15 jours.

`Finary_Transactions` reçoit les opérations une à une : la synchro relit les 4 dernières semaines chaque dimanche et garde 12 mois. Sans reprise de l'historique, les colonnes 6 et 12 mois du bilan se remplissent au fil des semaines. Le classement vient de Finary. Pour le changer, crée une règle dans Finary (avec Claude ou dans l'app) : elle reclasse le passé, et le site l'affiche après la synchro suivante. La synchro ne fait que lire Finary.

### Immobilier (DVF)

L'onglet Immobilier lit les ventes de maisons DVF (DGFiP et Etalab) sur l'API tabulaire de data.gouv.fr, via `/api/dvf` et `lib/dvf.js`.

- Le jeu publie un fichier par année, ou par semestre pour la première et la dernière période : de juillet 2021 à juin 2026 en novembre 2026. Les ventes plus anciennes ne sont plus publiées.
- La route relit la liste des fichiers du jeu toutes les 6 heures (cache de données de Next) et se replie sur les identifiants connus si cette liste ne répond pas. Le « fichier unique » n'est pas servi par l'API tabulaire, elle l'ignore.
- Une vente occupe une ligne par maison et par nature de terrain (sols, jardins) : la route les regroupe. Une vente de plusieurs maisons garde son prix global. Elle reste dans la liste et sort des médianes.
- Prix médian au m² : ventes d'une seule maison, entre 1 000 et 20 000 €/m², sur les 24 derniers mois publiés. `mode=stats` ne lit que ces fichiers. `mode=historique` lit tout et ajoute l'évolution par année. `mode=rue` donne les ventes d'une voie.
- Recherche par rue : la saisie perd ses accents, son mot le plus long part à l'API, puis la route garde les voies qui contiennent tous ses mots utiles. DVF écrit « AV VICTOR HUGO », « RUE DU BOIS ST-DENIS » ou « RUE JEAN JAURES ».
- Un fichier qui ne répond pas est signalé sous la liste des ventes.

## Lancer en local

```bash
npm install
npm run dev
# → http://localhost:3000
```

## Variables d'environnement (Vercel)

| Variable | Valeur |
|----------|--------|
| `AIRTABLE_TOKEN` | Personal Access Token Airtable (serveur uniquement, jamais `NEXT_PUBLIC_`) |
| `AIRTABLE_BASE_ID` | `appRdg7WeaRxPBxsj` |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | ID client OAuth Google (public par nature) |
| `AUTHORIZED_EMAILS` | Adresses autorisées, séparées par des virgules |
| `SESSION_SECRET` | Chaîne aléatoire d'au moins 32 caractères (`openssl rand -hex 32`) |
| `ANTHROPIC_API_KEY` | Clé API Anthropic pour l'assistant |
| `ASSISTANT_MODEL` | Facultative. Modèle de l'assistant (par défaut `claude-opus-5-5`, ou `claude-sonnet-5-5`, deux fois moins cher) |
| `ASSISTANT_WEB` | Facultative. `off` coupe la recherche et la lecture web |
| `ASSISTANT_WEB_DOMAINES` | Facultative. `libre` lève la liste des sites de référence |
| `DATAGOUV_MCP_URL` | Facultative. Serveur MCP de data.gouv.fr utilisé par l'assistant (par défaut `https://mcp.data.gouv.fr/mcp`). Mettre `off` pour le couper |

`NEXT_PUBLIC_AIRTABLE_TOKEN`, `NEXT_PUBLIC_AIRTABLE_BASE_ID`, `SUPABASE_URL` et `SUPABASE_ANON_KEY` ne servent plus : supprime-les de Vercel.
