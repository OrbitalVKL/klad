// Klad — rendu de l'onglet Budget (haut de l'écran : grande carte, cartes des comptes, « à voir », « À vérifier »),
// de la liste des opérations (par jour, comme l'ancienne version), du détail d'une opération et du volet « Classer ».
// Chaînes HTML, sans accès au DOM : testées dans node. Apparence identique à l'ancienne version sur téléphone.
// Aucun montant n'est affiché avec un signe moins : débit « 85,00 € », crédit « +10,00 € », solde « 42,50 € débiteur ».
(function (g) {
  'use strict';

  const F = () => g.KladFormat;
  const M = () => g.KladModele;
  const K = () => g.KladClasse;
  const U = () => g.KladUI;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const ROLES = {
    courant: 'Compte courant', carte_differee: 'Carte à débit différé', paiement_en_ligne: 'Paiement en ligne',
    epargne: 'Épargne', commun: 'Compte commun'
  };
  const SOURCES = { correction: 'classée à la main', regle: 'par une de vos règles', base: 'par une règle de base', defaut: 'non classée',
    reglement: 'règlement détaillé ailleurs, compté une seule fois' };
  const pluriel = (n, s, p) => n + ' ' + (n > 1 ? (p || s + 's') : s);
  const jjmm = iso => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : '';
  const hhmm = iso => { if (!iso) return ''; const d = new Date(iso); return isNaN(d) ? '' : String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

  function solde(c, cur) {
    return '<span class="m' + (c < 0 ? ' debiteur' : '') + '">' + esc(F().solde(c, cur)) + '</span>';
  }

  // Libellé lisible d'une opération (règles génériques de l'ancienne version) : préfixes bancaires, date de paiement
  // carte, références longues et répétitions retirés.
  function libelleCourt(l) {
    let t = String(l || '');
    if (/^ECH PRET/i.test(t)) return 'Échéance prêt';
    if (/^F COTIS/i.test(t)) return 'Cotisation du compte';
    const card = /^(PAIEMENT (CB|PSC|MOB)|CARTE)\s/i.test(t);
    t = t.replace(/^(PAIEMENT (CB|PSC|MOB)|CARTE|PRLV( SEPA)?|VIR( SEPA| INST)?( DE)?|VIREMENT( DE)?)\s+/i, '');
    if (card) t = t.replace(/^\d{2}\/\d{2}\s+/, '').replace(/^\d{4}\s+/, '').replace(/^\d+,\d{2} EUR\s+/, '');
    t = t.replace(/\bCARTE \d{4}\b/g, '').replace(/\bVIR DE\b/g, '').replace(/\s*\/[A-Z]+\b/g, '').replace(/\b(?=[A-Z0-9-]*\d)[A-Z0-9-]{9,}\b/g, '').replace(/\s{2,}/g, ' ').trim();
    const w = t.split(' '), h = w.length / 2;
    if (w.length >= 2 && w.length % 2 === 0 && w.slice(0, h).join(' ').toUpperCase() === w.slice(h).join(' ').toUpperCase()) t = w.slice(0, h).join(' ');
    const m = t.match(/^(.+?)\s+(M |MLE |MME )?\1$/i);
    if (m) t = m[1];
    return t || String(l || '');
  }

  // ------------------------------------------------------------ « À vérifier »
  // ext : { attention: { unseen, unclassified, accountsToCheck, toMatch }, sauvegarde: { jours | null } | null, maj, observations }.
  // → [{ cle, texte, niveau }] ; chaque ligne mène à l'écran concerné (cle).
  function lignesAVerifier(S, now, ext) {
    const e = ext || {};
    const a = e.attention || {};
    const L = [];
    // 1.3.5 : une seule ligne « à vérifier » (même nombre que la pastille « Tout » et l'onglet Opérations : non vue, ou non
    // classée depuis 3 mois, ou à rapprocher, comptée une fois) ; le détail en sous-ligne. Sans contexte : lignes d'avant.
    const nAv = e.ctx ? compteursAVerifier(S, e.ctx).tout : 0;
    if (nAv) {
      const det = [a.unseen ? a.unseen + ' non vue' + (a.unseen > 1 ? 's' : '') : '', a.unclassified ? a.unclassified + ' non classée' + (a.unclassified > 1 ? 's' : '') : '',
        a.toMatch ? a.toMatch + ' à rapprocher' : ''].filter(Boolean).join(' · ');
      L.push({ cle: 'averifier', texte: pluriel(nAv, 'opération') + ' à vérifier', sous: det, niveau: 'info' });
    } else if (!e.ctx) {
      if (a.unseen) L.push({ cle: 'nonvues', texte: pluriel(a.unseen, 'opération') + ' à voir', niveau: 'info' });
      if (a.unclassified) L.push({ cle: 'nonclassees', texte: pluriel(a.unclassified, 'opération non classée', 'opérations non classées') + ' (3 derniers mois)', niveau: 'info' });
      if (a.toMatch) L.push({ cle: 'rapprocher', texte: pluriel(a.toMatch, 'prélèvement') + ' de portefeuille à rapprocher', niveau: 'info' });
    }
    if (a.gaps) L.push({ cle: 'ecarts', texte: pluriel(a.gaps, 'écart') + ' de rapprochement à vérifier', niveau: 'info' });
    if (e.observations) L.push({ cle: 'observations', texte: pluriel(e.observations, 'observation') + ' à faire', niveau: 'caut' });
    if (a.accountsToCheck) L.push({ cle: 'comptes', texte: pluriel(a.accountsToCheck, 'compte') + ' à vérifier ou à réassocier', niveau: 'caut' });
    for (const sid of Object.keys(S.modele.connexions)) {
      const cx = S.modele.connexions[sid];
      const etat = M().etatAcces(cx, now);
      if (!etat) continue;
      L.push({ cle: 'banques', texte: (etat === 'expire' ? 'Accès bancaire expiré' : 'Accès bancaire à renouveler avant le ' + F().date(cx.valid_until.slice(0, 10))) + ' : ' + cx.banque, niveau: 'caut' });
    }
    const err = S.modele.comptes.filter(c => c.source.type === 'eb' && c.sync && c.sync.erreur).length;
    if (err) L.push({ cle: 'sync', texte: 'Synchronisation en échec (' + pluriel(err, 'compte') + ')', niveau: 'caut' });
    const sv = e.sauvegarde;
    if (sv && (sv.jours == null || sv.jours >= 30)) L.push({ cle: 'sauvegarde', texte: sv.jours == null ? (sv.exportee ? 'Sauvegarde exportée, à vérifier' : 'Aucune sauvegarde vérifiée') : 'Dernière sauvegarde vérifiée il y a ' + sv.jours + ' jours', niveau: 'info' });
    if (e.maj) L.push({ cle: 'maj', texte: 'Mise à jour : Klad ' + e.maj + ' est disponible', niveau: 'info' });
    return L;
  }

  // 1.3.5 : recherche d'un montant : « 34,65 », « 34.65 », « 34,65 € », « 1 234,56 », « 12 € » → centimes ; un nombre
  // entier sans « € » ni décimales (« 2025 », « 17 ») reste une recherche de libellé (références, années, numéros).
  function montantCherche(q) {
    const t = String(q).trim();
    if (!/^\d[\d\s\u00a0\u202f]*([.,]\d{1,2})?\s*€?$/.test(t) || !/[.,€]/.test(t)) return null;
    const v = F().saisie(t.replace(/\./g, ','));
    return v == null ? null : v;
  }

  // Comptes d'un périmètre (perso : tous les comptes visibles ; commun : comptes communs).
  function comptesDe(S, scope) {
    const L = M().comptesTries(S).filter(c => !c.masque);
    return scope === 'commun' ? L.filter(c => c.role === 'commun') : L;
  }
  // Opérations d'un périmètre : perso (sans le commun ni l'épargne), commun, ou tout (tous les comptes visibles, comme les
  // compteurs de l'Accueil et le badge, 0.10.2).
  const opsDuScope = (S, scope, c) => scope === 'commun' ? c.role === 'commun' : scope === 'tout' ? true : c.role !== 'commun' && c.role !== 'epargne';

  // ------------------------------------------------------------ grande carte (total) et cartes des comptes
  // Perso : comptes courants et compte commun (comme l'ancienne version) ; commun : solde du compte commun.
  function hero(S, scope, now) {
    const L = comptesDe(S, scope).filter(c => scope === 'commun' ? c.role === 'commun' : (c.role === 'courant' || c.role === 'commun'));
    let v = 0, n = 0, lu = '';
    const noms = [];
    for (const c of L) {
      const s = M().soldeAffiche(S, c);
      if (!s) continue;
      v += s.centimes; n++; noms.push(c.libelle);
      const t = c.source.type === 'eb' && c.sync && c.sync.lu;
      if (t && t > lu) lu = t;
    }
    if (!n) {
      const vide = !S.modele.comptes.length;
      return '<span class="hl">' + (scope === 'commun' ? 'Solde du compte commun' : 'Total des comptes courants') + '</span><span class="hv">—</span><span class="hs">' +
        (vide ? 'Connectez une banque (Plus › Banques et accès) ou importez la reprise de l\'ancienne version (Plus › Import de reprise).' : 'Solde pas encore connu : il arrive avec la prochaine synchronisation.') + '</span>';
    }
    const et = noms.length > 1 ? noms.slice(0, -1).join(', ') + ' et ' + noms[noms.length - 1] : noms[0];
    return '<span class="hl">' + (scope === 'commun' ? 'Solde du compte commun' : 'Total des comptes courants') + '</span><span class="hv">' +
      esc(F().montant(Math.abs(v))) + (v < 0 ? '<small class="hd"> débiteur</small>' : '') + '</span><span class="hs">' + esc(et) + (lu ? ' · relevé de ' + hhmm(lu) : '') + '</span>';
  }

  // Une carte de compte (bal-t). ext : { dette, livret } calculés par l'appelant.
  function tuile(S, c, now, ext) {
    const x = ext || {};
    const titre = c.libelle;
    const eb = c.source.type === 'eb';
    const lu = eb && c.sync && c.sync.lu;
    const ancien = eb && (!lu || now - Date.parse(lu) > 30 * 3600e3);
    const ico = U().bico(S, c);
    if (c.role === 'carte_differee') {
      const d = x.dette;
      const v = d ? esc(F().montant(d.centimes)) : '—';
      const s = d ? 'à régler' + (d.depuis ? ' · depuis le ' + jjmm(d.depuis) : '') : 'libellé du prélèvement à choisir';
      return '<button type="button" class="kpi bal-t" data-compte="' + esc(c.id) + '"><span class="eyebrow">' + ico + esc(titre) + '</span><span class="v">' + v + '</span><span class="s">' + esc(s) +
        (ancien ? ' <span class="chip warn">ancien</span>' : '') + '</span></button>';
    }
    const s0 = M().soldeAffiche(S, c);
    // livret : solde estimé (saisi + virements depuis) et intérêts de l'année
    const s = x.livret ? { centimes: x.livret.centimes, dateRef: (s0 && s0.dateRef) || null, estime: true } : s0;
    const sav = c.role === 'epargne';
    if (!s) {
      return '<button type="button" class="kpi bal-t' + (sav ? ' sav' : '') + '" data-compte="' + esc(c.id) + '"><span class="eyebrow">' + ico + esc(titre) + '</span><span class="v">—</span><span class="s">' +
        (c.source.type === 'manuel' ? 'solde à saisir' : 'solde pas encore lu') + '</span></button>';
    }
    const v = s.centimes;
    const col = v < 0 ? 'var(--bad)' : v > 0 ? 'var(--good)' : 'var(--ink)';
    let sub = c.source.type === 'manuel' ? 'saisi le ' + jjmm(s.dateRef || s.lu) : 'au ' + jjmm(s.dateRef || (lu || '').slice(0, 10));
    if (v < 0) sub = 'débiteur · ' + sub;
    if (x.livret) sub = 'estimé · intérêts ' + x.livret.texte;
    return '<button type="button" class="kpi bal-t' + (sav ? ' sav' : '') + (c.role === 'commun' && v < 0 ? ' neg' : '') + '" data-compte="' + esc(c.id) + '"><span class="eyebrow">' + ico + esc(titre) +
      '</span><span class="v" style="color:' + col + '">' + esc(F().montant(Math.abs(v))) + '</span><span class="s">' + esc(sub) + (ancien ? ' <span class="chip warn">ancien</span>' : '') + '</span></button>';
  }

  // 1.3.1 : « Copropriété 250 €, Parking 40 € » à partir des provisions { label, montant } (montants en centimes).
  const COURT = { 'Charges de copropriété': 'Copropriété', 'Charges parking': 'Parking' };
  function provisionsTexte(det) {
    return (det || []).filter(x => x && typeof x === 'object').map(x => (COURT[x.label] || String(x.label || 'Charge')) + ' ' + F().montant(Math.round(+x.montant || 0))).join(', ');
  }
  // Rangée des cartes de comptes. opt : { dettes: { id: dette }, livrets: { id: texte }, fdm (fin de mois du commun) }.
  // Perso : tous les comptes, puis « <compte> − <carte> » après chaque carte à débit différé rattachée.
  function rangee(S, scope, now, opt) {
    const o = opt || {};
    const L = comptesDe(S, scope);
    let h = '';
    for (const c of L) {
      h += tuile(S, c, now, { dette: (o.dettes || {})[c.id], livret: (o.livrets || {})[c.id] });
      if (scope === 'perso' && c.role === 'carte_differee' && c.prelevement && c.prelevement.compte) {
        const p = M().compte(S, c.prelevement.compte), d = (o.dettes || {})[c.id];
        const sp = p && M().soldeAffiche(S, p);
        if (sp && d) {
          const dispo = sp.centimes - d.centimes;
          h += '<div class="kpi bal-sum"><span class="eyebrow">' + U().bico(S, p) + esc(p.libelle + ' − ' + c.libelle) + '</span><span class="v" style="color:' + (dispo < 0 ? 'var(--bad)' : 'var(--good)') + '">' +
            esc(F().montant(Math.abs(dispo))) + '</span><span class="s">' + (dispo < 0 ? 'débiteur · ' : '') + 'après ' + esc(c.libelle) + ' estimée</span></div>';
        }
      }
    }
    if (scope === 'commun' && o.fdm) {
      const f = o.fdm;
      // 1.3.1 : provisions des charges non mensuelles (liste { label, montant }), même nom que Commun › Ce mois
      if (f.reserve > 50) h += '<div class="kpi bal-sum"><span class="eyebrow">Provisions en cours</span><span class="v">' + esc(F().montant(f.reserve)) + '</span><span class="s">mis de côté : ' + esc(provisionsTexte(f.reserveDet)) + '</span></div>';
      h += '<div class="kpi bal-sum"><span class="eyebrow">Fin de mois estimée</span><span class="v" style="color:' + (f.end < 0 || f.decouvert ? 'var(--bad)' : 'var(--good)') + '">' +
        esc(F().montant(Math.abs(f.end))) + (f.end < 0 ? ' débiteur' : '') + '</span><span class="s">solde ' + esc(F().solde(f.solde)) + ' − prélèvements à venir ' + esc(F().montant(f.due)) +
        (f.route ? ' + en route ' + esc(F().montant(f.route)) : '') + (f.inc ? ' + virements attendus ' + esc(F().montant(f.inc)) : '') + (f.reserve > 50 ? ' − provisions en cours ' + esc(F().montant(f.reserve)) : '') +
        (f.decouvert ? ' · <b class="bad-t">découvert si les prélèvements passent avant les virements</b>' : '') +
        (f.aVenir && f.aVenir.length ? '<br>à venir : ' + esc(f.aVenir.join(', ')) : '') + '</span></div>';
    }
    if (!L.length) return '<div class="panel-h" style="margin-bottom:6px"><h2>Soldes des comptes</h2><span class="chip info">en attente</span></div>';
    return '<div class="bal-row' + (scope === 'perso' ? ' perso' : '') + '">' + h + '</div>';
  }

  // « N opérations à voir » : les plus récentes non vues du périmètre (noms des quatre premières).
  function aVoir(S, scope, ctx) {
    const U2 = [];
    for (const c of comptesDe(S, scope)) {
      if (!opsDuScope(S, scope, c)) continue;
      for (const o of S.ops[c.id] || []) if (!K().vue(S, o)) U2.push(o);
    }
    if (!U2.length) return '';
    U2.sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
    const nm = [];
    for (const o of U2) { const l = libelleCourt(o.libelle); if (nm.indexOf(l) < 0) nm.push(l); if (nm.length >= 4) break; }
    return '<span class="dot" aria-hidden="true"></span><span class="tx"><b>' + pluriel(U2.length, 'opération') + ' à voir</b><span class="nm">' + esc(nm.join(', ')) + '</span></span><span class="chev" aria-hidden="true">›</span>';
  }

  // Autres points « À vérifier » (même apparence que « à voir ») ; les opérations à voir et les observations ont déjà leur place.
  function aVerifier(S, now, ext) {
    const L = lignesAVerifier(S, now, ext).filter(l => l.cle !== 'nonvues' && l.cle !== 'averifier' && l.cle !== 'observations');
    return L.map(l => '<button type="button" class="app-seen av ' + l.niveau + '" data-av="' + esc(l.cle) + '"><span class="dot" aria-hidden="true"></span><span class="tx"><b>' +
      esc(l.texte) + '</b></span><span class="chev" aria-hidden="true">›</span></button>').join('');
  }

  // ------------------------------------------------------------ opérations
  // f : { scope, compte, q, cat ('' | '__nc' | '__rap' | '__ecart' | '__int' | nom), nonVues, du, au (AAAA-MM-JJ, bornes incluses) }.
  // « Écarts » (1.1.1) : prélèvements rapprochés à la main dont l'écart de plus de 2 € reste à vérifier.
  // « Non classées » : celles des 3 derniers mois (comme « À vérifier »). « Internes » : virements entre comptes et
  // règlements détaillés ailleurs, automatiques ou marqués à la main. Tri : date décroissante.
  function filtrer(S, f, ctx) {
    const ids = f.compte ? [f.compte] : comptesDe(S, f.scope || 'perso').filter(c => f.scope ? opsDuScope(S, f.scope, c) : true).map(c => c.id);
    const k = f.q ? M().cleLibelle(f.q) : '';
    const mq = f.q ? montantCherche(f.q) : null;
    const limNc = f.cat === '__nc' && ctx ? M().plusJours(M().jourLocal(ctx.now), -K().NC_JOURS) : '';
    const rap = f.cat === '__rap' && ctx, gap = f.cat === '__ecart' && ctx;
    const av = f.cat === '__av' && ctx ? K().limiteNC(ctx) : '';
    // 1.3.0 : « Imprévus » et « Écarts » du compte commun (f.statuts : KladCommun.statuts, Map id → statut)
    const st = (f.cat === '__imp' || f.cat === '__eca') ? (f.statuts || new Map()) : null, stVoulu = f.cat === '__imp' ? 'imprevu' : 'ecart';
    const out = [];
    for (const id of ids) {
      for (const o of S.ops[id] || []) {
        if ((f.du || f.depuis) && o.date < (f.du || f.depuis)) continue;
        if (f.au && o.date > f.au) continue;
        if (limNc && o.date < limNc) continue;
        // recherche : libellé (ou contrepartie), sinon catégorie et sous-catégorie (0.10.2) ; 1.3.5 : un montant
        // (« 34,65 », « 34.65 », « 34,65 € », « 1 234,56 ») trouve les opérations de ce montant, débit ou crédit
        if (mq != null) { if (Math.abs(o.montant) !== mq) continue; }
        else if (k && M().cleLibelle(o.libelle + ' ' + (o.contrepartie || '')).indexOf(k) < 0) {
          const r = ctx ? K().classer(ctx, o) : null;
          if (!r || M().cleLibelle(r.cat + ' ' + (r.sub || '')).indexOf(k) < 0) continue;
        }
        if (f.nonVues && K().vue(S, o)) continue;
        if (st) { const x = st.get(o.id); if (!x || x.statut !== stVoulu) continue; }
        else if (av) { if (!K().aVerifierOp(ctx, o, av)) continue; }
        else if (rap) { if (!K().aRapprocher(ctx, o)) continue; }
        else if (gap) { const e = K().ecartDe(ctx, o); if (!e || e.banque !== o || !K().ecartAVerifier(e)) continue; }
        else if (f.cat && ctx) {
          const r = K().classer(ctx, o);
          if (f.cat === '__nc' ? !r.nc : f.cat === '__int' ? r.type !== 'interne' : r.cat !== f.cat) continue;
        }
        out.push(o);
      }
    }
    return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }

  const COMPTEE = t => t !== 'interne' && t !== 'horsbudget' && t !== 'epargne';

  // ------------------------------------------------------------ période des opérations (filtre)
  const PERIODES = [['tout', 'Toute période'], ['cycle', 'Cycle en cours'], ['cycleP', 'Cycle précédent'], ['mois', 'Ce mois-ci'],
    ['moisP', 'Mois précédent'], ['30j', '30 derniers jours'], ['12m', '12 derniers mois'], ['perso', 'Personnalisé…']];
  // k : clé de PERIODES ; auj : AAAA-MM-JJ ; B : contexte du budget (cycles de salaire) ; scope : perso / commun
  // (commun : le cycle est le mois civil) ; du, au : bornes choisies (« Personnalisé »).
  // → { du, au, libelle } ; du et au vides : pas de borne. Dates incluses.
  function bornesPeriode(k, auj, B, scope, du, au) {
    const KB = g.KladBudget;
    const fm = m => KB.finMois(m), mois = auj.slice(0, 7);
    let r;
    if (k === 'cycle' || k === 'cycleP') {
      const p = B && KB.periode(B, scope, null);
      const q = p && k === 'cycleP' ? (p.prev ? KB.periode(B, scope, p.prev) : null) : p;
      r = q ? { du: q.start, au: q.end } : k === 'cycle' ? { du: mois + '-01', au: fm(mois) } : { du: KB.shift(mois, -1) + '-01', au: fm(KB.shift(mois, -1)) };
      r.libelle = (k === 'cycle' ? 'Cycle en cours' : 'Cycle précédent') + ' : ' + jjmm(r.du) + ' → ' + jjmm(r.au);
    } else if (k === 'mois') r = { du: mois + '-01', au: fm(mois), libelle: 'Ce mois-ci' };
    else if (k === 'moisP') { const m = KB.shift(mois, -1); r = { du: m + '-01', au: fm(m), libelle: 'Mois précédent' }; }
    else if (k === '30j') r = { du: M().plusJours(auj, -29), au: auj, libelle: '30 derniers jours' };
    else if (k === '12m') r = { du: KB.shift(mois, -11) + '-01', au: auj, libelle: '12 derniers mois' };
    else if (k === 'perso') {
      let a = M().dateValide(du) ? du : '', b = M().dateValide(au) ? au : '';
      if (a && b && a > b) [a, b] = [b, a];
      r = { du: a, au: b, libelle: a && b ? 'Du ' + jjmm(a) + (a.slice(0, 4) !== b.slice(0, 4) ? '/' + a.slice(2, 4) : '') + ' au ' + jjmm(b) + '/' + b.slice(2, 4)
        : a ? 'Depuis le ' + jjmm(a) + '/' + a.slice(2, 4) : b ? 'Jusqu\'au ' + jjmm(b) + '/' + b.slice(2, 4) : 'Personnalisé' };
    } else r = { du: '', au: '', libelle: 'Toute période' };
    return r;
  }
  // Totaux d'une sélection (toutes les opérations listées, internes comprises). Montants positifs.
  function totaux(ops) {
    let debit = 0, credit = 0;
    for (const o of ops) { if (o.montant < 0) debit -= o.montant; else credit += o.montant; }
    return { n: ops.length, debit, credit };
  }
  // Une ligne de la liste (tr.txr) : icône, libellé lisible, catégorie, compte, montant.
  function ligne(S, o, opt) {
    const c = M().compte(S, o.compte);
    const cur = (c && c.devise) || 'EUR';
    const ctx = opt && opt.ctx;
    const r = ctx ? K().classer(ctx, o) : { cat: 'Autres', sub: '', type: o.montant < 0 ? 'depense' : 'revenu' };
    const vue = K().vue(S, o);
    const C = ctx ? ctx.C : null;
    const nc = r.type === 'interne' ? '<span class="tx-tag int" title="virement entre vos comptes ou règlement déjà détaillé : pas compté dans le budget">interne' + (K().interneManuel(o) ? ' (à la main)' : '') + '</span>'
      : !COMPTEE(r.type) ? '<span class="tx-tag" title="' + (r.type === 'epargne' ? 'versement d\'épargne' : 'hors budget') + ' : pas compté dans les dépenses">non comptée</span>' : '';
    const cat = esc(r.cat) + (r.sub && r.sub !== r.cat && r.sub !== 'Non classé' ? ' · ' + esc(r.sub) : '');
    const cls = 'txr' + (vue ? '' : ' unseen') + (o.statut === 'en_cours' ? ' encours' + (o.absente ? ' absente' : '') : '');
    // ligne = bouton nommé (lecteur d'écran, clavier) : libellé, sens et montant, date, compte, catégorie, état
    const nom = libelleCourt(o.libelle) + ', ' + (o.montant < 0 ? 'débit ' : 'crédit ') + F().montant(Math.abs(o.montant), cur) + ', ' + jjmm(o.date) +
      (c ? ', ' + c.libelle : '') + ', ' + r.cat + (r.type === 'interne' ? ', interne' : '') + (o.statut === 'en_cours' ? (o.absente ? ', en cours, plus renvoyée par la banque, pas comptée' : ', en cours') : '') + (vue ? '' : ', non vue');
    return '<div class="' + cls + '" data-op="' + esc(o.id) + '" data-c="' + esc(o.compte) + '" role="button" tabindex="0" aria-label="' + esc(nom) + '"><div class="ic">' + U().icoOp(C, { cat: r.cat, sub: r.sub, label: o.libelle }) + '</div>' +
      '<div class="lab"><div class="tl">' + (vue ? '' : '<span class="sr">Non vue. </span>') + esc(libelleCourt(o.libelle)) + '</div><div class="tm">' +
      (opt && opt.date ? '<span class="num">' + jjmm(o.date) + '</span> · ' : '') +
      // 2.2 : le compte et « règle » sont dans le détail de l'opération (et dans le nom lu par le lecteur d'écran)
      '<span class="acct inf inl">' + esc(c ? c.libelle : '') + '</span> <span class="tx-cat">' + cat + '</span>' +
      (r.src === 'regle' ? '<span class="tx-tag inf inl" title="Classée par une de vos règles">règle</span>' : '') + nc +
      (g.KladCommun && g.KladCommun.equipementDeOp(S, o.id) ? '<span class="tx-tag eq" title="Ajoutée à l\'équilibre des apports">équilibre</span>' : '') +
      (o.statut === 'en_cours' ? (o.absente ? '<span class="tx-tag" title="la banque ne la renvoie plus : pas comptée">en cours · plus renvoyée</span>' : '<span class="tx-tag">en cours</span>') : '') +
      // 1.3.0 : statut d'un mouvement du compte commun (couleur et libellé)
      (opt && opt.statuts && opt.statuts.get(o.id) ? pastilleStatut(opt.statuts.get(o.id)) : '') +
      // 1.1.2 : opération comptée pour l'échéance qu'elle règle (date réelle gardée)
      (opt && opt.ratt && opt.ratt.get(o.id) ? '<span class="tx-tag" title="La date réelle reste affichée ; seule la période de comptage change">' + esc(opt.ratt.get(o.id)) + '</span>' : '') + '</div></div>' +
      '<div class="amt' + (o.montant > 0 ? ' pos' : '') + (!COMPTEE(r.type) ? ' nc' : '') + '"><span class="amt-v">' + esc((o.montant > 0 ? '+' : '') + F().montant(Math.abs(o.montant), cur)) + '</span></div></div>';
  }

  // 1.3.0 : pastille « prévu » (vert), « écart » (orange), « imprévu » (rouge) d'un mouvement du compte commun.
  const ST_CLS = { prevu: 'st-ok', ecart: 'st-ecart', imprevu: 'st-imp' }, ST_LIB = { prevu: 'prévu', ecart: 'écart', imprevu: 'imprévu' };
  function pastilleStatut(s) {
    // 1.3.3 : virement ponctuel affecté (ou antérieur au suivi des avances) : « imprévu · affecté », en vert (rien à faire)
    if (s.statut === 'imprevu' && s.sorte === 'ponctuel' && (s.aff || s.avant))
      return '<span class="tx-tag st-ok" title="' + esc(s.quoi || '') + '"><span class="st-dot" aria-hidden="true"></span>' + ST_LIB.imprevu + ' · affecté</span>';
    // 1.3.4 : prélevé après la fin d'un contrat : « non prévu »
    if (s.sorte === 'apresfin') return '<span class="tx-tag st-imp" title="' + esc(s.quoi || '') + '"><span class="st-dot" aria-hidden="true"></span>non prévu</span>';
    return '<span class="tx-tag ' + ST_CLS[s.statut] + '" title="' + esc(s.ecart || s.quoi || '') + '"><span class="st-dot" aria-hidden="true"></span>' + ST_LIB[s.statut] + '</span>';
  }

  // Tranche de la liste : à partir de l'indice debut, au moins nbJours jours complets ; un en-tête par jour (total du jour
  // compté sur les opérations prises en compte). opt.dernierJour : jour de la dernière ligne déjà posée (pas de nouvel en-tête).
  // → { html, fin }.
  const JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  function tranche(S, ops, debut, nbJours, opt) {
    let i = debut, jours = 0, h = '';
    const annee = opt && opt.annee;
    const ctx = opt && opt.ctx;
    while (i < ops.length && jours < nbJours) {
      const d = ops[i].date;
      let j = i, tot = 0;
      while (j < ops.length && ops[j].date === d) {
        const r = ctx ? K().classer(ctx, ops[j]) : null;
        if (!r || COMPTEE(r.type)) tot += ops[j].montant;
        j++;
      }
      const dt = new Date(d + 'T12:00:00Z');
      h += '<div class="tx-j"><div class="tx-day"><div><div class="td-in"><span>' + JOURS[dt.getUTCDay()] + ' ' + jjmm(d) + (annee && +d.slice(0, 4) !== annee ? '/' + d.slice(2, 4) : '') +
        '</span><span class="td-t num">' + (Math.abs(tot) < 1 ? '' : esc((tot > 0 ? '+' : '') + F().montant(Math.abs(tot)))) + '</span></div></div></div>' +
        ops.slice(i, j).map(o => ligne(S, o, { ctx, ratt: opt && opt.ratt, statuts: opt && opt.statuts })).join('') + '</div>';
      i = j; jours++;
    }
    return { html: h, fin: i };
  }

  // Ordre de la liste (0.10.8, comme l'ancienne version) : plus récentes (par jour), plus anciennes (par jour), plus grosses
  // dépenses, par catégorie (puis plus récentes). ops : déjà filtrées, plus récentes d'abord.
  const ORDRES = [['date', 'Plus récentes'], ['old', 'Plus anciennes'], ['amt', 'Plus grosses dépenses'], ['cat', 'Par catégorie']];
  const ordreParJour = o => !o || o === 'date' || o === 'old';
  function ordonner(ops, ordre, ctx) {
    if (!ordre || ordre === 'date') return ops;
    const L = ops.slice();
    if (ordre === 'old') return L.reverse();
    if (ordre === 'amt') return L.sort((a, b) => a.montant - b.montant);
    if (ordre === 'cat' && ctx) {
      const c = new Map(L.map(o => [o, K().classer(ctx, o).cat]));
      return L.sort((a, b) => String(c.get(a)).localeCompare(String(c.get(b)), 'fr') || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    }
    return L;
  }
  // Tranche sans en-têtes de jour (ordres « plus grosses dépenses », « par catégorie ») : date sur chaque ligne.
  function trancheSansJours(S, ops, debut, n, opt) {
    const fin = Math.min(ops.length, debut + n);
    return { html: '<div class="tx-j tx-plat">' + ops.slice(debut, fin).map(o => ligne(S, o, { ctx: opt && opt.ctx, ratt: opt && opt.ratt, statuts: opt && opt.statuts, date: true })).join('') + '</div>', fin };
  }

  // Puces des filtres (Toutes, Non vues, Non classées, Catégorie, Compte, Tout marquer vu).
  function filtres(S, f, ctx, nb) {
    const cats = K().listeCategories(ctx.C);
    const toutes = !f.nonVues && !f.cat;
    const comptes = comptesDe(S, f.scope || 'perso').filter(c => opsDuScope(S, f.scope || 'perso', c));
    return '<button type="button" data-f="toutes" aria-pressed="' + toutes + '">Toutes</button>' +
      '<button type="button" data-f="nonVues" class="ch-u" aria-pressed="' + !!f.nonVues + '">Non vues <b>' + nb.unseen + '</b></button>' +
      '<button type="button" data-f="nc" aria-pressed="' + (f.cat === '__nc') + '">Non classées <b>' + nb.nc + '</b></button>' +
      (f.cat === '__av' ? '<button type="button" data-f="rap" aria-pressed="true">À vérifier</button>' : '') +
      // 1.3.0 : mouvements du commun hors du plan (« Imprévus ») ou avec un écart (« Écarts »), périmètres Commun et Tout
      (nb.imp != null && (f.scope === 'commun' || f.scope === 'tout') ? '<button type="button" data-f="imp" class="ch-st" aria-pressed="' + (f.cat === '__imp') + '">Imprévus <b>' + nb.imp + '</b></button>' +
        '<button type="button" data-f="eca" class="ch-st" aria-pressed="' + (f.cat === '__eca') + '">Écarts <b>' + nb.eca + '</b></button>' : '') +
      (f.cat === '__rap' ? '<button type="button" data-f="rap" aria-pressed="true">À rapprocher</button>' : '') +
      (f.cat === '__ecart' ? '<button type="button" data-f="rap" aria-pressed="true">Écarts à vérifier</button>' : '') +
      '<button type="button" data-f="int" aria-pressed="' + (f.cat === '__int') + '">Internes <b>' + (nb.int || 0) + '</b></button>' +
      '<select id="opsPer" aria-label="Filtrer par période" class="' + (f.per && f.per !== 'tout' ? 'on' : '') + '">' +
      PERIODES.map(([k, l]) => '<option value="' + k + '"' + (k === (f.per || 'tout') ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>' +
      '<select id="opsCat" aria-label="Filtrer par catégorie" class="' + (f.cat && f.cat[0] !== '_' ? 'on' : '') + '"><option value="">Catégorie</option>' +
      cats.map(c => '<option value="' + esc(c) + '"' + (c === f.cat ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</select>' +
      '<select id="opsOrdre" aria-label="Trier les opérations" class="' + (f.ordre && f.ordre !== 'date' ? 'on' : '') + '">' +
      ORDRES.map(([k, l]) => '<option value="' + k + '"' + (k === (f.ordre || 'date') ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>' +
      (comptes.length > 1 || f.compte ? '<select id="opsCompte" aria-label="Filtrer par compte" class="' + (f.compte ? 'on' : '') + '"><option value="">Compte</option>' +
        comptes.map(c => '<option value="' + esc(c.id) + '"' + (c.id === f.compte ? ' selected' : '') + '>' + esc(c.libelle) + '</option>').join('') + '</select>' : '') +
      (nb.visiblesNonVues ? '<button type="button" class="ch-link" data-f="toutVu">Tout marquer vu</button>' : '');
  }

  // 1.2.0 : nombre d'opérations « à vérifier » d'un périmètre (perso, commun, tout), sans période ni autre filtre :
  // non vues, non classées des 3 derniers mois, prélèvements de portefeuille à rapprocher, chacune comptée une fois.
  function nAVerifier(S, scope, ctx) {
    const lim = K().limiteNC(ctx);
    let n = 0;
    for (const c of comptesDe(S, scope)) {
      if (!opsDuScope(S, scope, c)) continue;
      for (const o of S.ops[c.id] || []) if (K().aVerifierOp(ctx, o, lim)) n++;
    }
    return n;
  }
  // Les trois nombres en un seul passage (pastilles du haut et de la barre d'onglets) : { perso, commun, tout }.
  function compteursAVerifier(S, ctx) {
    const lim = K().limiteNC(ctx), r = { perso: 0, commun: 0, tout: 0 };
    for (const c of comptesDe(S, 'tout')) {
      const pe = opsDuScope(S, 'perso', c), co = opsDuScope(S, 'commun', c);
      for (const o of S.ops[c.id] || []) {
        if (!K().aVerifierOp(ctx, o, lim)) continue;
        r.tout++; if (pe) r.perso++; if (co) r.commun++;
      }
    }
    return r;
  }
  const PERIMETRES = [['perso', 'Perso'], ['commun', 'Commun'], ['tout', 'Tout']];
  // Sélecteur du périmètre de la liste (toujours visible) : Perso · Commun · Tout. nb (1.2.0) : { perso, commun, tout }
  // nombres « à vérifier » ; une pastille par choix qui en a (un appui ouvre la liste de ce périmètre filtrée).
  function perimetre(p, nb) {
    const n = nb || {};
    return '<div class="seg ops-scope" role="group" aria-label="Périmètre des opérations">' + PERIMETRES.map(([k, l]) =>
      '<button type="button" data-perimetre="' + k + '" aria-pressed="' + (p === k) + '"' + (n[k] ? ' data-av-n="' + n[k] + '" aria-label="' + esc(l + ', ' + n[k] + ' à vérifier') + '"' : '') + '>' +
      '<span class="ps-l">' + l + '</span>' + (n[k] ? '<span class="pst" aria-hidden="true">' + (n[k] > 99 ? '99+' : n[k]) + '</span>' : '') + '</button>').join('') + '</div>';
  }

  // ------------------------------------------------------------ 1.3.0 : détail d'un mouvement du compte commun
  // Statut (prévu, écart, imprévu) et sa correction à la main ; affectation d'un virement ponctuel reçu ; enveloppe qui
  // paie un débit. Tout est annulable (message en bas d'écran).
  function detailCommun(S, o, B) {
    const KCo = g.KladCommun, c = M().compte(S, o.compte);
    if (!B || !KCo || !KCo.statuts || !c || c.role !== 'commun') return '';
    let s = null;
    try { s = KCo.statuts(B).get(o.id); } catch (e) { s = null; }
    if (!s) return '';
    const etat = o.commun || {};
    const LIB = { prevu: 'Prévu', ecart: 'Prévu, écart', imprevu: 'Imprévu' };
    let h = '<div class="cm-op"><h3 class="obs-h3">Compte commun</h3><p>' + pastilleStatut(s) + ' <b>' + esc(LIB[s.statut]) + '</b> · ' + esc(s.quoi) + '</p>' +
      (s.ecart ? '<p class="note">Écart : ' + esc(s.ecart) + '</p>' : '');
    const bt = (a, attrs, t, on) => '<button type="button" class="btn' + (on ? ' primary' : '') + '" data-a="' + a + '" ' + attrs + ' aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(t) + '</button>';
    if (o.montant > 0 && s.sorte === 'ponctuel' && s.avant) {
      // 1.3.2 : avant le début du suivi des avances, le classement d'origine de l'équilibre s'applique
      h += '<p class="muted small">Virement antérieur au suivi des avances (' + esc(B.R.commun.debutAvances.split('-').reverse().join('/')) + ') : il garde son classement d\'origine dans l\'équilibre de l\'appartement.</p>';
    } else if (o.montant > 0 && s.sorte === 'ponctuel') {
      // 1.3.3 : état de l'affectation d'abord (ce qu'elle fait dans l'équilibre), puis la proposition, puis une carte par
      // choix (bouton, effet en une phrase, champ propre au choix dans la même carte)
      const x = KCo.ponctuels(B).find(y => y.r.id === o.id);
      const aff = s.aff || (x && x.aff) || null;
      const prop = (x && x.prop) || (KCo.propositionOp && KCo.propositionOp(B, o.id)) || { k: 'avance', pour: 'renflouement' }, cur = aff || prop;
      const an = cur.k === 'impots' && cur.an ? +cur.an : new Date(B.auj).getFullYear() - 1;
      const postes = KB2().postes(B, 'commun').lignes.filter(a => a.on);
      const Rc = B.R.commun || {}, qui = (cur.k === 'avance' && cur.qui) || 'moi';
      const orig = KCo.origineEq ? KCo.origineEq(B, { date: o.date, m: o.montant }) : 'non compté';
      const nM = Rc.moi || 'vous', nA = Rc.autre || 'l\'autre personne', eqCur = aff && aff.k === 'autre' ? aff.eq || '' : '';
      const autreNom = qui === 'autre' ? (Rc.moi || 'l\'autre personne') : (Rc.autre || 'l\'autre personne');
      const effet = a => {
        if (a.k === 'impots') return 'hors de l\'équilibre de l\'appartement ; l\'enveloppe ne paie que les prélèvements d\'impôt';
        if (a.k === 'echeance') { const e = g.KladPonctuelles && g.KladPonctuelles.trouver(B.S, a.ech); return 'mis de côté pour cette échéance ; l\'enveloppe ne paie que son paiement' + ((a.type || (e && e.type)) === 'impot' ? ' ; hors de l\'équilibre de l\'appartement' : ''); }
        if (a.k === 'avance') {
          const l = aff === a ? KCo.avances(B).lignes.find(y => y.r.id === o.id) : null;
          const pour = l && l.qui === 'autre' ? (Rc.autre || 'l\'autre personne') : (Rc.moi || 'vous');
          return l ? F().montant(l.faveur) + ' comptés en faveur de ' + pour + ' dans l\'équilibre (la part de l\'autre personne)'
            : 'la part de ' + autreNom + ' sera comptée en faveur de celui ou celle qui a versé, dans l\'équilibre';
        }
        if (a.k === 'autre' && a.eq) return 'dans l\'équilibre : ' + KCo.texteEqAutre(B, a.eq);
        return 'dans l\'équilibre : comme son classement d\'origine (' + orig + ')';
      };
      h += '<h4 class="cm-aff-t">Affectation de ce virement</h4>' +
        (aff ? '<p class="cm-aff-etat"><b>Affecté : ' + esc(KCo.texteAff(B, aff)) + '</b><br><span class="muted small">' + esc(effet(aff)) + '</span></p>'
          : '<p class="cm-aff-etat"><b>Pas encore affecté.</b> Proposition : ' + esc(KCo.texteAff(B, prop)) + '<br><span class="muted small">' + esc(effet(prop)) + '</span></p>' +
            '<div class="row">' + bt('affecter', 'data-k="proposee"', 'Accepter la proposition', true) + '</div>') +
        '<p class="muted small cm-ch-l">' + (aff ? 'Changer l\'affectation :' : 'Ou choisir :') + '</p>';
      const choix = (k, titre, texte, champ) => {
        const on = !!(aff && aff.k === k);
        return '<div class="cm-ch' + (on ? ' on' : '') + '"><button type="button" class="cm-ch-b" data-a="affecter" data-k="' + k + '" aria-pressed="' + on + '">' +
          '<span class="cm-ch-r" aria-hidden="true"></span><span class="cm-ch-t"><b>' + esc(titre) + '</b><span class="subs">' + esc(texte) + '</span></span></button>' +
          (champ ? '<div class="cm-ch-f">' + champ + '</div>' : '') + '</div>';
      };
      // 2.7.0 : mis de côté pour une grosse échéance du commun (proposé seulement s'il y en a une à payer)
      const choixEcheance = () => {
        const KP = g.KladPonctuelles;
        if (!KP) return '';
        const L = KP.etats(B).filter(s => (s.e.payeur !== 'perso' && !s.payee) || (aff && aff.k === 'echeance' && aff.ech === s.e.id));
        if (!L.length) return '';
        return choix('echeance', 'Échéance', 'Mis de côté pour une grosse échéance.',
          '<label class="ctl" for="cmEch">pour <select id="cmEch">' + L.map(s => '<option value="' + esc(s.e.id) + '"' + (aff && aff.ech === s.e.id ? ' selected' : '') + '>' + esc(KP.nom(s.e) + ' ' + s.e.an) + '</option>').join('') + '</select></label>');
      };
      h += '<div class="cm-choix" role="group" aria-label="Affectation du virement">' +
        choix('avance', 'Avance au commun', 'Versé seul pour renflouer le commun : la part de ' + autreNom + ' compte en faveur de celui ou celle qui a versé.',
          '<label class="ctl" for="cmPour">pour <select id="cmPour"><option value="renflouement">renflouer le commun</option>' +
          postes.map(a => '<option value="' + esc(a.key) + '"' + (cur.k === 'avance' && cur.pour === a.key ? ' selected' : '') + '>' + esc(a.label) + '</option>').join('') + '</select></label>') +
        choix('impots', 'Impôts', 'Mis de côté pour l\'impôt : hors équilibre, ne paie que les prélèvements d\'impôt.',
          '<label class="ctl" for="cmAn">année <select id="cmAn">' + [an - 1, an, an + 1].map(y => '<option' + (y === an ? ' selected' : '') + '>' + y + '</option>').join('') + '</select></label>') +
        choixEcheance() +
        choix('reserve', 'Réserve', 'Mis de côté sur le commun. Dans l\'équilibre : comme son classement d\'origine (' + orig + ').') +
        choix('remb', 'Remboursement', 'Argent rendu (trop-perçu, remboursement). Dans l\'équilibre : comme son classement d\'origine (' + orig + ').') +
        choix('autre', 'Autre', 'À préciser, avec son effet dans l\'équilibre.',
          '<label class="ctl" for="cmTxt">précision <input id="cmTxt" maxlength="60" autocomplete="off" value="' + esc(aff && aff.k === 'autre' ? aff.txt || '' : '') + '"></label>' +
          '<label class="ctl cm-eq" for="cmEq">dans l\'équilibre <select id="cmEq">' +
          [['', 'comme son classement d\'origine (' + orig + ')'], ['hors', 'hors équilibre'], ['moi-tout', 'en faveur de ' + nM + ', en entier'], ['moi-moitie', 'en faveur de ' + nM + ', pour moitié'],
            ['autre-tout', 'en faveur de ' + nA + ', en entier'], ['autre-moitie', 'en faveur de ' + nA + ', pour moitié']]
            .map(([v, l]) => '<option value="' + v + '"' + (v === eqCur ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select></label>') +
        '</div>' + (aff ? '<div class="row">' + bt('affecter', 'data-k=""', 'Remettre à affecter', false) + '</div>' : '');
    }
    if (o.montant < 0) {
      const EN = KCo.enveloppes(B), lie = EN.parOp.get(o.id);
      const L = EN.liste.filter(e => e.reste > 50 || e.cle === lie);
      if (L.length || etat.lien) {
        h += '<div class="row cm-env"><label class="ctl" for="cmLien">Payé par <select id="cmLien"><option value="">automatique' + (lie && !etat.lien ? ' (' + esc(EN.liste.find(e => e.cle === lie).nom) + ')' : '') + '</option>' +
          '<option value="aucun"' + (etat.lien === 'aucun' ? ' selected' : '') + '>aucune enveloppe</option>' +
          L.map(e => '<option value="' + esc(e.cle) + '"' + (etat.lien === e.cle ? ' selected' : '') + '>' + esc(e.nom) + ' (reste ' + esc(F().montant(e.reste)) + ')</option>').join('') + '</select></label>' +
          bt('relier', '', 'Relier', false) + '</div>';
      }
    }
    h += '<div class="row" role="group" aria-label="Statut choisi à la main"><span class="muted small">Compter comme :</span>' +
      bt('statutcm', 'data-val="prevu"', 'prévu', etat.statut === 'prevu') + bt('statutcm', 'data-val="imprevu"', 'imprévu', etat.statut === 'imprevu') +
      (etat.statut ? bt('statutcm', 'data-val=""', 'Automatique', false) : '') + '</div></div>';
    return h;
  }
  const KB2 = () => g.KladBudget;

  // ------------------------------------------------------------ opération liée (2.4.1)
  // Bouton vers l'opération liée (achat du portefeuille ↔ prélèvement de la banque), dans le détail et dans « Classer ».
  function blocLie(S, ctx, o) {
    const L = K().operationLiee && K().operationLiee(ctx, o);
    if (!L) return '';
    const x = L.op, c = M().compte(S, x.compte), nom = (c && c.libelle) || 'un autre compte';
    const quoi = L.sorte === 'achat' ? 'Achat détaillé sur ' + nom : 'Prélèvement sur ' + nom;
    return '<div class="sh-lab" id="opLieeL">Opération liée</div><div class="sh-list op-liee"><button type="button" class="sh-li" data-a="liee" data-cid="' + esc(x.compte) + '" data-id="' + esc(x.id) + '"' +
      ' aria-describedby="opLieeL"><span>' + esc(libelleCourt(x.libelle)) + '<small>' + esc(quoi + ' · ' + F().jour(x.date)) + '</small></span>' +
      '<span class="num">' + esc((x.montant > 0 ? '+' : '') + F().montant(Math.abs(x.montant), (c && c.devise) || 'EUR')) + ' ›</span></button></div>';
  }

  // ------------------------------------------------------------ détail d'une opération (page)
  // B (facultatif, 1.1.2) : contexte du budget, pour la période de comptage (« compte pour : octobre / novembre »).
  function detail(S, o, ctx, B) {
    const c = M().compte(S, o.compte);
    const cur = (c && c.devise) || 'EUR';
    const r = K().classer(ctx, o);
    const vu = K().vue(S, o);
    const dd = K().dateDepense(o);
    const w = K().aRapprocher(ctx, o);
    const man = r.type === 'interne' && K().interneManuel(o);
    const cd = r.detail && M().compte(S, r.detail), nomDetail = cd ? cd.libelle : 'le compte détaillé';
    // 1.1 : rapprochement à la main (prélèvement de portefeuille côté banque, achat côté portefeuille)
    const wc = K().portefeuilleDe(ctx, o), achat = wc && o.montant < 0;
    const regle = achat ? K().prelevementDe(ctx, o) : null;
    const garde = !w && o.rapprochement === 'depense';
    const cBanque = achat && !regle && o.rapprochement !== 'autrement' ? K().candidatsBanque(ctx, o) : [];
    // 1.1.1 : écart de rapprochement (prélèvement rapproché à la main d'un achat de montant différent)
    const ec = K().ecartDe ? K().ecartDe(ctx, o) : null, ecV = ec && Math.abs(ec.ecart) > K().ECART_SIGNAL;
    const ecCat = ec ? K().classer(ctx, ec.achat) : null;
    const lignes = [
      ['Libellé', o.libelle],
      ['Date', F().jour(o.date) + (o.statut === 'en_cours' ? ' (en cours)' : '')],
      // 1.3.5 : opération en cours que la banque ne renvoie plus (pré-autorisation levée, montant final différent)
      o.statut === 'en_cours' && o.absente ? ['État', 'Plus renvoyée par la banque depuis le ' + F().date(o.absente) + ' : elle ne compte plus dans le budget ni le reste à vivre et disparaîtra 10 jours après sa date.'] : null,
      dd && dd !== o.date ? ['Payée le', F().jour(dd)] : null,
      o.dateValeur ? ['Date de valeur', F().date(o.dateValeur)] : null,
      ['Compte', c ? c.libelle : '—'],
      [o.montant < 0 ? 'Débit' : 'Crédit', F().montant(o.montant, cur)],
      o.contrepartie ? ['Contrepartie', o.contrepartie] : null,
      ['Catégorie', r.cat + (r.sub && r.sub !== r.cat ? ' › ' + r.sub : '') + ' (' + (SOURCES[r.src] || '') + ')'],
      // 1.3.4 : prélevé après la fin d'un contrat
      B && B.np && B.np.get(o.id) ? ['Non prévu', 'prélevé après la fin du contrat « ' + B.np.get(o.id).label + ' » (fin le ' + F().date(B.np.get(o.id).fin) + ') : compté à part du poste, sur la ligne « ' + (g.KladBudget ? g.KladBudget.APRES_FIN : 'Après la fin d\'un contrat') + ' »'] : null,
      r.type === 'interne' ? ['Interne', (man ? 'marquée interne à la main' : r.src === 'reglement' ? 'règlement détaillé sur ' + nomDetail + ', compté automatiquement interne' : 'virement entre vos comptes') +
        ' : pas comptée dans le budget'] : null,
      achat ? ['Réglé par', regle ? 'prélèvement du ' + F().date(regle.date) + ' sur ' + ((M().compte(S, regle.compte) || {}).libelle || 'un compte') + (regle.categorie && regle.categorie.lie === o.id ? ' (rapproché à la main)' : '')
        : o.rapprochement === 'autrement' ? 'payé autrement (solde de ' + wc.libelle + ' ou autre moyen)' : 'aucun prélèvement retrouvé à la banque'] : null,
      garde ? ['Rapprochement', 'gardé en dépense : aucun achat de ' + 'portefeuille ne lui correspond'] : null,
      ec ? ['Écart de rapprochement', F().montant(Math.abs(ec.ecart)) + ' · prélèvement de ' + F().montant(Math.abs(ec.banque.montant)) + ', achat de ' + F().montant(Math.abs(ec.achat.montant)) +
        (ec.ecart > 0 ? ' : écart compté en dépense' : ' : écart compté en moins') + ' (' + ecCat.cat + (ecCat.sub && ecCat.sub !== ecCat.cat ? ' › ' + ecCat.sub : '') + ')' +
        (ecV ? (ec.banque.ecartVu ? ' · vérifié' : ' · à vérifier') : '')] : null,
      ['Vue', vu ? 'oui' : 'non']
    ].filter(Boolean);
    // 1.1.2 : période de comptage (échéance réglée d'avance ou en retard ; correction à la main, annulable)
    const KB = g.KladBudget, rt = B && KB ? KB.rattachement(B, o.id) : null, choix = B && KB ? KB.choixRattachement(B, o.id) : [];
    if (rt && rt.texte) lignes.splice(2, 0, ['Compte pour', rt.texte + (rt.main ? ' (choisi à la main)' : '') + ' · la date réelle reste le ' + F().jour(o.date)]);
    const compte = choix.length ? '<div class="row" role="group" aria-label="Période où l\'opération compte"><span class="muted small">Compte pour :</span>' +
      choix.map(x => '<button type="button" class="btn' + (x.actif ? ' primary' : '') + '" data-a="comptepour" data-val="' + esc(x.valeur) + '" aria-pressed="' + (x.actif ? 'true' : 'false') + '">' + esc(x.label) + '</button>').join('') +
      (rt && rt.main ? '<button type="button" class="btn" data-a="comptepour" data-val="">Automatique</button>' : '') + '</div>' : '';
    return '<div class="sh-head op-h">' + U().icoOp(ctx.C, { cat: r.cat, sub: r.sub, label: o.libelle }) + '<div class="t"><b>' + esc(libelleCourt(o.libelle)) + '</b><span>' +
      esc(jjmm(o.date) + ' · ' + (c ? c.libelle : '') + ' · ') + '<span class="num">' + esc((o.montant > 0 ? '+' : '') + F().montant(Math.abs(o.montant), cur)) + '</span></span></div></div>' +
      '<dl class="op-det">' + lignes.map(x => '<dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd>').join('') + '</dl>' + blocLie(S, ctx, o) +
      (r.src === 'reglement' && K().operationLiee(ctx, o) ? '<p class="note">C\'est l\'achat lié qui compte dans le budget : pour changer la catégorie, classez l\'achat.</p>' : '') +
      (w ? '<p class="note">Prélèvement de ' + esc(w.libelle) + ' sans opération de même montant dans son détail : il est compté comme une dépense. ' +
        'Rapprochez-le de l\'achat correspondant, marquez-le interne s\'il est déjà détaillé, ou gardez-le en dépense.</p>' : '') +
      // 1.3.2 : opération que la banque ne renvoie plus : gardée et comptée ; retrait à la main si c'est un double
      (o.nonRenvoyee ? '<p class="note">La banque ne renvoie plus cette opération depuis le ' + esc(F().date(o.nonRenvoyee)) + '. Elle reste comptée. ' +
        'Si elle apparaît en double dans la liste (même montant, autre libellé ou autre date), retirez celle-ci ; sinon, marquez-la vue.</p>' : '') +
      (achat && !regle && o.rapprochement !== 'autrement' ? '<p class="note">Aucun prélèvement de ' + esc(wc.libelle) + ' ne correspond à cet achat. ' +
        (cBanque.length ? 'Rapprochez-le d\'un prélèvement, ou ' : '') + 'marquez-le « payé autrement » s\'il a été réglé avec le solde de ' + esc(wc.libelle) + ' ou un autre moyen.</p>' : '') +
      '<div class="row"><button type="button" class="btn primary" data-a="classer">Classer</button>' +
      '<button type="button" class="btn" data-a="vue">' + (vu ? 'Marquer non vue' : 'Marquer vue') + '</button>' +
      (w ? '<button type="button" class="btn" data-a="rapprocher">Rapprocher avec un achat…</button><button type="button" class="btn" data-a="interne">Marquer interne</button>' +
        '<button type="button" class="btn" data-a="garder">Garder en dépense</button>' : '') +
      (garde ? '<button type="button" class="btn" data-a="arapprocher">Annuler : remettre à rapprocher</button>' : '') +
      (cBanque.length ? '<button type="button" class="btn" data-a="rapprocherb">Rapprocher avec un prélèvement…</button>' : '') +
      (achat && !regle && o.rapprochement !== 'autrement' ? '<button type="button" class="btn" data-a="autrement">Payé autrement</button>' : '') +
      (achat && o.rapprochement === 'autrement' ? '<button type="button" class="btn" data-a="pasautrement">Annuler : payé autrement</button>' : '') +
      (ecV && !ec.banque.ecartVu ? '<button type="button" class="btn" data-a="ecartvu">Écart vérifié</button>' : '') +
      (ecV && ec.banque.ecartVu ? '<button type="button" class="btn" data-a="ecartnonvu">Annuler : écart à vérifier</button>' : '') +
      (man ? '<button type="button" class="btn" data-a="depense">Annuler : compter en dépense</button>' : '') +
      (o.nonRenvoyee ? '<button type="button" class="btn" data-a="retirerop">Retirer (opération en double)</button>' : '') + '</div>' + compte + detailCommun(S, o, B) +
      '<button type="button" class="ac-lien" data-a="semblables">Opérations semblables ›</button>' +
      '<p class="muted small">Sur la liste : glisser une opération vers la droite la marque vue (ou non vue), vers la gauche ouvre « Classer ».</p>';
  }

  // 1.1 : choix de l'opération à rapprocher (achats du portefeuille, ou prélèvements de la banque), les plus proches
  // en montant puis en date d'abord.
  // 1.1.1 : confirmation d'un rapprochement à montants différents : prélèvement, achat, écart et catégorie où il compte.
  function confirmationEcart(S, ctx, banque, achat) {
    const e = K().ecartPrevu(banque, achat), r = K().classer(ctx, achat);
    const cat = r.cat + (r.sub && r.sub !== r.cat ? ' › ' + r.sub : '');
    return '<dl class="op-det"><dt>Prélèvement</dt><dd>' + esc(F().jour(banque.date) + ' · ' + F().montant(Math.abs(banque.montant))) + '</dd>' +
      '<dt>Achat</dt><dd>' + esc(F().jour(achat.date) + ' · ' + libelleCourt(achat.libelle) + ' · ' + F().montant(Math.abs(achat.montant))) + '</dd>' +
      '<dt>Écart de rapprochement</dt><dd>' + esc(F().montant(Math.abs(e))) + '</dd></dl>' +
      '<p class="note">Les montants diffèrent. L\'écart de ' + esc(F().montant(Math.abs(e))) + (e > 0 ? ' reste compté en dépense' : ' est compté en moins') + ' dans « ' + esc(cat) + ' », comme l\'achat' +
      (Math.abs(e) > K().ECART_SIGNAL ? ', et il sera signalé dans « À vérifier »' : '') + '.</p>' +
      '<div class="row"><button type="button" class="btn primary" data-rapok="1">Rapprocher</button><button type="button" class="btn" data-rapnon="1">Choisir une autre opération</button></div>';
  }
  function choixRapprochement(S, o, L, achats) {
    const cur = op => (M().compte(S, op.compte) || {}).libelle || '';
    return '<p class="muted small">' + (achats ? 'Achat qui correspond au prélèvement du ' : 'Prélèvement qui règle l\'achat du ') + esc(F().jour(o.date)) + ' (' + esc(F().montant(Math.abs(o.montant))) + ') : ' +
      'à 30 jours au plus, du plus proche au plus lointain.</p>' +
      (L.length ? '<div class="sh-list">' + L.map(x => '<button type="button" class="sh-li" data-rapid="' + esc(x.compte + '|' + x.id) + '"><span>' + esc(libelleCourt(x.libelle)) +
        '<small>' + esc(F().jour(x.date) + ' · ' + cur(x)) + '</small></span><span class="num">' + esc(F().montant(Math.abs(x.montant))) + '</span></button>').join('') + '</div>'
        : '<p class="muted">Aucune opération à proposer.</p>');
  }

  // ------------------------------------------------------------ volet « Classer » (comme l'ancienne version)
  // 2.4.0 : texte sous le mot. Interrupteur coupé : on indique quand même combien d'autres opérations contiennent le mot.
  function texteSemblables(st, n, semblables) {
    const mot = String(st.mot || '').trim();
    if (st.autres) return mot ? pluriel(n, 'opération') + ' ' + (n > 1 ? 'contiennent' : 'contient') + ' « ' + mot + ' »' : 'Saisissez un mot du libellé';
    const k = semblables || 0;
    return 'Seule cette opération sera classée' + (mot && k ? ' · ' + pluriel(k, 'autre opération', 'autres opérations') + ' ' + (k > 1 ? 'contiennent' : 'contient') + ' « ' + mot + ' »' : '');
  }
  // st : { cat, sub, autres (bool), mot, compte (bool), sens ('' | 'debit' | 'credit'), toutes (bool) } ; n : opérations concernées.
  // Aperçu des opérations concernées par une règle (0.10.8, comme l'ancienne version) : les 8 plus récentes.
  function apercuRegle(S, ops) {
    if (!ops || !ops.length) return '';
    const L = ops.slice().sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0).slice(0, 8);
    return '<ul class="rl-apercu" aria-label="Opérations concernées (les plus récentes)">' + L.map(o => {
      const c = M().compte(S, o.compte);
      return '<li><span class="d">' + esc(jjmm(o.date)) + '</span><span class="l">' + esc(libelleCourt(o.libelle)) + '</span><span class="num' + (o.montant > 0 ? ' pos-t' : '') + '">' +
        esc((o.montant > 0 ? '+' : '') + F().montant(Math.abs(o.montant), (c && c.devise) || 'EUR')) + '</span></li>';
    }).join('') + (ops.length > 8 ? '<li class="muted">et ' + (ops.length - 8) + ' autre' + (ops.length - 8 > 1 ? 's' : '') + '</li>' : '') + '</ul>';
  }
  // opt : { equilibre: bool } (bouton « Ajouter à l'équilibre »).
  function classer(S, o, ctx, st, n, opt) {
    const c = M().compte(S, o.compte);
    const cur = (c && c.devise) || 'EUR';
    const top = K().frequentes(ctx, st.cat, 7);
    const liste = st.toutes ? [st.cat].concat(K().listeCategories(ctx.C).filter(x => x !== st.cat)) : (top.indexOf(st.cat) >= 0 ? top : [st.cat].concat(top.slice(0, 6)));
    const btn = x => '<button type="button" class="cat-t" role="radio" aria-checked="' + (x === st.cat) + '" data-cat="' + esc(x) + '">' + U().cico(ctx.C, x) + '<span>' + esc(x) + '</span></button>';
    const comptes = texteSemblables(st, n, opt && opt.semblables);
    const nv = st.nouvelle;
    const natOpts = v => K().NATURES.map(x => '<option value="' + x + '"' + (x === v ? ' selected' : '') + '>' + esc(K().NOMS_NATURES[x]) + '</option>').join('');
    // 2.4.0 : création d'une catégorie sans quitter le volet
    const formNc = nv ? '<div class="cls-nc" role="group" aria-label="Nouvelle catégorie">' +
      '<label class="sh-l"><span class="sh-lab">Nom de la nouvelle catégorie</span><input type="text" class="sh-in" id="clsNcNom" maxlength="40" autocomplete="off" value="' + esc(nv.nom) + '"></label>' +
      '<label class="sh-l"><span class="sh-lab">Section du budget</span><select class="sh-in" id="clsNcNature">' + natOpts(nv.nature) + '</select></label>' +
      '<div class="row"><button type="button" class="btn primary" data-a="nc-oui">Créer et choisir</button><button type="button" class="btn" data-a="nc-non">Annuler</button></div></div>' : '';
    // 2.4.1 : règlement d'un achat détaillé sur un portefeuille : la catégorie se choisit sur l'achat
    const rg = K().classer(ctx, o).src === 'reglement' && K().operationLiee(ctx, o);
    return '<div class="sh-head op-h">' + U().icoOp(ctx.C, { cat: st.cat, sub: st.sub, label: o.libelle }) + '<div class="t"><b>' + esc(libelleCourt(o.libelle)) + '</b><span>' +
      esc(jjmm(o.date) + (c ? ' · ' + c.libelle : '') + ' · ') + '<span class="num">' + esc((o.montant > 0 ? '+' : '') + F().montant(Math.abs(o.montant), cur)) + '</span></span></div></div>' +
      (rg ? '<p class="note">Ce prélèvement règle un achat détaillé ailleurs : il reste interne. Classez plutôt l\'achat lié.</p>' + blocLie(S, ctx, o) : '') +
      '<div class="sh-lab" id="clsL">Catégorie</div><div class="cat-grid" role="radiogroup" aria-labelledby="clsL">' + liste.map(btn).join('') +
      (st.toutes ? '' : '<button type="button" class="cat-t more" data-toutes="1"><span class="cico" style="--cc:#8b95a1;color:#8b95a1" aria-hidden="true">⋯</span><span>Toutes</span></button>') +
      (nv ? '' : '<button type="button" class="cat-t more" data-nouvellecat="1"><span class="cico" style="--cc:#8b95a1;color:#8b95a1" aria-hidden="true">+</span><span>Nouvelle</span></button>') + '</div>' + formNc +
      '<label class="sh-l"><span class="sh-lab">Sous-catégorie</span><input type="text" class="sh-in" id="clsSub" autocomplete="off" value="' + esc(st.sub) + '"></label>' +
      '<div class="sh-rule"><div class="rl"><div><b>Classer aussi les autres</b><span>Toutes les opérations dont le libellé contient :</span></div>' +
      '<button type="button" class="tgl" role="switch" id="clsAutres" aria-checked="' + !!st.autres + '" aria-label="Créer une règle"></button></div>' +
      '<input type="text" id="clsMot" aria-label="Mot du libellé" autocomplete="off" spellcheck="false" value="' + esc(st.mot) + '"' + (st.autres ? '' : ' disabled style="opacity:.5"') + '>' +
      '<span class="cnt" id="clsN">' + esc(comptes) + '</span><div id="clsApercu">' + (st.autres && opt && opt.apercu ? apercuRegle(S, opt.apercu) : '') + '</div>' +
      (st.autres ? '<div class="rl2"><label class="inline"><input type="checkbox" id="clsCompte"' + (st.compte ? ' checked' : '') + '> seulement ' + esc(c ? c.libelle : 'ce compte') + '</label>' +
        '<select id="clsSens" aria-label="Sens"><option value="">débits et crédits</option><option value="debit"' + (st.sens === 'debit' ? ' selected' : '') + '>débits seulement</option>' +
        '<option value="credit"' + (st.sens === 'credit' ? ' selected' : '') + '>crédits seulement</option></select></div>' : '') + '</div>' +
      '<button type="button" class="sh-go" data-a="go">Classer en ' + esc(st.cat) + (st.autres && n > 1 ? ' (' + n + ')' : '') + '</button>' +
      (opt && opt.equilibre ? '<button type="button" class="sh-alt" data-a="equilibre">🏠 ' + (g.KladCommun && g.KladCommun.equipementDeOp(S, o.id) ? 'Déjà dans l\'équilibre…' : 'Ajouter à l\'équilibre') + '</button>' : '');
  }


  // Écran « Trier » (2.6.0) : contenu de la carte du dessus (montant sans signe moins ; crédit : « + ») et phrase lue
  // quand elle apparaît. → { html, annonce }.
  function carteTri(S, o, ctx) {
    const c = M().compte(S, o.compte);
    const r = K().classer(ctx, o), rap = !!K().aRapprocher(ctx, o);
    const etat = rap ? 'À rapprocher' : r.nc ? 'Non classée' : r.cat + (r.sub && r.sub !== r.cat ? ' › ' + r.sub : '');
    const mt = F().montant(Math.abs(o.montant), (c && c.devise) || 'EUR'), lib = libelleCourt(o.libelle), cr = o.montant > 0;
    return {
      annonce: lib + ', ' + (cr ? 'crédit ' : 'débit ') + mt + ', ' + etat,
      html: U().icoOp(ctx.C, { cat: r.cat, sub: r.sub, label: o.libelle }) +
        '<span class="tri-mt num' + (cr ? ' cr' : '') + '">' + esc((cr ? '+' : '') + mt) + '</span>' +
        '<span class="tri-lb">' + esc(lib) + '</span>' +
        '<span class="tri-sb">' + esc(jjmm(o.date) + (c ? ' · ' + c.libelle : '')) + '</span>' +
        '<span class="tri-pr' + (rap || r.nc ? ' att' : '') + '">' + esc(etat) + '</span>'
    };
  }

  // ------------------------------------------------------------ écran « Relevés » : état de chaque compte (comme l'ancienne version)
  // B : contexte du budget (règlements détaillés) ; opt : { synchro: bool (en cours) }.
  function releves(S, B, now, opt) {
    const dfr = d => d ? d.split('-').reverse().join('/') : '—';
    const jours = iso => Math.round((now - Date.parse(iso)) / 864e5);
    let late = 0;
    const rows = M().comptesTries(S).filter(c => !c.masque).map(c => {
      const ops = S.ops[c.id] || [];
      let min = '', max = '';
      const src = {};
      for (const o of ops) { if (!min || o.date < min) min = o.date; if (o.date > max) max = o.date; src[o.source || 'eb'] = (src[o.source || 'eb'] || 0) + 1; }
      const eb = c.source.type === 'eb';
      const lu = eb && c.sync && c.sync.lu;
      let st, todo;
      if (eb) {
        const a = M().alerteCompte(S, c, now);
        const n = lu ? jours(lu) : null;
        st = !a ? '<span class="chip good">à jour</span>' : c.sync && c.sync.erreur ? '<span class="chip bad">en erreur</span>' : n != null && n <= 7 ? '<span class="chip warn">' + n + ' j</span>' : '<span class="chip bad">' + (n == null ? 'jamais lu' : n + ' j de retard') + '</span>';
        const pas = g.KladSync && g.KladSync.passagerDe(c);       // 1.0.1 : panne passagère de la banque, sans alerte
        todo = !a ? '<span class="muted">' + (pas ? esc(pas) : 'synchronisé automatiquement') + '</span>' : '<span class="subs">' + esc(c.sync && c.sync.erreur ? c.sync.erreur : a) + '</span>';
        if (a) late++;
      } else {
        const ref = [max, c.solde && c.solde.date].filter(Boolean).sort().pop();
        const n = ref ? Math.round((Date.parse(M().jourLocal(now)) - Date.parse(ref)) / 864e5) : null;
        st = n == null ? '<span class="chip warn">jamais importé</span>' : n <= 31 ? '<span class="chip good">à jour</span>' : '<span class="chip warn">' + n + ' j</span>';
        todo = '<button class="linkbtn" type="button" data-releve="' + esc(c.id) + '">Importer un relevé</button>';
      }
      let det = '';
      if ((c.role === 'carte_differee' || c.role === 'paiement_en_ligne') && ops.length && B) {
        const lab = 'Règlement ' + c.libelle + ' (détaillé)';
        const bank = B.rows.filter(r => r.sub === lab).reduce((t, r) => t - r.m, 0), dt = ops.reduce((t, o) => t - o.montant, 0);
        det = '<div class="subs">détail ' + esc(F().montant(Math.abs(dt))) + ' · prélèvements bancaires écartés ' + esc(F().montant(Math.abs(bank))) + '</div>';
      }
      const part = [src.eb ? src.eb + ' banque' : '', src.reprise ? src.reprise + ' reprise' : '', src.fichier ? src.fichier + ' fichier' : ''].filter(Boolean).join(' · ');
      return '<tr><td><b>' + esc(c.libelle) + '</b>' + det + '</td><td class="num">' + dfr(min) + '</td><td class="num">' + dfr(max) + '</td><td class="r num">' + ops.length + (part ? '<div class="subs">' + esc(part) + '</div>' : '') + '</td>' +
        '<td class="num">' + (lu ? dfr(lu.slice(0, 10)) : eb ? '—' : 'manuel') + '</td><td>' + st + '</td><td>' + todo + '</td></tr>';
    }).join('');
    const head = opt && opt.synchro ? '<span class="chip info sync-busy"><span class="ic" aria-hidden="true">↻</span> synchronisation en cours</span>' : late ? '<span class="chip warn">' + late + ' compte(s) en retard</span>' : '<span class="chip good">tout est à jour</span>';
    const manuels = M().comptesTries(S).filter(c => c.source.type === 'manuel');
    return '<div class="panel-h"><h2 class="fold" role="button" tabindex="0" title="Replier / déplier">Relevés des comptes</h2><div class="row"><span class="muted" id="imp-head">' + head + '</span><button class="btn" type="button" data-sync="1"' + (opt && opt.synchro ? ' disabled' : '') + '>' + (opt && opt.synchro ? 'Lecture…' : 'Synchroniser') + '</button></div></div>' +
      '<div class="tablewrap"><table class="cats"><thead><tr><th>Compte</th><th>Du</th><th>Au</th><th class="r">Opérations</th><th>Dernière synchro</th><th>État</th><th>À faire</th></tr></thead><tbody id="imp-table">' + (rows || '<tr><td colspan="7" class="muted">Aucun compte : connectez une banque (Plus › Banques et accès) ou importez la reprise.</td></tr>') + '</tbody></table></div>' +
      (manuels.length ? '<div class="imp-add"><label class="ctl" for="imp-acc">Ajouter un relevé à la main <select id="imp-acc">' + manuels.map(c => '<option value="' + esc(c.id) + '">' + esc(c.libelle) + '</option>').join('') + '</select></label>' +
        '<button class="btn" type="button" data-releve="__choix">Choisir le fichier (CSV, Excel ou JSON)</button></div>' +
        '<div class="row"><button class="btn" type="button" data-retirerimports="1">Retirer les imports manuels</button></div>' : '') +
      '<p class="note" id="imp-status"></p>' +
      '<details class="bnote"><summary>Comment c\'est calculé</summary><p class="note">Les comptes bancaires sont lus automatiquement par Enable Banking (à l\'ouverture de Klad si la dernière lecture a plus de 2 heures, avec la pastille de l\'en-tête ou en tirant l\'écran vers le bas). Un compte manuel (livret, carte non connectée…) se met à jour par l\'import d\'un relevé CSV, Excel (.xlsx) ou JSON : les opérations déjà présentes sont ignorées, l\'import est annulable.</p></details>';
  }

  // 2.1 : noms des opérations à voir d'un périmètre (les quatre plus récentes), pour la ligne « à vérifier » de l'Aperçu Nous
  function nomsAVoir(S, scope) {
    const U2 = [];
    for (const c of comptesDe(S, scope)) { if (!opsDuScope(S, scope, c)) continue; for (const o of S.ops[c.id] || []) if (!K().vue(S, o)) U2.push(o); }
    U2.sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
    const nm = [];
    for (const o of U2) { const l = libelleCourt(o.libelle); if (nm.indexOf(l) < 0) nm.push(l); if (nm.length >= 4) break; }
    return { n: U2.length, noms: nm };
  }
  g.KladVues = { montantCherche, releves, ROLES, esc, solde, libelleCourt, lignesAVerifier, comptesDe, hero, tuile, rangee, aVoir, nomsAVoir, provisionsTexte, aVerifier, filtrer, ligne, tranche, trancheSansJours, ordonner, ordreParJour, ORDRES, filtres, detail, choixRapprochement, confirmationEcart, classer, texteSemblables, blocLie, apercuRegle, carteTri, perimetre, pastilleStatut, nAVerifier, compteursAVerifier, COMPTEE, PERIODES, bornesPeriode, totaux };
})(typeof window !== 'undefined' ? window : globalThis);
