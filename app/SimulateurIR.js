"use client";
// Simulateur d'impôt sur le revenu du foyer. Calcul dans lib/impot.js, barème voté lu sur OpenFisca par /api/bareme.
// Les saisies restent dans ce navigateur.
import { useEffect, useMemo, useState } from "react";
import { BAREMES, PLAFONDS, calculerImpot, fusionnerBaremes } from "../lib/impot";

const CLE = "bf_simu_ir";
const CLE_BAREME = "bf_bareme_ir";
const DEFAUT = {
  annee: BAREMES[0].revenus, couple: true, enfants: 3, enfantsMoins6: 1,
  salaireL: 0, salaireO: 0, dons: 0, emploiDomicile: 0, garde: 0, deficitFoncier: 0, autresReductions: 0, autresCredits: 0,
  pasL: 0, pasO: 0, tauxPasL: 0, tauxPasO: 0, avance: 0,
  modeL: "net", modeO: "net", brutL: 0, brutO: 0, tauxCotisL: 18, tauxCotisO: 18,
};

// Salaire d'une personne : net imposable saisi tel quel, ou brut annuel converti en net imposable avec un taux de cotisations.
function Salaire({ id, nom, mode, setMode, brut, setBrut, taux, setTaux, net, setNet, netCalcule, aide }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <Choix label={`Saisie · ${nom}`} valeur={mode} onChange={setMode} options={[["net", "Net imposable"], ["brut", "Brut annuel"]]} />
      {mode === "brut" ? (<>
        <Champ id={`${id}-brut`} label={`Salaire brut annuel · ${nom}`} value={brut} onChange={setBrut} suffixe="€"
          aide="Le salaire négocié, avant cotisations." />
        <Champ id={`${id}-taux`} label={`Taux de cotisations déductibles · ${nom}`} value={taux} onChange={setTaux} step={0.1} suffixe="%"
          aide="Estimation, à partir de 18 % : part salariale des cotisations hors CSG non déductible (2,4 %) et CRDS (0,5 %). Valable sous le plafond de la Sécurité sociale (environ 48 000 € brut par an) ; au-dessus, les cotisations sont plus élevées. Remplace-le par le taux de tes bulletins si tu le connais." />
        <div style={AIDE}>Net imposable estimé : {fmt(netCalcule)}.</div>
      </>) : (
        <Champ id={id} label={`Salaire net imposable de l'année · ${nom}`} value={net} onChange={setNet} suffixe="€" aide={aide} />
      )}
    </div>
  );
}
const nf = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const fmt = (n) => nf.format(Math.round(n || 0));
const pct = (x, d = 1) => `${(Math.round((x || 0) * 100 * 10 ** d) / 10 ** d).toLocaleString("fr-FR")} %`;
const dateFr = (iso) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(":", " h ");
const memeBareme = (a, b) => !!a && !!b && JSON.stringify([a.tranches, a.plafondDemiPart, a.decote, a.abattement.min, a.abattement.max]) === JSON.stringify([b.tranches, b.plafondDemiPart, b.decote, b.abattement.min, b.abattement.max]);

const CARTE = { background: "#fff", borderRadius: 28, padding: 24, boxShadow: "0 1px 2px rgba(11,27,51,.05),0 18px 36px -16px rgba(18,48,92,.28)" };
const BLOC = { background: "#fff", borderRadius: 20, padding: 16, boxShadow: "0 1px 2px rgba(11,27,51,.05),0 18px 36px -16px rgba(18,48,92,.28)" };
const LABEL = { fontSize: 11, fontWeight: 600, color: "#4b5b72", marginBottom: 6, display: "block", textTransform: "uppercase", letterSpacing: "0.05em" };
const INPUT = { padding: "10px 14px", border: "1px solid #d5dde8", borderRadius: 10, fontSize: 14, width: "100%", outline: "none", boxSizing: "border-box", background: "#f6f8fb", fontFamily: "'Manrope',sans-serif", textAlign: "right" };
const AIDE = { fontSize: 11, color: "#4b5b72", marginTop: 4, lineHeight: 1.45 };
const TITRE = { fontFamily: "'Manrope',sans-serif", fontWeight: 800, fontSize: 16, margin: "0 0 16px" };

