// app/api/dvf/route.js
// Ventes de maisons DVF lues sur l'API tabulaire de data.gouv.fr, un fichier par année ou par semestre.
// La liste des fichiers vient du jeu de données lui-même (lib/dvf.js), avec un repli sur les identifiants connus.
//   mode=rue        ventes d'une voie, toute la période publiée
//   mode=historique toutes les ventes de la commune, évolution par année, médiane des 24 derniers mois publiés
//   mode=stats      médiane des 24 derniers mois publiés seulement (moins de requêtes)
import { getSessionUser, unauthorized } from '../../../lib/session';
import {
  DATASET_DVF, lireRessources, ressourcesDeRepli, regrouperVentes, medianePrixM2,
  evolutionParAnnee, debutFenetre24Mois, textePeriode, motsRue, voieCorrespond, normaliserVoie,
} from '../../../lib/dvf';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const TABULAR_BASE = 'https://tabular-api.data.gouv.fr/api/resources';
const LISTE_RESSOURCES = `https://www.data.gouv.fr/api/2/datasets/${DATASET_DVF}/resources/?page_size=100`;
const COLONNES = [
  '__id', 'id_mutation', 'date_mutation', 'valeur_fonciere', 'adresse_numero', 'adresse_suffixe', 'adresse_nom_voie',
  'code_commune', 'nom_commune', 'surface_reelle_bati', 'nombre_pieces_principales', 'surface_terrain',
  'id_parcelle', 'nature_culture', 'latitude', 'longitude',
].join(',');
const TAILLE_PAGE = 200;
const PAGES_MAX = 5;           // 1 000 lignes par fichier et par commune, assez pour les communes suivies
const CACHE_SECONDES = 21600;  // les fichiers changent deux fois par an
const SOURCE = 'DVF géolocalisées, DGFiP et Etalab, data.gouv.fr';

const COMMUNES_94 = {
  '94067': 'Saint-Mandé',         '94080': 'Vincennes',
  '94018': 'Charenton-le-Pont',   '94052': 'Nogent-sur-Marne',
  '94058': 'Le Perreux-sur-Marne','94068': 'Saint-Maur-des-Fossés',
  '94015': 'Bry-sur-Marne',       '94033': 'Fontenay-sous-Bois',
  '94046': 'Maisons-Alfort',      '94042': 'Joinville-le-Pont',
  '94055': 'Ormesson-sur-Marne',  '94002': 'Alfortville',
  '94060': 'Le Plessis-Trévise',  '94071': 'Sucy-en-Brie',
  '94079': 'Villiers-sur-Marne',  '94019': 'Chennevières-sur-Marne',
  '94038': 'La Queue-en-Brie',    '94017': 'Champigny-sur-Marne',
  '94028': 'Créteil',
};

async function ressourcesDVF() {
  try {
    const res = await fetch(LISTE_RESSOURCES, {
      headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000), next: { revalidate: CACHE_SECONDES },
    });
    if (res.ok) {
      const liste = lireRessources(await res.json());
      if (liste.length) return liste;
      console.error('[DVF] aucune ressource annuelle lisible, repli sur la liste connue');
    } else {
      console.error('[DVF] liste des ressources', res.status);
    }
  } catch (e) {
    console.error('[DVF] liste des ressources', e.message);
  }
  return ressourcesDeRepli();
}

// Lignes « Maison » vendues d'un fichier, les plus récentes d'abord, page par page.
async function lignesRessource(ressource, { commune, rue, depuis }) {
  if (depuis && ressource.fin < depuis) return { lignes: [], tronque: false, erreur: false, ignore: true };
  const params = new URLSearchParams({
    code_commune__exact: commune,
    type_local__exact: 'Maison',
    nature_mutation__exact: 'Vente',
    date_mutation__sort: 'desc',
    __id__sort: 'desc',
    page_size: String(TAILLE_PAGE),
    columns: COLONNES,
  });
  if (rue) params.set('adresse_nom_voie__contains', rue);
  if (depuis && depuis > ressource.debut) params.set('date_mutation__greater', depuis); // borne incluse
  let url = `${TABULAR_BASE}/${ressource.id}/data/?${params}`;
  const lignes = [];
  for (let page = 0; page < PAGES_MAX && url; page++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000), next: { revalidate: CACHE_SECONDES },
      });
      if (!res.ok) {
        console.error(`[${ressource.titre}] ${res.status}`, (await res.text().catch(() => '')).slice(0, 200));
        return { lignes, tronque: false, erreur: true };
      }
      const json = await res.json();
      lignes.push(...(json.data || []));
      const suivant = json.links?.next;
      url = typeof suivant === 'string' && suivant.startsWith(`${TABULAR_BASE}/${ressource.id}/`) ? suivant : null;
    } catch (e) {
      console.error(`[${ressource.titre}]`, e.message);
      return { lignes, tronque: false, erreur: true };
    }
  }
  return { lignes, tronque: Boolean(url), erreur: false };
}

