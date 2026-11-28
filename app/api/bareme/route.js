// app/api/bareme/route.js
// Dernier barème de l'impôt sur le revenu publié par une loi de finances, lu sur OpenFisca France
// (moteur de calcul socio-fiscal libre : chaque valeur y renvoie à son texte sur Légifrance).
// OpenFisca n'ajoute un barème qu'une fois la loi publiée : tant que la loi de finances pour 2027
// n'est pas votée, il renvoie celui des revenus 2025 et le simulateur garde le projet de loi.
import { getSessionUser, unauthorized } from '../../../lib/session';
import { baremeValide } from '../../../lib/impot';

export const dynamic = 'force-dynamic';

const API = 'https://api.fr.openfisca.org/latest/parameter/';
const PARAMS = {
  bareme: 'impot_revenu/bareme_ir_depuis_1945/bareme',
  plafond: 'impot_revenu/calcul_impot_revenu/plaf_qf/plafond_avantages_procures_par_demi_part/general',
  decoteCelib: 'impot_revenu/calcul_impot_revenu/plaf_qf/decote/seuil_celib',
  decoteCouple: 'impot_revenu/calcul_impot_revenu/plaf_qf/decote/seuil_couple',
  decoteTaux: 'impot_revenu/calcul_impot_revenu/plaf_qf/decote/taux',
  abatTaux: 'impot_revenu/calcul_revenus_imposables/deductions/abatpro/taux',
  abatMin: 'impot_revenu/calcul_revenus_imposables/deductions/abatpro/min',
  abatMax: 'impot_revenu/calcul_revenus_imposables/deductions/abatpro/max',
};

async function lire(chemin) {
  const res = await fetch(API + chemin, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10000), cache: 'no-store' });
  if (!res.ok) throw new Error(`OpenFisca ${chemin} : ${res.status}`);
  return res.json();
}

// Valeur en vigueur à une date : la dernière dont la date de début est au plus cette date.
function valeurA(param, date) {
  const dates = Object.keys(param?.values || {}).filter((d) => d <= date).sort();
  const d = dates.at(-1);
  return d ? { valeur: param.values[d], date: d } : null;
}

const premiereReference = (ref) => {
  const liste = Array.isArray(ref) ? ref : ref ? [ref] : [];
  return liste.find((r) => /loi/i.test(r?.title || '')) || liste[0] || null;
};

export async function GET(request) {
  if (!getSessionUser(request)) return unauthorized();
  try {
    const noms = Object.keys(PARAMS);
    const lus = await Promise.all(noms.map((n) => lire(PARAMS[n])));
    const p = Object.fromEntries(noms.map((n, i) => [n, lus[i]]));

    const datesBareme = Object.keys(p.bareme.brackets || {}).sort();
    const date = datesBareme.at(-1);
    if (!date) throw new Error('barème vide');
    const revenus = Number(date.slice(0, 4));
    const tranches = Object.entries(p.bareme.brackets[date]).map(([seuil, taux]) => [Number(seuil), Number(taux)]).sort((a, b) => a[0] - b[0]);

    const exiger = (nom) => {
      const v = valeurA(p[nom], date);
      if (!v || typeof v.valeur !== 'number') throw new Error(`valeur absente : ${nom}`);
      return v;
    };
    const plafond = exiger('plafond');
    const decote = { celib: exiger('decoteCelib'), couple: exiger('decoteCouple'), taux: exiger('decoteTaux') };
    const abatTaux = exiger('abatTaux');
    let abatMin = exiger('abatMin');
    let abatMax = exiger('abatMax');
    // OpenFisca publie le minimum et le maximum avec retard (décret de fin mai). En attendant, l'article 83 du CGI
    // les relève chaque année comme la limite haute de la première tranche : on applique ce rapport année par année,
    // arrondi à l'euro, depuis la dernière valeur connue (504 € en 2024 donne 509 € en 2025, comme le décret).
    let abatCalcule = false;
    const seuil1 = (br) => Object.keys(br).map(Number).sort((a, b) => a - b)[1];
    const relever = (v) => {
      if (v.date >= date) return v;
      let valeur = v.valeur;
      const suivantes = datesBareme.filter((d) => d > v.date && d <= date);
      let prec = p.bareme.brackets[datesBareme.filter((d) => d <= v.date).at(-1)];
      for (const d of suivantes) {
        valeur = Math.round(valeur * (seuil1(p.bareme.brackets[d]) / seuil1(prec)));
        prec = p.bareme.brackets[d];
      }
      abatCalcule = true;
      return { valeur, date };
    };
    abatMin = relever(abatMin);
    abatMax = relever(abatMax);

    const ref = premiereReference(p.bareme.metadata?.reference?.[date]);
    const journal = p.bareme.metadata?.official_journal_date?.[date] || null;
    const bareme = {
      revenus,
      impot: revenus + 1,
      statut: 'loi',
      source: `${ref?.title || 'Loi de finances'}${journal ? `, publiée au Journal officiel le ${new Date(`${journal}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}. Lu sur OpenFisca France.`,
      lien: ref?.href || null,
      tranches,
      plafondDemiPart: plafond.valeur,
      decote: { celib: decote.celib.valeur, couple: decote.couple.valeur, taux: decote.taux.valeur },
      abattement: { taux: abatTaux.valeur, min: abatMin.valeur, max: abatMax.valeur, ...(abatCalcule ? { calcule: true } : {}) },
    };
    if (!baremeValide(bareme)) throw new Error('valeurs incohérentes');
    const version = (/openfisca-france\/blob\/([^/]+)\//.exec(p.bareme.source || '') || [])[1] || null;
    return Response.json({ bareme, verifie_le: new Date().toISOString(), openfisca: version }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('[barème]', e.message);
    return Response.json({ error: `Barème indisponible sur OpenFisca (${e.message}). Le simulateur garde ses barèmes.` }, { status: 502, headers: { 'Cache-Control': 'no-store' } });
  }
}
