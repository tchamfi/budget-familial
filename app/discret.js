"use client";
// Mode discret : masque tous les montants affichés par le site (« 214 380 € » devient « ••• € »).
// Le choix est gardé dans le navigateur. Les pourcentages, dates et libellés restent visibles.
//
// Le masque agit sur le texte déjà affiché, sans toucher aux composants : chaque nœud de texte qui contient
// un montant reçoit sa version masquée, l'original est gardé à part et remis quand on réaffiche.
// React ne relit jamais le texte du DOM, il écrit seulement la nouvelle valeur quand elle change :
// l'observateur la masque alors avant l'affichage suivant. Les champs de saisie et l'axe vertical des
// graphiques sont floutés en CSS (voir GlobalStyles, html[data-discret]).
import { useCallback, useEffect, useState } from "react";

const CLE = "bf_montants_masques";
const MASQUE = "•••";
const ESP = "[ \\u00a0\\u202f\\u2009]";
// Nombre à la française : groupes de trois chiffres (« 214 380 », « 1.234 »), décimales facultatives.
// Les groupes stricts évitent d'avaler une date voisine (« juin 2026, 214 380 € »).
const NOMBRE = `([−\\-+]${ESP}?)?\\d+(?:[ .\\u00a0\\u202f\\u2009]\\d{3})*(?:[,.]\\d+)?`;
const DEVISE = `${ESP}?(?:k|K|M|Md|Mds)?${ESP}?(€|euros?\\b|EUR\\b|USD\\b|\\$US|\\$|£|CHF\\b)`;
const MONTANT = new RegExp(`${NOMBRE}${DEVISE}`, "g");
const FIN_NOMBRE = new RegExp(`${NOMBRE}(${ESP}*)$`);
const DEBUT_DEVISE = new RegExp(`^${DEVISE}`);
const ATTRIBUTS = ["title", "aria-label"];
const IGNORES = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA"]);

const signe = (s) => (s ? s.trim() : "");
// L'ordre de grandeur (k, M) disparaît aussi : « 210 k€ » devient « ••• € ».
export const masquerTexte = (s) => s.replace(MONTANT, (m, sg, devise) => `${signe(sg)}${MASQUE} ${devise}`);

let textes = new WeakMap(); // nœud de texte -> { orig, masque }
let attributs = new WeakMap(); // élément -> { attribut: { orig, masque } }

const exclu = (el) => !el || (el.nodeType === 1 && (IGNORES.has(el.tagName) || el.closest("[data-montants-visibles]")));

// Texte voisin d'un nœud, en traversant un élément frère (« <strong>1 234</strong> € »).
function voisin(t, sens) {
  let s = sens < 0 ? t.previousSibling : t.nextSibling;
  while (s && s.nodeType === 8) s = sens < 0 ? s.previousSibling : s.nextSibling;
  if (!s) return null;
  if (s.nodeType === 3) return s;
  if (s.nodeType !== 1 || IGNORES.has(s.tagName)) return null;
  const w = document.createTreeWalker(s, NodeFilter.SHOW_TEXT);
  let premier = w.nextNode();
  if (sens > 0) return premier;
  let dernier = premier;
  while (premier) { dernier = premier; premier = w.nextNode(); }
  return dernier;
}