function Champ({ id, label, value, onChange, aide, step, suffixe }) {
  return (
    <div>
      <label htmlFor={id} style={LABEL}>{label}</label>
      <div style={{ position: "relative" }}>
        <input id={id} style={{ ...INPUT, paddingRight: suffixe ? 34 : 14 }} type="number" min="0" step={step || 1} inputMode="decimal" value={value || ""} placeholder="0" onChange={(e) => onChange(e.target.value === "" ? 0 : Math.max(0, +e.target.value))} />
        {suffixe && <span aria-hidden="true" style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", fontSize: 12, color: "#8392a8" }}>{suffixe}</span>}
      </div>
      {aide && <div style={AIDE}>{aide}</div>}
    </div>
  );
}

function Choix({ label, options, valeur, onChange }) {
  return (
    <div>
      <span style={LABEL}>{label}</span>
      <div role="group" aria-label={label} style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {options.map(([v, l]) => (
          <button key={String(v)} type="button" className="btn-press" aria-pressed={valeur === v} onClick={() => onChange(v)}
            style={{ minWidth: 42, minHeight: 42, maxWidth: "100%", padding: "8px 12px", lineHeight: 1.25, border: valeur === v ? "2px solid #12305c" : "1px solid #d5dde8", borderRadius: 10, cursor: "pointer", fontSize: 14, fontWeight: valeur === v ? 700 : 500, background: valeur === v ? "rgba(18,48,92,0.05)" : "#fff", color: valeur === v ? "#12305c" : "#4b5b72", flex: typeof v === "boolean" ? 1 : "none" }}>{l}</button>
        ))}
      </div>
    </div>
  );
}

function Ligne({ l, v, fort, sep, couleur, signe }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "7px 0", borderBottom: sep ? "2px solid #dde4ee" : "none", marginBottom: sep ? 4 : 0, fontSize: 13 }}>
      <span style={{ color: "#4b5b72", fontWeight: fort ? 700 : 400 }}>{l}</span>
      <span style={{ fontWeight: fort ? 800 : 600, color: couleur || "#12305c", whiteSpace: "nowrap" }}>{signe || ""}{fmt(v)}</span>
    </div>
  );
}

