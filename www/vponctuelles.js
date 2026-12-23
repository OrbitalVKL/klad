// Klad — écrans des échéances ponctuelles (2.7.0) : carte « Grosses échéances » de l'Aperçu Nous, fiche (volet du bas),
// repères de la trésorerie. Aucun calcul propre (KladPonctuelles). Chaînes HTML, sans accès au DOM : testées dans node.
// Aucun montant n'est affiché avec un signe moins.
(function (g) {
  'use strict';

  const F = () => g.KladFormat;
  const KB = () => g.KladBudget;
  const KC = () => g.KladCommun;
  const KP = () => g.KladPonctuelles;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const e0 = c => KB().eur(Math.abs(Math.round(+c || 0)));
  const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const MOIS_L = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const jjmm = d => d.slice(8, 10) + '/' + d.slice(5, 7);
  const jjmmaa = d => jjmm(d) + '/' + d.slice(2, 4);
  const approx = e => (e.etat === 'avis' ? '' : '≈ ');
  const NOMBRES = ['', 'la prochaine', 'les deux prochaines'];

  // ------------------------------------------------------------ carte de l'Aperçu « Nous »
  function sousTitre(B, s, cote) {
    const e = s.e, P = [];
    const compte = e.payeur === 'perso' ? 'ton compte' : 'compte commun';
    if (s.retard) P.push('Échéance passée : rattacher une opération ou marquer payée');
    else if (s.dates.length > 1) {
      const m = s.dates.map(d => d.montant), memes = m.every(v => Math.abs(v - m[0]) < 100);
      const der = s.dates[s.dates.length - 1].date;
      P.push(s.dates.length + ' fois' + (memes ? ' ' + e0(m[m.length - 1]) : '') + ', jusqu\'en ' + MOIS_L[+der.slice(5, 7) - 1] + (e.payeur === 'perso' ? ', ton compte' : ''));
    } else P.push('En une fois, ' + compte);
    if (!s.payee && s.restant < e.montant) P.push('reste ' + e0(s.restant));
    if (cote > 50) P.push(e0(cote) + ' de côté');
    return P.join(' · ');
  }
  function rangee(B, s) {
    const e = s.e, d = s.retard || s.prochaine || s.dates[s.dates.length - 1];
    const cote = s.payee ? 0 : KP().deCote(B).get(e.id) || 0;
    const etat = s.payee ? ['good', 'Payée'] : s.retard ? ['bad', 'Paiement non retrouvé'] : e.etat === 'avis' ? ['good', 'Avis reçu'] : ['warn', 'Estimée'];
    const sous = s.payee ? (e.payeur === 'perso' ? 'ton compte' : 'compte commun') : sousTitre(B, s, cote);
    const nom = KP().nom(e) + ', ' + (e.etat === 'avis' ? '' : 'environ ') + e0(e.montant) + ', le ' + jjmmaa(d.date) + ', ' + etat[1] + '. ' + sous;
    return '<li><button type="button" class="eh-l" data-eh="' + esc(e.id) + '" aria-label="' + esc(nom) + '"><span class="eh-j num" aria-hidden="true">' + +d.date.slice(8, 10) +
      '<em>' + MOIS[+d.date.slice(5, 7) - 1] + ' ' + d.date.slice(2, 4) + '</em></span><span class="eh-c"><span class="eh-t"><b>' + esc(KP().nom(e)) + '</b><b class="num">' + approx(e) + esc(e0(e.montant)) + '</b></span>' +
      '<span class="chip ' + etat[0] + '">' + etat[1] + '</span><small>' + esc(sous) + '</small>' +
      (cote > 50 && s.restant > 0 ? '<span class="eh-b" aria-hidden="true"><i style="width:' + Math.min(100, Math.round(cote / s.restant * 100)) + '%"></i></span>' : '') + '</span></button></li>';
  }
  function carte(B) {
    if (!B || !KP()) return '';
    const ET = KP().etats(B), props = KP().propositions(B);
    const due = s => (s.retard || s.prochaine || s.dates[0]).date;
    const ouvertes = ET.filter(s => !s.payee).sort((a, b) => (b.retard ? 1 : 0) - (a.retard ? 1 : 0) || (due(a) < due(b) ? -1 : due(a) > due(b) ? 1 : 0));
    const payees = ET.filter(s => s.payee).sort((a, b) => due(a) < due(b) ? 1 : -1);
    const T = KP().totalProvisions(B);
    let h = '<section class="ap-card eh-carte" data-mesure="echeances"><h2>Grosses échéances</h2>';
    if (T.total > 0) h += '<div class="eh-tot"><span>À mettre de côté<small>pour ' + (NOMBRES[T.n] || 'les ' + T.n + ' prochaines') + '</small></span><b class="num">' + esc(e0(T.total)) + ' / mois</b></div>';
    if (!ET.length && !props.length) h += '<p class="ap-note">Pour les dépenses rares et importantes (impôts, taxe foncière, appel exceptionnel) : Klad dit combien mettre de côté.</p>';
    if (ouvertes.length) h += '<ul class="eh-ul">' + ouvertes.map(s => rangee(B, s)).join('') + '</ul>';
    if (payees.length) h += '<details class="ap-plis eh-payees" data-pli="eh-payees"><summary>Payées (' + payees.length + ')</summary><ul class="eh-ul">' + payees.map(s => rangee(B, s)).join('') + '</ul></details>';
    h += props.map((p, i) => '<div class="eh-prop"><p>' + (p.etat === 'avis' ? 'D\'après l\'avis : ' : 'Klad estime : ') + '<b>' + esc(KP().TYPES[p.type] + ' ' + p.an) + '</b> ' + (p.etat === 'avis' ? '' : '≈ ') + '<b class="num">' + esc(e0(p.montant)) + '</b></p>' +
      '<button type="button" class="eh-btn" data-ehprop="' + i + '" aria-label="' + esc('Ajouter l\'échéance ' + KP().TYPES[p.type] + ' ' + p.an) + '">Ajouter</button></div>').join('');
    return h + '<button type="button" class="eh-add" data-eh="">+ Ajouter une échéance</button></section>';
  }

  // ------------------------------------------------------------ fiche (volet du bas)
  // Brouillon : { id (null : nouvelle), type, label, an, etat, montant, texte, dates, payeur, mode, pg, retouche }.
  const comme = b => ({ id: b.id, type: b.type, an: b.an, etat: b.etat, payeur: b.payeur, partage: { mode: b.mode, pg: b.pg } });
  function coteDe(B, b) {
    if (b.id && KP().trouver(B.S, b.id)) return KP().deCote(B).get(b.id) || 0;
    if (b.type !== 'impot' || KP().liste(B.S).some(e => e.type === 'impot' && +e.an === +b.an)) return 0;
    try { const x = KC().enveloppes(B).liste.find(e => e.cle === 'impots|' + (b.an - 1)); return x ? x.reste : 0; } catch (x) { return 0; }
  }
  // Dates du brouillon avec leur état de paiement (« ok » : posé au figeage, KladPonctuelles.figer).
  const datesEtat = b => b.dates.map(d => Object.assign({}, d, { payee: !!d.ok }));
  function provision(B, b) {
    if (!(b.montant > 0)) return '<div class="eh-tot eh-pv"><span>Provision conseillée<small>Indiquez le montant.</small></span></div>';
    const cote = coteDe(B, b), p = KP().calculProvision(B.auj, datesEtat(b), cote);
    if (!p) return '<div class="eh-tot eh-pv"><span>Provision conseillée<small>Aucune date à venir : rien à mettre de côté chaque mois.</small></span></div>';
    let parts = '';
    if (b.payeur === 'commun' && p.parMois > 0) {
      const R = KC().reglages(B), pg = KP().partMoi(B, comme(b)), moi = Math.round(p.parMois * pg / 100 / 100) * 100;
      parts = '<small>' + esc(R.moi + ' ' + e0(moi) + ' / mois · ' + R.autre + ' ' + e0(p.parMois - moi) + ' / mois') + '</small>';
    }
    return '<div class="eh-tot eh-pv"><span>Provision conseillée<small>' + esc(p.parMois > 0 ? e0(p.restant - p.cote) + ' sur ' + p.mois + ' mois' + (p.cote > 50 ? ' · ' + e0(p.cote) + ' de côté' : '') : 'Déjà couvert : ' + e0(p.cote) + ' de côté') + '</small>' + parts + '</span><b class="num">' + esc(e0(p.parMois)) + ' / mois</b></div>';
  }
  function noteDates(b) {
    const t = b.type === 'impot' ? (b.montant > 30000 ? 'Plus de 300 € : en 4 fois. ' : '300 € ou moins : en une fois. ') + 'Dates ' + b.an + ' à confirmer sur l\'avis.'
      : b.type === 'fonciere' ? 'En une fois. En ligne jusqu\'au 20 octobre, prélevée à partir du 26 (repères 2026).' : 'En une fois.';
    return t + (b.retouche ? ' Dates modifiées à la main.' : '');
  }
  function tuiles(B, b, sel) {
    return b.dates.map((d, i) => {
      const x = b.id ? { payee: !!d.ok } : null;
      const etat = x ? (x.payee ? 'payée' : d.date < B.auj ? 'non retrouvée' : 'à venir') : '';
      const txt = b.montant > 0 ? e0(d.montant) : '— €';
      return '<button type="button" class="eh-d' + (x && x.payee ? ' ok' : etat === 'non retrouvée' ? ' ko' : '') + '" data-ehdate="' + i + '" aria-pressed="' + (sel === i) + '" aria-label="' + esc('Date du ' + jjmmaa(d.date) + ', ' + (b.montant > 0 ? txt : 'montant à saisir') + (etat ? ', ' + etat : '')) + '">' +
        '<b class="num">' + jjmm(d.date) + '</b><small>' + esc(txt) + (x && x.payee ? ' ✓' : '') + '</small></button>';
    }).join('');
  }
  // Paiement de la date choisie d'une échéance enregistrée : état et actions.
  function paiement(B, b, sel, rattacher) {
    const x = b.id ? KP().trouver(B.S, b.id) : null;
    if (!x) return '';
    const s = KP().geler(B, x).s;
    const meme = s.e.type === b.type && s.e.dates.length === b.dates.length && s.e.dates.every((d, i) => d.date === b.dates[i].date && d.montant === b.dates[i].montant);
    if (!meme) return '<p class="eh-s">Enregistrez vos changements pour rattacher une opération ou marquer payée.</p>';
    const i = sel != null && s.dates[sel] ? sel : Math.max(0, s.dates.findIndex(d => !d.payee));
    const d = s.dates[i];
    const bt = (a, t) => '<button type="button" class="eh-btn" data-eha="' + a + '" data-i="' + i + '">' + t + '</button>';
    const op = r => esc(g.KladVues ? g.KladVues.libelleCourt(r.label) : r.label) + '<small>' + esc(jjmmaa(r.date) + ' · ' + (r.role === 'commun' ? 'commun' : 'perso')) + '</small>';
    let h = '<div class="eh-pay" role="group" aria-label="' + esc('Paiement du ' + jjmmaa(d.date)) + '"><span class="sh-lab">Paiement du ' + jjmmaa(d.date) + '</span>';
    if (d.payee) {
      h += d.introuvable ? '<p><span class="chip info">Opération rattachée introuvable</span></p><p class="eh-s">Comptée payée. Détachez-la si ce paiement n\'a pas eu lieu.</p>' + bt('detacher', 'Détacher')
        : d.ligne ? '<p><span class="chip good">' + (d.auto ? 'Paiement reconnu' : 'Opération rattachée') + '</span></p><p class="eh-op"><span>' + op(d.ligne) + '</span><b class="num">' + esc(F().montant(-d.ligne.m)) + '</b></p>' + bt('detacher', 'Ce n\'est pas ce paiement')
        : '<p><span class="chip good">Marquée payée</span></p>' + bt('rouvrir', 'Marquer non payée');
    } else {
      h += '<p><span class="chip ' + (d.date < B.auj ? 'bad">Paiement non retrouvé' : 'info">À payer') + '</span></p><div class="eh-bts">' + bt('rattacher', 'Rattacher une opération') + bt('main', 'Marquer payée') + '</div>';
      if (rattacher) {
        const L = KP().candidats(B, b.id, i);
        h += L.length ? '<ul class="eh-ops" aria-label="Opérations possibles">' + L.map(r => '<li><button type="button" class="eh-op" data-ehop="' + esc(KP().cle(r)) + '" data-i="' + i + '"><span>' + op(r) + '</span><b class="num">' + esc(F().montant(-r.m)) + '</b></button></li>').join('') + '</ul>'
          : '<p class="eh-s">Aucun débit possible autour de cette date.</p>';
      }
    }
    return h + '</div>';
  }
  function fiche(B, b, o) {
    o = o || {};
    const P = KP(), sel = o.sel;
    // une date payée : le type et l'année ne changent plus
    const fige = !!b.id && b.dates.some(d => d.ok), off = fige ? ' disabled' : '';
    const chips = '<div class="eh-ch" role="radiogroup" aria-label="Type">' + Object.keys(P.TYPES).map(t => '<button type="button" role="radio" data-ehtype="' + t + '" aria-checked="' + (t === b.type) + '"' + off + '>' + esc(P.COURTS[t]) + '</button>').join('') + '</div>' +
      (fige ? '<p class="eh-s">Une date est déjà payée : le type et l\'année ne changent plus.</p>' : '');
    const seg = (nom, attr, choix, actif) => '<div class="eh-seg" role="group" aria-label="' + esc(nom) + '">' + choix.map(([k, l]) => '<button type="button" ' + attr + '="' + k + '" aria-pressed="' + (k === actif) + '">' + esc(l) + '</button>').join('') + '</div>';
    const bloc = (titre, corps) => '<div class="eh-bloc"><span class="sh-lab">' + esc(titre) + '</span>' + corps + '</div>';
    let h = bloc('Type', chips);
    if (P.LIBRES.indexOf(b.type) >= 0) h += '<label class="sh-l"><span class="sh-lab">Libellé (facultatif)</span><input class="sh-in" id="ehLabel" maxlength="80" autocomplete="off" value="' + esc(b.label) + '" placeholder="' + esc(P.TYPES[b.type]) + '"></label>';
    h += bloc('Montant', '<div class="eh-mt"><input class="sh-in" id="ehMontant" inputmode="decimal" autocomplete="off" aria-label="Montant" value="' + esc(b.texte) + '" placeholder="0,00">' +
      seg('Montant estimé ou avis reçu', 'data-ehetat', [['estimee', 'Estimé'], ['avis', 'Avis reçu']], b.etat) + '</div>');
    const an = b.type === 'impot' || b.type === 'fonciere';
    const Y = +B.auj.slice(0, 4), annees = [...new Set([Y - 1, Y, Y + 1, Y + 2, +b.an])].sort();
    h += bloc(b.dates.length > 1 ? 'Dates proposées, modifiables' : an ? 'Date proposée, modifiable' : 'Date',
      (an ? '<label class="eh-an">Année de l\'échéance<select class="sh-in" id="ehAn"' + off + '>' + annees.map(y => '<option' + (y === +b.an ? ' selected' : '') + '>' + y + '</option>').join('') + '</select></label>' : '') +
      '<div class="eh-dates" id="ehDates">' + tuiles(B, b, sel) + '</div>' +
      (sel != null && b.dates[sel] ? '<div class="eh-edit"><label class="sh-l">Date<input class="sh-in" type="date" id="ehD" value="' + esc(b.dates[sel].date) + '"' + (b.dates[sel].ok ? ' disabled' : '') + '></label>' +
        '<label class="sh-l">Montant de cette date<input class="sh-in" id="ehDm" inputmode="decimal" autocomplete="off" value="' + esc(b.montant > 0 ? F().versSaisie(b.dates[sel].montant) : '') + '"' + (b.dates[sel].ok ? ' disabled' : '') + '></label></div>' +
        (b.dates[sel].ok ? '<p class="eh-s">Date payée : elle ne se modifie plus.</p>' : '') : '') +
      '<p class="eh-s" id="ehNote">' + esc(noteDates(b)) + '</p>');
    h += paiement(B, b, sel, o.rattacher);
    h += bloc('Payé depuis', seg('Payé depuis', 'data-ehpay', [['commun', 'Compte commun'], ['perso', 'Mon compte']], b.payeur));
    const deja = P.mensuelPrevu(B, b);
    if (deja > 0) h += '<p class="eh-avert">Ton budget prévoit déjà ' + esc(e0(deja)) + ' par mois pour ' + (b.type === 'impot' ? 'les impôts' : 'la taxe foncière') + ' : vérifie que ce n\'est pas la même dépense.</p>';
    if (b.payeur === 'commun') {
      h += bloc('Partage', seg('Partage', 'data-ehmode', [['moitie', 'Moitié-moitié'], ['impot', 'Selon l\'impôt'], ['autre', 'Autre']], b.mode) +
        (b.mode === 'autre' ? '<label class="sh-l">Ma part, en %<input class="sh-in" id="ehPg" inputmode="numeric" autocomplete="off" value="' + esc(Math.round(b.pg * 10) / 10) + '"></label>' : '') +
        (b.mode === 'impot' ? '<p class="eh-s">Ma part : ' + Math.round(P.partMoi(B, comme(b))) + ' % (d\'après le calcul de l\'impôt ; moitié si indisponible).</p>' : ''));
    }
    h += '<div id="ehProv">' + provision(B, b) + '</div>';
    h += '<button type="button" class="sh-go" data-eha="ok">Enregistrer</button>';
    if (b.id) h += '<button type="button" class="eh-btn eh-suppr" data-eha="suppr">Supprimer</button>';
    return '<div class="eh-fiche">' + h + '</div>';
  }

  // ------------------------------------------------------------ trésorerie
  const rang = x => (x.sur > 1 ? ', ' + (x.rang === 1 ? '1er' : x.rang + 'e') + ' sur ' + x.sur : '');
  const court = x => ({ impot: 'impôt', fonciere: 'taxe foncière', charges: 'charges', appel: 'appel', autre: 'échéance' })[x.type] + (x.sur > 1 ? ' ' + x.rang + '/' + x.sur : '');
  const evenements = C => (C && C.ev ? C.ev.filter(e => e.ponct) : []);
  // Part retirée par les échéances dans le mois m (centimes) : contour posé au-dessus de la barre.
  const partMois = (C, m) => evenements(C).filter(e => e.m === m).reduce((t, e) => t - e.v, 0);
  function repere(C) { const L = evenements(C); return L.slice(0, 3).map(e => court(e) + ' : ' + e0(-e.v)).join(', ') + (L.length > 3 ? '…' : ''); }
  function tresorerie(C) {
    const L = evenements(C), A = (C && C.auDela) || [];
    if (!L.length && !A.length) return '';
    let h = '<div class="eh-tres"><span class="sh-lab">Grosses échéances comptées</span>' + (L.length ? '<ul>' + L.map(e => '<li><span><b>' + esc(e.lab + rang(e)) + '</b><span class="eh-sous">' + esc(jjmmaa(e.date) + ' · ' + (e.date < C.auj ? 'paiement non retrouvé, comptée aujourd\'hui' : e.etat === 'avis' ? 'avis reçu' : 'estimée')) + '</span></span><b class="num">' + (e.etat === 'avis' ? '' : '≈ ') + esc(e0(-e.v)) + '</b></li>').join('') + '</ul>' : '<p class="eh-s">Aucune dans les 12 mois.</p>');
    if (A.length) {
      const noms = [...new Set(A.map(e => e.lab))].map(n => { const k = A.filter(e => e.lab === n).length; return n + (k > 1 ? ' (' + k + ' prélèvements)' : ''); });
      h += '<p class="eh-s">Au-delà des 12 mois : ' + esc(noms.join(', ')) + ', ' + esc(e0(A.reduce((t, e) => t - e.v, 0))) + '.</p>';
    }
    return h + '</div>';
  }

  g.KladVuesPonctuelles = { carte, fiche, provision, tuiles, noteDates, tresorerie, partMois, repere, coteDe };
})(typeof window !== 'undefined' ? window : globalThis);