async function ventesCommune(ressources, { commune, rue, depuis }) {
  const voie = rue ? motsRue(rue) : null;
  const resultats = await Promise.all(ressources.map((r) => lignesRessource(r, { commune, rue: voie?.filtre, depuis })));
  const lues = ressources.filter((_, i) => !resultats[i].erreur && !resultats[i].ignore);
  let lignes = resultats.flatMap((r) => r.lignes);
  if (voie) lignes = lignes.filter((l) => voieCorrespond(l.adresse_nom_voie, voie.mots));
  const debut = depuis || lues[0]?.debut || null;
  const fin = lues.length ? lues[lues.length - 1].fin : null;
  return {
    ventes: regrouperVentes(lignes, { communeNom: COMMUNES_94[commune] }),
    ressources: lues,
    ressourcesEnErreur: ressources.filter((_, i) => resultats[i].erreur).map((r) => r.titre),
    tronque: resultats.some((r) => r.tronque),
    debut, fin,
  };
}

const ENTETES = { 'Cache-Control': 'private, max-age=3600' };
const indisponible = () => Response.json(
  { error: 'Les données DVF de data.gouv.fr ne répondent pas. Réessayez plus tard.' },
  { status: 502, headers: { 'Cache-Control': 'no-store' } },
);

export async function GET(request) {
  if (!getSessionUser(request)) return unauthorized();
  const { searchParams } = new URL(request.url);
  const mode    = searchParams.get('mode') || 'rue';
  const commune = (searchParams.get('commune') || '').trim();
  const rue     = normaliserVoie(searchParams.get('rue')).slice(0, 80);

  if (!/^[0-9][0-9AB][0-9]{3}$/.test(commune)) return Response.json({ error: 'commune requis (code INSEE)' }, { status: 400 });
  if (!['rue', 'historique', 'stats'].includes(mode)) {
    return Response.json({ error: 'mode invalide (rue | historique | stats)' }, { status: 400 });
  }
  if (mode === 'rue' && !rue) return Response.json({ error: 'rue requis' }, { status: 400 });
  const nomCommune = COMMUNES_94[commune] || commune;

  try {
    const ressources = await ressourcesDVF();

    // ── MODE STATS : médiane des 24 derniers mois publiés ────────────────────
    if (mode === 'stats') {
      const fin = ressources.at(-1)?.fin;
      const depuis = fin ? debutFenetre24Mois(fin) : null;
      const d = await ventesCommune(ressources, { commune, depuis });
      if (!d.ressources.length) return indisponible();
      const m = medianePrixM2(d.ventes, { depuis });
      return Response.json({
        mode: 'stats',
        commune: d.ventes[0]?.commune || nomCommune,
        prix_m2_median: m.prixM2,
        nb_transactions: m.nb,
        fenetre_debut: d.debut,
        fenetre_fin: d.fin,
        periode: textePeriode(d.debut, d.fin),
        ressources_en_erreur: d.ressourcesEnErreur,
        tronque: d.tronque,
        source: SOURCE,
      }, { headers: ENTETES });
    }

    const d = await ventesCommune(ressources, { commune, rue: mode === 'rue' ? rue : null });
    if (!d.ressources.length) return indisponible();
    const commun = {
      commune: d.ventes[0]?.commune || nomCommune,
      nb: d.ventes.length,
      evolution: evolutionParAnnee(d.ventes, d.ressources),
      periode_debut: d.debut,
      periode_fin: d.fin,
      periode: textePeriode(d.debut, d.fin),
      ressources_en_erreur: d.ressourcesEnErreur,
      tronque: d.tronque,
      source: SOURCE,
    };

    // ── MODE RUE : ventes d'une voie ─────────────────────────────────────────
    if (mode === 'rue') {
      return Response.json({ mode: 'rue', rue, ...commun, transactions: d.ventes }, { headers: ENTETES });
    }

    // ── MODE HISTORIQUE : toutes les ventes de la commune ────────────────────
    const depuis = d.fin ? debutFenetre24Mois(d.fin) : null;
    const m = medianePrixM2(d.ventes, { depuis });
    return Response.json({
      mode: 'historique',
      ...commun,
      prix_m2_median: m.prixM2,
      nb_transactions: m.nb,            // ventes derrière la médiane
      fenetre_debut: depuis,
      fenetre_fin: d.fin,
      transactions: d.ventes.slice(0, 500),
    }, { headers: ENTETES });

  } catch (e) {
    console.error('DVF route error:', e.message);
    return Response.json({ error: e.message }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
