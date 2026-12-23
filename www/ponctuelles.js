// Klad — échéances ponctuelles, « Grosses échéances » (2.7.0) : solde d'impôt, taxe foncière, régularisation de charges,
// appel exceptionnel, autre. Saisies par l'utilisateur (S.budget.ponctuelles, bloc chiffré « budget ») : rien n'est créé
// ni compté sans son action, et sans échéance enregistrée aucun calcul de l'appli ne change. Fonctions pures, testées
// dans node (test/lot270.test.mjs). Montants en centimes entiers. Klad ne déplace jamais d'argent.
//
// Échéance : { id, type, label, an, etat: 'estimee' | 'avis', montant, dates: [{ date, montant, paye? }],
// payeur: 'commun' | 'perso', partage: { mode: 'moitie' | 'impot' | 'autre', pg }, retouche? }.
// « paye » d'une date : « compte|opération » (rattachée à la main, ou reconnue puis figée à l'enregistrement d'une
// fiche, avec le montant réellement prélevé), 'main' (marquée payée), 'non' (rattachement automatique refusé) ;
// absent : reconnaissance automatique. « Payée » se déduit (toutes les dates payées).
// « prevu » (date ou échéance) : montant d'avant le figeage, rendu si le paiement est détaché.
(function (g) {
  'use strict';

  const M = () => g.KladModele;
  const KB = () => g.KladBudget;
  const KC = () => g.KladCommun;
  const isObj = o => o != null && typeof o === 'object' && !Array.isArray(o);
  const plusJours = (d, n) => M().plusJours(d, n);
  const dDiff = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);

  // Nom générique de chaque type (le seul transmis à Grafit et écrit au journal).
  const TYPES = { impot: 'Solde d\'impôt', fonciere: 'Taxe foncière', charges: 'Régularisation de charges', appel: 'Appel exceptionnel', autre: 'Autre échéance' };
  const COURTS = { impot: 'Solde d\'impôt', fonciere: 'Taxe foncière', charges: 'Régul. de charges', appel: 'Appel exceptionnel', autre: 'Autre' };
  const LIBRES = ['charges', 'appel', 'autre'];                // types à libellé libre
  const AVANT = 10, APRES = 45;                                 // fenêtre de reconnaissance autour de la date (jours)
  const SEUIL_QUATRE = 30000;                                   // solde d'impôt : au-delà de 300 €, en quatre fois
  const COMPTES = ['commun', 'courant', 'carte_differee', 'paiement_en_ligne'];
  // libellés normalisés (majuscules sans accents) : « FONCI » désigne la taxe foncière, sauf ces mots
  const RX_FONCI = /FONCI/, RX_PAS_TF = /REVENUS? FONCIERS?|ACOMPTE|FONCIA|CREDIT FONCIER|A LA SOURCE/;
  const RX_PAS_IMPOT = /FONCI|HABITATION|ACOMPTE|A LA SOURCE/;
  const norme = txt => M().cleLibelle(txt);

  // ------------------------------------------------------------ données
  // Entrée mal formée (données abîmées) : ignorée par tous les calculs et les écrans, jamais effacée.
  const possede = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const montantOk = v => Number.isFinite(v) && v >= 0;
  const valide = e => isObj(e) && typeof e.id === 'string' && typeof e.type === 'string' && possede(TYPES, e.type) && montantOk(e.montant) &&
    Array.isArray(e.dates) && e.dates.length > 0 && e.dates.every(d => isObj(d) && M().dateValide(d.date) && montantOk(d.montant));
  const liste = S => (S && S.budget && Array.isArray(S.budget.ponctuelles) ? S.budget.ponctuelles.filter(valide) : []);
  const trouver = (S, id) => liste(S).find(e => e.id === id) || null;
  const nom = e => (e && LIBRES.indexOf(e.type) >= 0 && typeof e.label === 'string' && e.label.trim()) || TYPES[e && e.type] || 'Échéance';
  const generique = e => TYPES[e && e.type] || 'Échéance';
  const cle = r => r.cid + '|' + r.id;

  // ------------------------------------------------------------ dates d'office
  const ouvreApres = d => { const C = KC(); for (let i = 0; i < 10 && C && !C.ouvre(d); i++) d = plusJours(d, 1); return d; };
  // Répartition au centime : parts égales, le reste sur la première.
  function repartir(montant, n) {
    const p = Math.floor(montant / n), out = [];
    for (let i = 0; i < n; i++) out.push(i ? p : montant - p * (n - 1));
    return out;
  }
  function datesDOffice(type, an, montant, auj) {
    montant = Math.max(0, Math.round(montant || 0));
    if (type === 'impot') {
      const J = montant > SEUIL_QUATRE ? ['09-25', '10-25', '11-25', '12-27'] : ['09-25'], m = repartir(montant, J.length);
      return J.map((j, i) => ({ date: ouvreApres(an + '-' + j), montant: m[i] }));
    }
    if (type === 'fonciere') return [{ date: an + '-10-15', montant }];
    return [{ date: plusJours(auj, 30), montant }];
  }
  // Date payée : « ok » (posé par figer d'après la reconnaissance) ; sinon d'après « paye ».
  const fixe = x => (x.ok != null ? x.ok : x.paye != null && x.paye !== 'non');
  // Répartit « rest » sur les dates non payées : retouchées, la différence va à la dernière ; sinon parts égales.
  function distribuer(libres, rest, retouche) {
    if (!libres.length) return;
    const der = libres[libres.length - 1], autres = libres.slice(0, -1).reduce((t, x) => t + x.montant, 0);
    if (retouche && rest - autres >= 0) der.montant = rest - autres;
    else repartir(rest, libres.length).forEach((v, i) => { libres[i].montant = v; });
  }
  // Nouveau montant : tant que les dates n'ont pas été retouchées, elles sont reproposées ; sinon gardées. Les dates
  // payées gardent leur montant : seul le reste (montant − déjà payé) est réparti. → dates (total = montant, si une date
  // au moins reste à payer et que le montant couvre le déjà payé).
  function redistribuer(type, an, montant, dates, retouche, auj) {
    montant = Math.max(0, Math.round(montant || 0));
    if (!retouche && !(dates || []).some(x => fixe(x) || x.paye != null)) {
      if (type === 'impot' || type === 'fonciere') return datesDOffice(type, an, montant, auj);
      if (dates && dates.length === 1) return [Object.assign({}, dates[0], { montant })];
      if (!dates || !dates.length) return datesDOffice(type, an, montant, auj);
    }
    const out = dates.map(x => Object.assign({}, x)), libres = out.filter(x => !fixe(x));
    const paye = out.filter(fixe).reduce((t, x) => t + x.montant, 0);
    distribuer(libres, Math.max(0, montant - paye), retouche);
    return out;
  }

  // ------------------------------------------------------------ reconnaissance du paiement
  const debits = B => B.memo.pDeb || (B.memo.pDeb = B.rows.filter(r => !r.ecart && r.m < 0 && r.date <= B.auj && COMPTES.indexOf(r.role) >= 0));
  const interne = (B, r) => r.type === 'interne' || (r.role !== 'commun' && r.sub === B.R.commun.contribution);
  // Le débit r peut-il régler la date x de l'échéance e ? Libellé du bon type, et montant toujours proche : 2 € sur
  // avis ; estimée : 15 %, ou 30 % si le libellé est explicite (« FONCI » pour la taxe, motif « solde » pour l'impôt).
  function correspond(B, e, x, r) {
    if (e.type !== 'impot' && e.type !== 'fonciere') return false;   // charges, appel, autre : à la main seulement
    if (interne(B, r)) return false;
    const I = KC() ? KC().reglages(B).impots : null, L = norme(r.label);
    const fisc = !!(I && I.motif && I.motif.test(r.label)), source = !!(I && I.source && I.source.test(r.label));
    const proche = pc => Math.abs(-r.m - x.montant) <= (e.etat === 'avis' ? 200 : Math.round(x.montant * pc / 100));
    if (e.type === 'fonciere') {
      if (RX_PAS_TF.test(L) || source) return false;
      return RX_FONCI.test(L) ? proche(30) : fisc && proche(15);
    }
    if (RX_PAS_IMPOT.test(L) || source) return false;
    if (I && I.solde && I.solde.test(r.label)) return proche(30);
    return fisc && proche(15);
  }
  // → [{ e, dates: [{ i, date, montant, brut, ligne, payee, auto, main, introuvable }], payee, restant, retard (première
  //   date passée non payée) | null, prochaine (première date non payée à venir) | null }], pour la liste L.
  function calculer(B, L) {
    const out = L.map(e => ({ e, dates: e.dates.map((x, i) => ({ i, date: x.date, montant: x.montant, brut: (typeof x.paye === 'string' && x.paye) || null, ligne: null, payee: false, auto: false, main: false, introuvable: false })) }));
    if (L.length) {
      const parCle = new Map(debits(B).map(r => [cle(r), r])), pris = new Set();
      for (const s of out) for (const d of s.dates) {
        if (d.brut === 'main') { d.payee = d.main = true; }
        else if (d.brut && d.brut !== 'non') {
          const r = parCle.get(d.brut);
          if (r) { if (!pris.has(d.brut)) { d.ligne = r; d.payee = true; pris.add(d.brut); } }
          // opération rattachée disparue : impôt et taxe, on la recherche de nouveau ; autres types : l'utilisateur l'a
          // dit payée (l'argent est sorti), elle le reste jusqu'à ce qu'il la détache
          else if (s.e.type === 'impot' || s.e.type === 'fonciere') d.brut = null;
          else d.payee = d.introuvable = true;
        }
      }
      const paires = [];
      for (const s of out) for (const d of s.dates) {
        if (d.brut || d.montant <= 0) continue;
        const du = plusJours(d.date, -AVANT), au = plusJours(d.date, APRES);
        for (const r of debits(B)) {
          if (r.date < du || r.date > au || pris.has(cle(r)) || !correspond(B, s.e, d, r)) continue;
          paires.push({ d, r, j: Math.abs(dDiff(d.date, r.date)), m: Math.abs(-r.m - d.montant) });
        }
      }
      paires.sort((a, b) => a.j - b.j || a.m - b.m || (a.d.date < b.d.date ? -1 : a.d.date > b.d.date ? 1 : 0));
      for (const p of paires) {
        if (p.d.payee || pris.has(cle(p.r))) continue;
        p.d.ligne = p.r; p.d.payee = p.d.auto = true; pris.add(cle(p.r));
      }
    }
    for (const s of out) {
      const dues = s.dates.filter(d => !d.payee).sort((a, b) => a.date < b.date ? -1 : 1);
      s.payee = !dues.length;
      s.restant = dues.reduce((t, d) => t + d.montant, 0);
      s.retard = dues.find(d => d.date < B.auj) || null;
      s.prochaine = dues.find(d => d.date >= B.auj) || null;
    }
    return out;
  }
  const etats = B => B.memo.ponc || (B.memo.ponc = calculer(B, liste(B.S)));

  // ------------------------------------------------------------ figeage des paiements
  // Copie de l'échéance x (enregistrée ou brouillon de fiche) où chaque paiement reconnu est figé : « paye » = l'opération,
  // montant = prélèvement réel (« prevu » garde le montant d'avant). Les dates non payées gardent leur montant : les
  // répartir de nouveau les éloignerait des prochains prélèvements, qui ne seraient plus reconnus ; le total suit.
  // Opération rattachée à la main d'un montant bien différent (plus de 2 € sur avis, 30 % si estimée) : plus petite, le
  // reste devient une date non payée (« de » = l'opération) ; plus grande, elle règle aussi les dates suivantes (« pris »).
  // Chaque date porte « ok » (payée). → { e, s (son état) }.
  function geler(B, x) {
    const e = Object.assign({}, x, { dates: x.dates.map(d => Object.assign({}, d)) });
    const L = liste(B.S).slice();
    let k = L.findIndex(y => y.id === e.id);
    if (k >= 0) L[k] = e; else k = L.push(e) - 1;
    const s = calculer(B, L)[k], restes = [];
    let change = false;
    s.dates.forEach((q, i) => { e.dates[i].ok = q.payee; });
    s.dates.forEach((q, i) => {
      const d = e.dates[i];
      if (!q.ligne) return;
      const c = cle(q.ligne), m = -q.ligne.m;
      if (d.paye !== c) { d.paye = c; change = true; }
      if (d.montant === m) return;
      const ecart = d.montant - m, grand = !q.auto && Math.abs(ecart) > (e.etat === 'avis' ? 200 : Math.round(d.montant * 0.3));
      if (d.prevu == null) d.prevu = d.montant;
      d.montant = m; change = true;
      if (grand && ecart > 0) restes.push({ apres: d, x: { date: d.date, montant: ecart, de: c, ok: false } });
      if (grand && ecart < 0) {
        let trop = -ecart;
        for (const z of e.dates) if (!z.ok && trop > 0) { const v = Math.min(z.montant, trop); z.montant -= v; trop -= v; d.pris = (d.pris || 0) + v; }
      }
    });
    if (change) {
      for (const z of restes) e.dates.splice(e.dates.indexOf(z.apres) + 1, 0, z.x);
      e.dates = e.dates.filter(d => d.ok || d.montant > 0);
      e.montant = totalDates(e.dates);
    }
    return { e, s: change ? calculer(B, L)[k] : s };
  }
  const figer = (B, x) => geler(B, x).e;
  const totalDates = L => L.reduce((t, d) => t + d.montant, 0);
  // Reste à payer après le rattachement de l'opération c (centimes ; 0 : elle règle tout ce qui était prévu à cette date).
  const resteDe = (S, id, c) => { const e = trouver(S, id); return e ? totalDates(e.dates.filter(d => d.de === c && !fixe(d))) : 0; };
  const etat = (B, id) => etats(B).find(s => s.e.id === id) || null;
  // Dates non payées, avec leur échéance.
  const payeurDe = e => (e.payeur === 'perso' ? 'perso' : 'commun');
  function dues(B, payeur) {
    const out = [];
    for (const s of etats(B)) {
      if (payeur && payeurDe(s.e) !== payeur) continue;
      for (const d of s.dates) if (!d.payee && d.montant > 0) out.push({ e: s.e, d, n: s.dates.length });
    }
    return out.sort((a, b) => a.d.date < b.d.date ? -1 : a.d.date > b.d.date ? 1 : 0);
  }
  // Opérations qui règlent une date : Map(« compte|opération » → { e, i }).
  function paiements(B) {
    const out = new Map();
    for (const s of etats(B)) for (const d of s.dates) if (d.ligne) out.set(cle(d.ligne), { e: s.e, i: d.i });
    return out;
  }
  function lignesPayees(B, type, an) {
    const out = [];
    for (const s of etats(B)) if (s.e.type === type && +s.e.an === +an) for (const d of s.dates) if (d.ligne) out.push(d.ligne);
    return out;
  }
  // Débits plausibles pour un rattachement à la main : fenêtre (étendue jusqu'à aujourd'hui), montant proche en premier.
  // virement parti vers le compte commun : pas le paiement d'une échéance (l'argent reste dans le couple)
  function versCommun(B, r) {
    if (interne(B, r) || r.type === 'epargne') return true;           // mouvements internes, épargne comprise
    if (r.role === 'commun') return false;
    const L = norme(r.label);
    if (!/^VIR/.test(L)) return false;
    return /\b(COMMUN|JOINT)\b/.test(L) || (B.D.virements || []).some(v => v.qui === 'moi' && Math.abs(-r.m - v.montant) < 1) ||
      B.rows.some(a => a.role === 'commun' && !a.ecart && Math.abs(a.m + r.m) < 1 && Math.abs(dDiff(r.date, a.date)) <= 5);
  }
  function candidats(B, id, i, max) {
    const x = trouver(B.S, id), d = x && figer(B, x).dates[i];
    if (!d) return [];
    const pris = paiements(B), du = plusJours(d.date, -AVANT), au = plusJours(d.date, APRES) > B.auj ? plusJours(d.date, APRES) : B.auj;
    return debits(B).filter(r => r.date >= du && r.date <= au && !pris.has(cle(r)) && !versCommun(B, r))
      .sort((a, b) => Math.abs(-a.m - d.montant) - Math.abs(-b.m - d.montant) || Math.abs(dDiff(d.date, a.date)) - Math.abs(dDiff(d.date, b.date)))
      .slice(0, max || 8);
  }

  // ------------------------------------------------------------ pas de double compte
  const anneesDe = (B, type, payeur) => new Set(liste(B.S).filter(e => e.type === type && (!payeur || payeurDe(e) === payeur)).map(e => String(e.an)));
  const estLigneFonciere = txt => { const L = norme(txt); return RX_FONCI.test(L) && !RX_PAS_TF.test(L); };
  // Ligne annuelle du budget commun (« Taxe foncière », « Impôts ») : son occurrence du mois m est remplacée par
  // l'échéance de la même année (taxe foncière : quel que soit le payeur ; impôt : payé par le commun). Une ligne
  // plus fréquente est toujours gardée (la fiche avertit).
  function ligneRemplacee(B, a, m) {
    if (!(+a.per >= 12)) return false;                          // acomptes en cours d'année : gardés (la fiche avertit)
    const an = m.slice(0, 4);
    if (a.key === 'f|Impôts') return anneesDe(B, 'impot', 'commun').has(an);
    return estLigneFonciere(a.label + ' ' + a.key) && anneesDe(B, 'fonciere').has(an);
  }
  const moisEnCours = B => B.auj.slice(0, 7);
  const finDuMois = B => KB().finMois(moisEnCours(B));
  // Dates non payées du commun jusqu'à la fin du mois en cours, retards compris.
  const duesDuMois = B => dues(B, 'commun').filter(x => x.d.date <= finDuMois(B));
  // Provision « en cours » (r) d'une ligne périodique remplacée par une échéance : reste de côté la part des dates non
  // payées qui tombent après ce mois-ci (celles du mois sont comptées dans la fin de mois). avecMois : d'où vient le
  // solde, rien n'y compte les dates du mois : leur provision reste tant qu'elles ne sont pas payées.
  function provisionLigne(B, a, r, avecMois) {
    if (!(r > 0)) return r;
    const nx = KB().moisProchaineEcheance(B, a.key, a.per, a.ech);
    if (!ligneRemplacee(B, a, nx)) return r;
    const type = a.key === 'f|Impôts' ? 'impot' : 'fonciere', fin = finDuMois(B);
    const plus = dues(B, 'commun').filter(x => x.e.type === type && String(x.e.an) === nx.slice(0, 4) && (avecMois || x.d.date > fin)).reduce((t, x) => t + x.d.montant, 0);
    return Math.min(r, plus);
  }
  // « Solde étalé » prévu d'après le dernier prélèvement : remplacé par le solde d'impôt commun de la même année.
  const soldeRemplace = (B, x) => /solde/i.test(x.lab) && anneesDe(B, 'impot', 'commun').has(x.m.slice(0, 4));
  // Contrat ou prélèvement récurrent détecté qui est la même chose qu'une échéance : contrat non mensuel remplacé
  // comme la ligne du budget (un contrat mensuel est gardé) ; solde d'impôt détecté en plusieurs fois : écarté.
  function memeObjet(B, sc, date, libelle, montant, source, per, poste) {
    const I = KC() ? KC().reglages(B).impots : null, L = norme(libelle);
    const fisc = !!(I && I.motif && I.motif.test(libelle) && !RX_PAS_IMPOT.test(L)), solde = !!(I && I.solde && I.solde.test(libelle));
    if (source === 'contrat') {
      if (!(+per >= 12)) return false;
      const an = date.slice(0, 4);
      if (estLigneFonciere(libelle)) return anneesDe(B, 'fonciere').has(an);
      return (poste === 'f|Impôts' || solde || fisc) && anneesDe(B, 'impot', sc).has(an);
    }
    return dues(B, sc).some(({ e, d }) => e.type === 'impot' && Math.abs(dDiff(d.date, date)) <= APRES &&
      (solde || (fisc && Math.abs(montant - d.montant) <= Math.round(d.montant * 0.15))));
  }
  // Ce que le budget commun prévoit déjà chaque mois pour la même dépense (avertissement de la fiche), en centimes.
  function mensuelPrevu(B, e) {
    if (e.type !== 'fonciere' && !(e.type === 'impot' && e.payeur !== 'perso')) return 0;
    const meme = (txt, key) => (e.type === 'impot' ? key === 'f|Impôts' : estLigneFonciere(txt));
    const ctr = (B.D.contrats || []).filter(c => c.sc === 'commun' && (+c.per || 1) === 1 && c.montant > 0);
    let t = 0;
    for (const a of KB().postes(B, 'commun').lignes) {
      if (!a.on || a.per >= 12 || !(a.amt > 0) || !meme(a.label + ' ' + a.key, a.key)) continue;
      const c = ctr.filter(x => x.poste === a.key);
      t += c.length ? c.reduce((v, x) => v + x.montant, 0) : a.amt;
    }
    return t || ctr.filter(c => meme(c.label + ' ' + (c.motif || ''), c.poste)).reduce((v, c) => v + c.montant, 0);
  }
  // Échéances personnelles non payées datées dans le cycle [du, au] (reste à vivre). Un retard d'un cycle passé n'y compte
  // plus : non rattaché, il serait déduit sans fin alors que l'argent est souvent déjà sorti ; la carte le signale.
  // → { total, fonciere, impot } (centimes).
  function aVivre(B, du, au) {
    const out = { total: 0, fonciere: 0, impot: 0 };
    for (const { e, d } of dues(B, 'perso')) {
      if (d.date < du || d.date > au) continue;
      out.total += d.montant;
      if (e.type === 'fonciere' || e.type === 'impot') out[e.type] += d.montant;
    }
    return out;
  }

  // ------------------------------------------------------------ partage et provision
  // Ma part (%) d'une échéance payée par le commun.
  function partMoi(B, e) {
    const P = e.partage || {};
    if (P.mode === 'autre' && isFinite(+P.pg)) return Math.min(100, Math.max(0, +P.pg));
    if (P.mode === 'impot' && g.KladFisc) {
      try {
        const X = g.KladFisc.contexte(B), R = g.KladFisc.annee(X, +e.an - 1);
        const sh = R && R.total > 0 ? g.KladFisc.partage(X, R).sh.g * 100 : NaN;
        if (sh >= 0 && sh <= 100) return sh;
      } catch (x) { /* impôt indisponible : moitié */ }
    }
    return 50;
  }
  // Argent de côté par échéance : enveloppe dédiée ; pour un solde d'impôt, aussi l'enveloppe « Impôts <année> » des
  // revenus de l'année précédente (comptée une seule fois, à la première échéance).
  function deCote(B) {
    if (B.memo.ponCote) return B.memo.ponCote;
    const out = new Map();
    let EN = [];
    try { EN = liste(B.S).length && KC() ? KC().enveloppes(B).liste : []; } catch (e) { EN = []; }
    const reste = c => { const x = EN.find(e => e.cle === c); return x ? x.reste : 0; };
    const vus = new Set();
    for (const s of etats(B)) {
      let v = reste('echeance|' + s.e.id);
      const c = s.e.type === 'impot' && !s.payee && payeurDe(s.e) === 'commun' ? 'impots|' + (+s.e.an - 1) : null;
      if (c && !vus.has(c)) { vus.add(c); v += reste(c); }
      out.set(s.e.id, v);
    }
    return (B.memo.ponCote = out);
  }
  const moisEntiers = (a, b) => (+b.slice(0, 4) * 12 + +b.slice(5, 7)) - (+a.slice(0, 4) * 12 + +a.slice(5, 7)) - (+b.slice(8, 10) < +a.slice(8, 10) ? 1 : 0);
  // Provision conseillée : l'argent de côté couvre d'abord les dates en retard, puis celles à venir ; (restant à venir −
  // de côté restant) / mois entiers avant la première date à venir (au moins 1), à l'euro supérieur ; 0 si couvert.
  // → { restant, cote (disponible pour les dates à venir), mois, parMois } ou null (aucune date à venir).
  function calculProvision(auj, dates, cote) {
    const dus = dates.filter(d => !d.payee);
    const L = dus.filter(d => d.date >= auj).sort((a, b) => a.date < b.date ? -1 : 1);
    if (!L.length) return null;
    const retard = dus.filter(d => d.date < auj).reduce((t, d) => t + d.montant, 0), libre = Math.max(0, cote - retard);
    const restant = L.reduce((t, d) => t + d.montant, 0), mois = Math.max(1, moisEntiers(auj, L[0].date)), manque = restant - libre;
    return { restant, cote: libre, mois, parMois: manque > 0 ? Math.ceil(manque / mois / 100) * 100 : 0 };
  }
  const provision = (B, id) => { const s = etat(B, id); return s ? calculProvision(B.auj, s.dates, deCote(B).get(id) || 0) : null; };
  function totalProvisions(B) {
    let total = 0, n = 0;
    for (const s of etats(B)) { const p = provision(B, s.e.id); if (p && p.parMois > 0) { total += p.parMois; n++; } }
    return { total, n };
  }

  // ------------------------------------------------------------ propositions (jamais comptées)
  function propositions(B) {
    const F = g.KladFisc, out = [];
    if (!F || !F.contexte) return out;
    let X;
    try { X = F.contexte(B); } catch (e) { return out; }
    const a = liste(B.S), deja = (type, an) => a.some(e => e.type === type && +e.an === +an);
    const Y = X.Y;
    for (const y of [Y - 1, Y]) {
      try {
        if (y === Y - 1 && (!X.FI.avis[y] || B.auj > Y + '-09-25')) continue;
        if (y === Y && B.auj < Y + '-07-01') continue;            // estimation d'une année à peine commencée
        const R = F.annee(X, y), montant = Math.round((+R.solde || 0) * 100);
        if (montant >= 100 && !deja('impot', y + 1)) out.push({ type: 'impot', an: y + 1, montant, etat: R.kind === 'avis' ? 'avis' : 'estimee' });
      } catch (e) { /* estimation indisponible */ }
    }
    try {
      const T = F.taxeFonciere(X), N = T && T.prochaine;
      // date déjà passée : pas proposée
      if (N && N.total > 0 && !deja('fonciere', N.y) && datesDOffice('fonciere', N.y, 0, B.auj)[0].date >= B.auj) out.push({ type: 'fonciere', an: N.y, montant: Math.round(N.total * 100), etat: N.kind === 'avis' ? 'avis' : 'estimee', pg: +T.TF.pg || 0 });
    } catch (e) { /* taxe foncière absente */ }
    return out;
  }

  // ------------------------------------------------------------ saisie de la fiche
  // Saisie invalide ou contradictoire : message (rien n'est enregistré), sinon null. b : brouillon { texte, montant,
  // dates (« ok » : payée), dateIllisible }.
  function controler(b) {
    const F = g.KladFormat, eur = c => F.montant(c);
    const txt = String(b.texte == null ? '' : b.texte).trim(), v = txt ? F.saisie(txt) : 0;
    if (!txt) return 'Indiquez le montant de l\'échéance.';
    if (v == null) return 'Montant illisible : chiffres et virgule, deux décimales au plus (par exemple 1240,50).';
    if (b.dateIllisible) return 'Montant d\'une date illisible : chiffres et virgule, deux décimales au plus.';
    if (!(v > 0)) return 'Indiquez le montant de l\'échéance.';
    const payees = b.dates.filter(d => d.ok), paye = payees.reduce((t, d) => t + d.montant, 0);
    if (v < paye) return 'Montant inférieur à ce qui est déjà payé (' + eur(paye) + ').';
    if (payees.length && payees.length === b.dates.length && v !== paye) return 'Tout est déjà payé (' + eur(paye) + ') : le montant ne change plus. Marquez d\'abord une date non payée.';
    if (v !== b.dates.reduce((t, d) => t + d.montant, 0)) return 'Le total des dates ne correspond pas au montant : vérifiez les dates.';
    return null;
  }

  // ------------------------------------------------------------ modifications (toutes annulables)
  const instantane = S => (S.budget && S.budget.ponctuelles !== undefined ? JSON.stringify(S.budget.ponctuelles) : null);
  function annuler(S, avant) {
    const D = KB().donnees(S);
    if (avant == null) delete D.ponctuelles; else D.ponctuelles = JSON.parse(avant);
  }
  // Échéance nettoyée ; montant = total des dates.
  function propre(x) {
    const type = possede(TYPES, x.type) ? x.type : 'autre';
    const dates = (x.dates || []).filter(d => d && M().dateValide(d.date)).map(d => {
      const o = { date: d.date, montant: Math.max(0, Math.round(+d.montant || 0)) };
      if (typeof d.paye === 'string' && d.paye) o.paye = d.paye.slice(0, 160);
      if (montantOk(d.prevu)) o.prevu = d.prevu;
      if (montantOk(d.pris) && d.pris > 0) o.pris = d.pris;
      if (typeof d.de === 'string' && d.de) o.de = d.de.slice(0, 160);
      return o;
    }).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    const P = x.partage || {}, mode = ['moitie', 'impot', 'autre'].indexOf(P.mode) >= 0 ? P.mode : 'moitie';
    const e = {
      id: String(x.id || 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)).slice(0, 24),
      type, label: LIBRES.indexOf(type) >= 0 ? String(x.label || '').trim().slice(0, 80) : '',
      an: /^20\d\d$/.test(String(x.an)) ? +x.an : +((dates[0] || {}).date || '2000').slice(0, 4),
      etat: x.etat === 'avis' ? 'avis' : 'estimee', montant: dates.reduce((t, d) => t + d.montant, 0), dates,
      payeur: x.payeur === 'perso' ? 'perso' : 'commun',
      partage: mode === 'autre' ? { mode, pg: Math.min(100, Math.max(0, +P.pg || 0)) } : { mode }
    };
    if (x.retouche) e.retouche = true;
    return e;
  }
  // Remplace (ou ajoute) l'échéance d'identifiant e.id, sans toucher aux entrées mal formées.
  function poser(S, e) {
    const D = KB().donnees(S), L = Array.isArray(D.ponctuelles) ? D.ponctuelles : (D.ponctuelles = []);
    const i = L.findIndex(y => isObj(y) && y.id === e.id);
    if (i >= 0) L[i] = e; else L.push(e);
  }
  // Fige les paiements reconnus des échéances enregistrées (avant toute modification d'une fiche).
  function figerTout(S, B) {
    for (const x of liste(S)) {
      const f = propre(figer(B, x));
      if (JSON.stringify(f) !== JSON.stringify(propre(x))) poser(S, f);
    }
  }
  // B (contexte) : fige les paiements reconnus, avant et après la modification.
  function enregistrer(S, x, B) {
    const avant = instantane(S);
    if (B) figerTout(S, B);
    const old = x.id ? trouver(S, x.id) : null;
    let y = x;
    if (B && old) {
      // paiement reconnu depuis l'ouverture de la fiche
      y = Object.assign({}, x, { dates: x.dates.map(d => Object.assign({}, d)) });
      for (const d of y.dates) {
        const o = d.paye == null && old.dates.find(o => o.date === d.date && o.paye && o.paye !== 'non' && o.paye !== 'main' && !y.dates.some(z => z.paye === o.paye));
        if (o) { d.paye = o.paye; d.montant = o.montant; if (o.prevu != null) d.prevu = o.prevu; }
      }
    }
    let e = propre(y);
    if (!e.dates.length || !(e.montant > 0)) { annuler(S, avant); throw new Error('Montant et date sont nécessaires.'); }
    poser(S, e);
    if (B) { e = propre(figer(B, e)); poser(S, e); }
    return { avant, id: e.id };
  }
  function supprimer(S, id) {
    const avant = instantane(S), D = KB().donnees(S);
    if (Array.isArray(D.ponctuelles)) D.ponctuelles = D.ponctuelles.filter(e => !(isObj(e) && e.id === id));
    return avant;
  }
  // valeur : « compte|opération », 'main', 'non' (détachée) ou null (reconnaissance automatique). i : date dans
  // l'échéance figée (celle de la fiche).
  function payer(S, id, i, valeur, B) {
    const avant = instantane(S);
    if (B) figerTout(S, B);
    const x = trouver(S, id);
    if (!x || !x.dates[i]) return avant;
    let e = Object.assign({}, x, { dates: x.dates.map(d => Object.assign({}, d)) });
    const d = e.dates[i];
    if (valeur && valeur !== 'main' && valeur !== 'non') for (const y of liste(S)) for (const z of y.dates) if (z.paye === valeur) delete z.paye;
    if (valeur) d.paye = valeur; else delete d.paye;
    // détachée : le montant prévu avant le figeage revient, son reste non payé disparaît, ce qu'elle réglait aussi est rendu
    if ((!valeur || valeur === 'non') && d.prevu != null) {
      const c = x.dates[i].paye, liees = e.dates.filter(z => z !== d && z.de === c);
      d.montant = Math.max(0, d.prevu - totalDates(liees.filter(fixe)));
      e.dates = e.dates.filter(z => !(liees.includes(z) && !fixe(z)));
      const pris = d.pris || 0, date = d.date;
      delete d.prevu; delete d.pris;
      if (pris) {
        const autres = e.dates.filter(z => z !== d && !fixe(z));
        if (!e.retouche && (e.type === 'impot' || e.type === 'fonciere') && !e.dates.some(fixe)) {
          const non = new Set(e.dates.filter(z => z.paye === 'non').map(z => z.date));
          e.dates = datesDOffice(e.type, e.an, totalDates(e.dates) + pris, null).map(z => (non.has(z.date) || z.date === date && valeur === 'non' ? Object.assign(z, { paye: 'non' }) : z));
        } else (autres[autres.length - 1] || d).montant += pris;
      }
      e.montant = totalDates(e.dates);
    }
    poser(S, B ? propre(figer(B, e)) : e);
    return avant;
  }
  // Avis de taxe foncière saisi dans Foncier : il remplace l'estimation de l'échéance de la même année, sans toucher aux
  // paiements (une échéance entièrement payée reste telle quelle). → { avant } si une échéance a changé, sinon null.
  function avisFoncier(S, an, montant, B) {
    const L = liste(S).filter(e => e.type === 'fonciere' && +e.an === +an && e.etat !== 'avis');
    if (!L.length || !(montant > 0)) return null;
    const avant = instantane(S);
    let change = false;
    for (const x of L) {
      const f = B ? figer(B, x) : Object.assign({}, x, { dates: x.dates.map(d => Object.assign({ ok: d.paye != null && d.paye !== 'non' }, d)) });
      if (f.dates.every(d => d.ok)) continue;
      f.etat = 'avis';
      distribuer(f.dates.filter(d => !d.ok), Math.max(0, montant - totalDates(f.dates.filter(d => d.ok))), f.retouche);
      f.dates = f.dates.filter(d => d.ok || d.montant > 0);
      poser(S, propre(f));
      change = true;
    }
    return change ? { avant } : null;
  }

  g.KladPonctuelles = { TYPES, COURTS, LIBRES, AVANT, APRES, liste, trouver, nom, generique, cle, repartir, datesDOffice, redistribuer, correspond, etats, etat, dues,
    calculer, figer, geler, resteDe, paiements, lignesPayees, candidats, estLigneFonciere, ligneRemplacee, soldeRemplace, memeObjet, duesDuMois, provisionLigne, mensuelPrevu, controler, aVivre, partMoi, deCote, moisEntiers, calculProvision, provision,
    totalProvisions, propositions, instantane, annuler, propre, enregistrer, supprimer, payer, avisFoncier };
})(typeof window !== 'undefined' ? window : globalThis);