export function SimulateurIR() {
  const [v, setV] = useState(DEFAUT);
  const [pret, setPret] = useState(false);
  const [recu, setRecu] = useState(null);
  const [maj, setMaj] = useState({ etat: "repos", message: "" });

  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(CLE) || "null");
      if (s && typeof s === "object") setV({ ...DEFAUT, ...s });
      const b = JSON.parse(localStorage.getItem(CLE_BAREME) || "null");
      if (b?.bareme) setRecu(b);
    } catch {}
    setPret(true);
  }, []);
  useEffect(() => { if (pret) try { localStorage.setItem(CLE, JSON.stringify(v)); } catch {} }, [v, pret]);

  const baremes = useMemo(() => fusionnerBaremes(BAREMES, recu?.bareme), [recu]);
  const bareme = baremes.find((b) => b.revenus === v.annee) || baremes[0];
  const netL = v.modeL === "brut" ? Math.max(0, v.brutL * (1 - v.tauxCotisL / 100)) : v.salaireL;
  const netO = v.modeO === "brut" ? Math.max(0, v.brutO * (1 - v.tauxCotisO / 100)) : v.salaireO;
  const vc = useMemo(() => ({ ...v, salaireL: netL, salaireO: netO }), [v, netL, netO]);
  const r = useMemo(() => calculerImpot(vc, bareme), [vc, bareme]);
  const set = (k) => (val) => setV((p) => ({ ...p, [k]: val }));

  const mettreAJour = async () => {
    setMaj({ etat: "encours", message: "" });
    try {
      const res = await fetch("/api/bareme", { cache: "no-store" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.bareme) throw new Error(d.error || "Barème indisponible.");
      const ancien = baremes.find((b) => b.revenus === d.bareme.revenus);
      const projet = BAREMES.find((b) => b.statut === "projet");
      setRecu(d);
      try { localStorage.setItem(CLE_BAREME, JSON.stringify(d)); } catch {}
      const y = d.bareme.revenus;
      let message;
      if (projet && y >= projet.revenus) {
        message = memeBareme(projet, d.bareme)
          ? `Le barème des revenus ${y} est voté, avec les mêmes seuils que le projet. ${d.bareme.source}`
          : `Le barème des revenus ${y} est voté et remplace le projet de loi. ${d.bareme.source}`;
        setV((p) => ({ ...p, annee: y }));
      } else {
        message = `Dernière loi publiée : barème des revenus ${y}${memeBareme(ancien, d.bareme) ? ", identique à celui du simulateur" : ", mis à jour"}. ${d.bareme.source}`
          + (projet ? ` Le barème des revenus ${projet.revenus} n'est pas encore voté : le simulateur garde le projet de loi.` : "");
      }
      setMaj({ etat: "ok", message });
    } catch (e) {
      setMaj({ etat: "erreur", message: e.message });
    }
  };

  const soldePositif = r.solde > 0;
  const sansPas = r.totalPas === 0;
  const plafEmploi = r.plafondEmploi;
  const pasTexte = (p) => p.origine === "saisi" ? `Pris en compte : ${fmt(p.montant)}, montant saisi.` : p.origine === "taux" ? `Pris en compte : ${fmt(p.montant)}, taux appliqué au salaire net imposable.` : "Rien de saisi.";

  return (<div>
    <style dangerouslySetInnerHTML={{ __html: `.tax-grid{display:grid;grid-template-columns:1fr 1fr;gap:24px;}.tax-duo{display:grid;grid-template-columns:1fr 1fr;gap:14px;}@media(max-width:768px){.tax-grid{grid-template-columns:1fr!important;}}@media(max-width:480px){.tax-duo{grid-template-columns:1fr;}}` }} />
    <div className="tax-grid">
      <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>

        <section style={CARTE} aria-labelledby="ir-bareme">
          <h3 id="ir-bareme" style={{ ...TITRE, fontSize: 18 }}>📊 Barème et foyer</h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <Choix label="Année des revenus" valeur={bareme.revenus} onChange={set("annee")}
              options={baremes.map((b) => [b.revenus, `Revenus ${b.revenus} · impôt ${b.impot}${b.statut === "projet" ? " (projet)" : ""}`])} />
            <div style={{ padding: "10px 14px", borderRadius: 10, fontSize: 12, lineHeight: 1.5, background: bareme.statut === "projet" ? "#fff7e6" : "#f0fdf4", color: bareme.statut === "projet" ? "#8a5300" : "#166534" }}>
              <strong>{bareme.statut === "projet" ? "Projet de loi, pas encore voté." : "Barème voté."}</strong> {bareme.source}
              {bareme.lien && <> <a href={bareme.lien} target="_blank" rel="noopener noreferrer" style={{ color: "inherit", fontWeight: 700 }}>Voir le texte</a></>}
              {bareme.abattement.calcule && <div style={{ marginTop: 4 }}>Déduction de 10 % : minimum {fmt(bareme.abattement.min)} et maximum {fmt(bareme.abattement.max)} calculés selon l&apos;article 83 du CGI, en attendant le décret.</div>}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <button type="button" className="btn-press" onClick={mettreAJour} disabled={maj.etat === "encours"}
                style={{ padding: "9px 16px", background: "#12305c", color: "#f6f8fb", border: "none", borderRadius: 999, cursor: maj.etat === "encours" ? "default" : "pointer", fontSize: 13, fontWeight: 700, opacity: maj.etat === "encours" ? 0.6 : 1 }}>
                {maj.etat === "encours" ? "Vérification…" : "Mettre à jour le barème"}
              </button>
              {recu?.verifie_le && maj.etat !== "encours" && <span style={{ fontSize: 11, color: "#8392a8" }}>Vérifié le {dateFr(recu.verifie_le)}</span>}
            </div>
            {maj.message && <div role="status" style={{ fontSize: 12, lineHeight: 1.5, color: maj.etat === "erreur" ? "#b91c1c" : "#12305c", background: maj.etat === "erreur" ? "#fef2f2" : "#eef2f8", borderRadius: 10, padding: "10px 14px" }}>{maj.message}</div>}

            <Salaire id="ir-sal-l" nom="Lionel" mode={v.modeL} setMode={set("modeL")} brut={v.brutL} setBrut={set("brutL")} taux={v.tauxCotisL} setTaux={set("tauxCotisL")}
              net={v.salaireL} setNet={set("salaireL")} netCalcule={netL}
              aide={`Cumul « net imposable » du bulletin de décembre, plus les indemnités journalières imposables versées en direct par la CPAM.${netL ? ` Après déduction de 10 % : ${fmt(netL - r.abattementL)}.` : ""}`} />
            {v.couple && <Salaire id="ir-sal-o" nom="Ophélie" mode={v.modeO} setMode={set("modeO")} brut={v.brutO} setBrut={set("brutO")} taux={v.tauxCotisO} setTaux={set("tauxCotisO")}
              net={v.salaireO} setNet={set("salaireO")} netCalcule={netO}
              aide={`Cumul « net imposable » du bulletin de décembre, plus les indemnités journalières imposables versées en direct par la CPAM.${netO ? ` Après déduction de 10 % : ${fmt(netO - r.abattementO)}.` : ""}`} />}
            <Choix label="Situation" valeur={v.couple} onChange={set("couple")} options={[[true, "Marié / Pacsé"], [false, "Célibataire"]]} />
            <Choix label="Enfants à charge" valeur={v.enfants} onChange={(n) => setV((p) => ({ ...p, enfants: n, enfantsMoins6: Math.min(p.enfantsMoins6, n) }))} options={[0, 1, 2, 3, 4, 5].map((n) => [n, String(n)])} />
            <div style={{ padding: "10px 14px", background: "#eef2f8", borderRadius: 10, fontSize: 12, color: "#4b5b72" }}>
              <strong style={{ color: "#12305c" }}>{r.parts.toLocaleString("fr-FR")} parts fiscales</strong> · revenu imposable {fmt(r.revenuImposable)}
            </div>
          </div>
        </section>

        <section style={CARTE} aria-labelledby="ir-red">
          <h3 id="ir-red" style={TITRE}>💚 Réductions et crédits d&apos;impôt</h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <Champ id="ir-dons" label="Dons aux associations (versés)" value={v.dons} onChange={set("dons")} suffixe="€"
              aide={`Réduction de 66 %, versements retenus jusqu'à 20 % du revenu imposable.${r.redDons ? ` Réduction : ${fmt(r.redDons)}.` : ""}`} />
            <Champ id="ir-emploi" label="Emploi à domicile (dépensé)" value={v.emploiDomicile} onChange={set("emploiDomicile")} suffixe="€"
              aide={`Crédit de 50 %, dépenses retenues jusqu'à ${fmt(plafEmploi)} pour ${v.enfants} enfant${v.enfants > 1 ? "s" : ""}.${r.credEmploi ? ` Crédit : ${fmt(r.credEmploi)}.` : ""}`} />
            <div className="tax-duo">
              <Champ id="ir-garde" label="Garde hors du domicile" value={v.garde} onChange={set("garde")} suffixe="€"
                aide={`Crédit de 50 %, ${fmt(PLAFONDS.gardeParEnfant)} de dépenses par enfant.${r.credGarde ? ` Crédit : ${fmt(r.credGarde)}.` : ""}`} />
              <Choix label="Enfants de moins de 6 ans" valeur={Math.min(v.enfantsMoins6, v.enfants)} onChange={set("enfantsMoins6")} options={Array.from({ length: v.enfants + 1 }, (_, n) => [n, String(n)])} />
            </div>
            <Champ id="ir-deficit" label="Déficit foncier" value={v.deficitFoncier} onChange={set("deficitFoncier")} suffixe="€"
              aide={`Déduit du revenu, pas de l'impôt, jusqu'à ${fmt(PLAFONDS.deficitFoncier)} par an.`} />
            <Champ id="ir-autres-red" label="Autres réductions" value={v.autresReductions} onChange={set("autresReductions")} suffixe="€" aide="Elles ne baissent l'impôt que jusqu'à zéro." />
            <Champ id="ir-autres-cred" label="Autres crédits d'impôt" value={v.autresCredits} onChange={set("autresCredits")} suffixe="€" aide="Remboursés s'ils dépassent l'impôt." />
            {r.reductionsPerdues > 0 && <div style={{ fontSize: 12, color: "#8a5300", background: "#fff7e6", borderRadius: 10, padding: "8px 12px" }}>{fmt(r.reductionsPerdues)} de réductions dépassent l&apos;impôt et sont perdues.</div>}
          </div>
        </section>

        <section style={CARTE} aria-labelledby="ir-pas">
          <h3 id="ir-pas" style={TITRE}>🏦 Prélèvement à la source</h3>
          <p style={{ ...AIDE, marginTop: -6, marginBottom: 14, fontSize: 12 }}>
            Mets le total prélevé sur l&apos;année : ligne « Impôt sur le revenu prélevé à la source » de vos bulletins, additionnée sur les 12 mois, plus ce que la CPAM a prélevé sur ses indemnités. Sans ce total, indique le taux : le site l&apos;applique au salaire net imposable, comme l&apos;employeur.
          </p>
          <div className="tax-duo">
            {[["L", "Lionel"], ...(v.couple ? [["O", "Ophélie"]] : [])].map(([k, nom]) => (
              <div key={k} style={{ display: "flex", flexDirection: "column", gap: 10, padding: 14, borderRadius: 16, background: "#f6f8fb", border: "1px solid #e3e9f2" }}>
                <Champ id={`ir-pas-${k}`} label={`Prélevé sur l'année · ${nom}`} value={v[`pas${k}`]} onChange={set(`pas${k}`)} suffixe="€" />
                <Champ id={`ir-taux-${k}`} label="Ou taux PAS" value={v[`tauxPas${k}`]} onChange={set(`tauxPas${k}`)} step={0.1} suffixe="%" />
                <div style={{ ...AIDE, marginTop: 0 }}>{pasTexte(k === "L" ? r.pasL : r.pasO)}</div>
              </div>
            ))}
          </div>
          <div style={{ marginTop: 14 }}>
            <Champ id="ir-avance" label="Avance reçue en janvier" value={v.avance} onChange={set("avance")} suffixe="€"
              aide="Avance de 60 % sur les crédits emploi à domicile et garde d'enfants, versée en janvier. Déjà touchée, elle est reprise dans le solde de l'été." />
          </div>
          {r.tauxSurSalaires > 0 && <div style={{ ...AIDE, marginTop: 12 }}>Repère : votre impôt représente {pct(r.tauxSurSalaires)} de vos salaires nets imposables.</div>}
        </section>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
        <div style={{ background: "linear-gradient(135deg,#12305c,#2a5394)", borderRadius: 16, padding: 28, color: "#f6f8fb" }}>
          <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.08em", color: "#c9d5e8", marginBottom: 8 }}>{r.impotDu < 0 ? "Crédit d'impôt remboursé" : `Impôt ${bareme.impot} sur les revenus ${bareme.revenus}`}</div>
          <div style={{ fontFamily: "'Manrope',sans-serif", fontWeight: 800, fontSize: 42, lineHeight: 1 }}>{fmt(Math.abs(r.impotDu))}</div>
          <div style={{ fontSize: 14, color: "#c9d5e8", marginTop: 8 }}>{r.impotDu > 0 ? `soit ${fmt(r.impotDu / 12)} par mois` : r.impotDu < 0 ? "les crédits dépassent l'impôt" : "pas d'impôt"}</div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
          {[["Taux moyen", pct(r.tauxMoyen)], ["TMI", pct(r.tmi, 0)], ["Parts", r.parts.toLocaleString("fr-FR")]].map(([l, val]) => (
            <div key={l} style={{ ...BLOC, padding: 14, textAlign: "center" }}><div style={{ fontSize: 10, color: "#4b5b72", textTransform: "uppercase", marginBottom: 4 }}>{l}</div><div style={{ fontSize: 20, fontWeight: 800, color: "#12305c" }}>{val}</div></div>
          ))}
        </div>

        <div style={{ background: sansPas ? "#f6f8fb" : soldePositif ? "#fef2f2" : "#f0fdf4", borderRadius: 14, padding: 20, border: `2px solid ${sansPas ? "#d5dde8" : soldePositif ? "#fca5a5" : "#86efac"}` }}>
          <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: sansPas ? "#4b5b72" : soldePositif ? "#b91c1c" : "#15803d", marginBottom: 8 }}>
            {soldePositif ? "💳 Reste à payer à la régularisation" : r.solde < 0 ? "💰 Remboursement attendu" : "Solde"}
          </div>
          <div style={{ fontFamily: "'Manrope',sans-serif", fontWeight: 800, fontSize: 36, color: sansPas ? "#12305c" : soldePositif ? "#b91c1c" : "#15803d" }}>{fmt(Math.abs(r.solde))}</div>
          <div style={{ fontSize: 12, color: "#4b5b72", marginTop: 8, display: "flex", flexDirection: "column", gap: 3 }}>
            <span>Impôt dû : {fmt(r.impotDu)}</span>
            <span>Prélevé à la source : −{fmt(r.totalPas)}</span>
            {r.avance > 0 && <span>Avance déjà reçue : +{fmt(r.avance)}</span>}
          </div>
          {sansPas && <div style={{ marginTop: 10, fontSize: 12, color: "#4b5b72", fontStyle: "italic" }}>Renseigne le prélèvement à la source pour connaître le solde réel.</div>}
        </div>

        <div style={BLOC}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#4b5b72", textTransform: "uppercase", marginBottom: 12 }}>Décomposition du calcul</div>
          <Ligne l="Salaires nets imposables" v={netL + (v.couple ? netO : 0)} />
          <Ligne l="− Déduction de 10 %" v={r.abattementL + r.abattementO} signe="−" couleur="#15803d" />
          {r.deficit > 0 && <Ligne l="− Déficit foncier" v={r.deficit} signe="−" couleur="#15803d" />}
          <Ligne l="= Revenu imposable" v={r.revenuImposable} fort sep />
          <Ligne l={`Impôt du barème (${r.parts.toLocaleString("fr-FR")} parts)`} v={r.impotParts} />
          {r.plafonnement > 0 && <Ligne l="+ Plafonnement du quotient familial" v={r.plafonnement} signe="+" couleur="#b91c1c" />}
          {r.decote > 0 && <Ligne l="− Décote" v={r.decote} signe="−" couleur="#15803d" />}
          <Ligne l="= Impôt brut" v={r.impotBrut} fort sep />
          {r.reductions > 0 && <Ligne l="− Réductions d'impôt" v={r.reductions} signe="−" couleur="#15803d" />}
          {r.credits > 0 && <Ligne l="− Crédits d'impôt" v={r.credits} signe="−" couleur="#15803d" />}
          {(r.reductions > 0 || r.credits > 0) && <Ligne l="= Impôt dû" v={r.impotDu} fort sep />}
          <Ligne l="− Prélevé à la source" v={r.totalPas} signe="−" couleur="#6d28d9" />
          {r.avance > 0 && <Ligne l="+ Avance reçue en janvier" v={r.avance} signe="+" couleur="#b91c1c" />}
          <Ligne l={soldePositif ? "= Reste à payer" : "= Remboursement"} v={Math.abs(r.solde)} fort couleur={soldePositif ? "#b91c1c" : "#15803d"} />
        </div>

        <div style={BLOC}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#4b5b72", textTransform: "uppercase", marginBottom: 12 }}>Détail par tranche, revenus {bareme.revenus}</div>
          {r.detail.map((d, i) => (
            <div key={d.bas} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "8px 0", borderBottom: i < r.detail.length - 1 ? "1px solid #eef2f8" : "none", fontSize: 13 }}>
              <span style={{ color: "#4b5b72" }}>{fmt(d.bas)} à {d.haut === Infinity ? "plus" : fmt(d.haut)} par part</span>
              <span style={{ display: "flex", gap: 16 }}><span style={{ color: "#4b5b72", minWidth: 36, textAlign: "right" }}>{pct(d.taux, 0)}</span><span style={{ fontWeight: 600, minWidth: 80, textAlign: "right" }}>{fmt(d.montant)}</span></span>
            </div>
          ))}
          <div style={{ ...AIDE, marginTop: 10 }}>Plafond de l&apos;avantage par demi-part : {fmt(bareme.plafondDemiPart)}. Décote : {fmt(v.couple ? bareme.decote.couple : bareme.decote.celib)} moins {pct(bareme.decote.taux, 2)} de l&apos;impôt brut.</div>
        </div>

        <div style={{ padding: "12px 14px", background: "#eef2f8", borderRadius: 10, fontSize: 11, color: "#4b5b72", lineHeight: 1.6 }}>
          Simulation sur les salaires du foyer. Frais réels, versements PER, revenus fonciers, revenus du capital et parent isolé ne sont pas pris en compte. Ton avis d&apos;imposition fait foi.
        </div>
      </div>
    </div>
  </div>);
}