function traiterTexte(t) {
  const v = t.nodeValue;
  if (!v || !/\d|€|EUR|USD|£|\$|CHF|euro/i.test(v)) return;
  const deja = textes.get(t);
  if (deja && deja.masque === v) return;
  if (exclu(t.parentNode)) return;
  let m = /\d/.test(v) ? masquerTexte(v) : v;
  // Montant coupé en deux nœuds : « {n.toLocaleString()} € » ou « {Math.round(g / 1000)} k€ ».
  if (/\d[    ]*$/.test(m)) {
    const s = voisin(t, 1);
    if (s && DEBUT_DEVISE.test(s.nodeValue || "")) m = m.replace(FIN_NOMBRE, (x, sg, fin) => `${signe(sg)}${MASQUE}${fin}`);
  }
  // Nœud qui commence par la devise : masque le nombre du nœud précédent, puis retire k ou M.
  if (DEBUT_DEVISE.test(m)) {
    const p = voisin(t, -1);
    if (p && p !== t) {
      traiterTexte(p);
      if ((p.nodeValue || "").trimEnd().endsWith(MASQUE)) m = m.replace(/^([    ]*)(?:Mds|Md|k|K|M)[    ]?(?=€|euro|EUR)/, "$1");
    }
  }
  if (m !== v) {
    textes.set(t, { orig: v, masque: m });
    t.nodeValue = m;
  }
}

function traiterAttributs(el) {
  for (const a of ATTRIBUTS) {
    const v = el.getAttribute(a);
    if (!v || !/\d/.test(v)) continue;
    const rec = attributs.get(el) || {};
    if (rec[a] && rec[a].masque === v) continue;
    const m = masquerTexte(v);
    if (m === v) continue;
    rec[a] = { orig: v, masque: m };
    attributs.set(el, rec);
    el.setAttribute(a, m);
  }
}

function traiter(n) {
  if (n.nodeType === 3) return traiterTexte(n);
  if (n.nodeType !== 1 || exclu(n)) return;
  traiterAttributs(n);
  const w = document.createTreeWalker(n, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (x) => (x.nodeType === 1 && (IGNORES.has(x.tagName) || x.hasAttribute("data-montants-visibles")) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let x = w.nextNode(); x; x = w.nextNode()) {
    if (x.nodeType === 3) traiterTexte(x);
    else traiterAttributs(x);
  }
}

// Remet les originaux, sauf là où React a écrit une nouvelle valeur entre-temps.
function restaurer(racine) {
  const w = document.createTreeWalker(racine, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let x = w.currentNode; x; x = w.nextNode()) {
    if (x.nodeType === 3) {
      const e = textes.get(x);
      if (e && x.nodeValue === e.masque) x.nodeValue = e.orig;
    } else {
      const rec = attributs.get(x);
      if (rec) for (const [a, e] of Object.entries(rec)) if (x.getAttribute(a) === e.masque) x.setAttribute(a, e.orig);
    }
  }
  textes = new WeakMap();
  attributs = new WeakMap();
}

export function useMontantsMasques() {
  const [masques, setMasques] = useState(false);
  useEffect(() => {
    try { if (localStorage.getItem(CLE) === "1") setMasques(true); } catch {}
  }, []);
  useEffect(() => {
    if (!masques) return undefined;
    const html = document.documentElement;
    html.setAttribute("data-discret", "");
    traiter(document.body);
    const obs = new MutationObserver((liste) => {
      for (const r of liste) {
        if (r.type === "characterData") traiterTexte(r.target);
        else if (r.type === "attributes") traiterAttributs(r.target);
        else r.addedNodes.forEach(traiter);
      }
    });
    obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTS });
    return () => {
      obs.disconnect();
      html.removeAttribute("data-discret");
      restaurer(document.body);
    };
  }, [masques]);
  const basculer = useCallback(() => {
    setMasques((m) => {
      try { localStorage.setItem(CLE, m ? "0" : "1"); } catch {}
      return !m;
    });
  }, []);
  return [masques, basculer];
}

// Bouton œil du bandeau.
export function BoutonMontants({ masques, onClick }) {
  const libelle = masques ? "Afficher les montants" : "Masquer les montants";
  return (
    <button type="button" className="discret-btn" onClick={onClick} aria-pressed={masques} aria-label={libelle} title={libelle} data-montants-visibles="">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
        <circle cx="12" cy="12" r="3" />
        {masques && <path d="M3 3l18 18" />}
      </svg>
      <span className="discret-txt">{masques ? "Montants masqués" : "Masquer"}</span>
    </button>
  );
}
