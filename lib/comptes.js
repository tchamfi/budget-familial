// Titulaire de chaque compte et patrimoine de chacun.
// Règle de la famille : un compte qui porte le prénom d'une fille est à elle, même si Finary
// le range chez un parent (exemple : LIVRET A Camille déclaré au nom d'Ophélie).
import { filleDans } from "./flux";

export function lireTitulaires(s) {
  try {
    const a = JSON.parse(s || "[]");
    return Array.isArray(a) ? a.map((o) => ({ name: String(o.name || "").trim(), share: +o.share || 0 })).filter((o) => o.name) : [];
  } catch {
    return [];
  }
}

const DETTE = new Set(["loan", "credit"]);

// Ajoute à un compte : owners (titulaires retenus par le site), ownersFinary (ceux de Finary)
// et rattache (le prénom de la fille quand le site a changé de titulaire, sinon null).
export function rattacher(c) {
  const finary = lireTitulaires(c.titulaires);
  const fille = DETTE.has(c.type) ? null : filleDans(c.nom || "");
  if (fille && !finary.some((o) => o.name === fille)) return { ...c, owners: [{ name: fille, share: 1 }], ownersFinary: finary, rattache: fille };
  return { ...c, owners: finary, ownersFinary: finary, rattache: null };
}

// Relevé Finary de chacun (une ligne par personne, plus Foyer), corrigé des comptes rattachés :
// leur solde passe du titulaire Finary à la fille. Le total du foyer ne bouge pas.
export function corrigerReleve(snap, comptes) {
  const rows = snap.map((r) => ({ ...r }));
  if (!rows.length) return rows;
  const ligne = (p) => {
    let r = rows.find((x) => x.personne === p);
    if (!r) {
      r = { personne: p, date: rows[0].date, actifs: 0, dettes: 0, net: 0 };
      rows.push(r);
    }
    return r;
  };
  const bouger = (r, x) => {
    if (r.actifs != null) r.actifs += x;
    if (r.net != null) r.net += x;
  };
  for (const c of comptes) {
    if (!c.rattache) continue;
    const v = c.solde_eur || 0;
    for (const o of c.ownersFinary) bouger(ligne(o.name), -v * o.share);
    bouger(ligne(c.rattache), v);
  }
  return rows;
}

// Phrase qui explique chaque changement de titulaire, pour les notes des onglets.
export function noteRattachements(comptes, eur) {
  const r = comptes.filter((c) => c.rattache);
  if (!r.length) return null;
  const de = (c) => {
    const n = c.ownersFinary.map((o) => o.name).join(" et ") || "personne";
    return `${/^[AEIOUÉ]/.test(n) ? "d'" : "de "}${n}`;
  };
  return `${r.map((c) => `${c.nom} (${eur(c.solde_eur)}) est compté chez ${c.rattache}. Finary le range encore au nom ${de(c)}.`).join(" ")} Change son détenteur dans l'app Finary pour aligner les deux.`;
}
