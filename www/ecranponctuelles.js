// Klad — gestes des échéances ponctuelles (2.7.0) : carte « Grosses échéances » de l'Aperçu et fiche (volet du bas).
// Chaque modification est annulable ; le journal ne garde que le type (jamais de libellé ni de montant).
(function () {
  'use strict';

  const A = window.KladApp;
  const KP = window.KladPonctuelles;
  const V = window.KladVuesPonctuelles;
  const F = window.KladFormat;
  const $ = id => document.getElementById(id);
  const S = () => A.etat();

  let br = null, sel = null, rattacher = false;                // brouillon de la fiche, date choisie
  let muet = false;                                             // pas de redessin pendant un paiement (fait juste après)
  const journal = (quoi, type) => A.log('info', 'Grosse échéance ' + quoi + ' (' + KP.TYPES[type].toLowerCase() + ').');
  const anImpot = auj => (auj <= auj.slice(0, 4) + '-09-25' ? +auj.slice(0, 4) : +auj.slice(0, 4) + 1);
  const anFonciere = auj => (auj <= auj.slice(0, 4) + '-10-15' ? +auj.slice(0, 4) : +auj.slice(0, 4) + 1);
  const anDe = (type, auj) => type === 'impot' ? anImpot(auj) : type === 'fonciere' ? anFonciere(auj) : +window.KladModele.plusJours(auj, 30).slice(0, 4);
  const modeDe = type => type === 'impot' ? 'impot' : 'moitie';
  const texte = m => (m > 0 ? F.versSaisie(m) : '');

  function nouveau(x) {
    const B = A.budget(), type = (x && x.type) || 'impot', an = (x && x.an) || anDe(type, B.auj), montant = (x && x.montant) || 0;
    const b = { id: null, type, label: '', an, etat: (x && x.etat) || 'estimee', montant, texte: texte(montant), dates: KP.datesDOffice(type, an, montant, B.auj),
      payeur: 'commun', mode: modeDe(type), pg: 50, retouche: false, modeChoisi: false };
    // taxe foncière : la part de « moi » déjà saisie dans Foncier
    if (x && x.pg > 0 && x.pg < 100 && x.pg !== 50) { b.mode = 'autre'; b.pg = x.pg; b.modeChoisi = true; }
    return b;
  }
  // fiche d'une échéance enregistrée : paiements reconnus figés (montants réels, reste réparti)
  function depuis(x) {
    const e = KP.figer(A.budget(), x);
    return { id: e.id, type: e.type, label: e.label || '', an: e.an, etat: e.etat, montant: e.montant, texte: texte(e.montant), dates: e.dates,
      payeur: e.payeur, mode: (e.partage && e.partage.mode) || 'moitie', pg: e.partage && e.partage.pg != null ? e.partage.pg : 50, retouche: !!e.retouche, modeChoisi: true };
  }
  const titre = () => (br && br.id ? KP.nom({ type: br.type, label: br.label }) : br ? KP.TYPES[br.type] : 'Grosse échéance');
  // repère du contrôle qui a le focus, pour le retrouver après un nouveau dessin
  function repere(a) {
    if (a.id) return '#' + a.id;
    const d = [...a.attributes].filter(x => x.name.indexOf('data-') === 0);
    return d.length ? d.map(x => '[' + x.name + '="' + window.CSS.escape(x.value) + '"]').join('') : null;
  }
  // externe : données changées ailleurs (synchro…) : un champ en cours de saisie n'est pas redessiné
  function render(externe) {
    const B = S() && A.budget();
    if (!B) return;
    const corps = $('ehCorps'), a = document.activeElement, dedans = !!a && corps.contains(a);
    if (externe && dedans && a.matches('input, select, textarea')) return;
    const cible = dedans ? repere(a) : null;
    if (!br) br = nouveau();
    br.dateIllisible = false;
    corps.innerHTML = V.fiche(B, br, { sel, rattacher });
    if ($('voletCorps').contains($('secEcheance'))) $('voletTitre').textContent = titre();
    if (!cible) return;
    const n = corps.querySelector(cible + ':not(:disabled)') || corps.querySelector('.eh-pay button') || corps.querySelector('[data-eha="ok"]');
    if (n) n.focus({ preventScroll: true });
  }
  function ouvrir(b) {
    br = b; rattacher = false;
    sel = null;
    render();
    A.ouvrirVolet('secEcheance', { titre: titre() });
  }
  A.preparer.secEcheance = o => { if (!o.rendu) render(); };
  A.rendus.push(o => { if ((!o || !o.theme) && br && !muet && !$('volet').hidden && $('voletCorps').contains($('secEcheance'))) render(true); });
  // fermeture ou verrouillage : brouillon et fiche vidés
  A.fermetures.push(() => { br = null; sel = null; rattacher = false; $('ehCorps').textContent = ''; });

  // Carte de l'Aperçu : une échéance, « Ajouter » (proposition) ou « + Ajouter une échéance ».
  document.addEventListener('click', ev => {
    if (!S() || !ev.target.closest) return;
    const c = ev.target.closest('.eh-carte');
    if (!c) return;
    const p = ev.target.closest('[data-ehprop]');
    if (p) { const x = KP.propositions(A.budget())[+p.dataset.ehprop]; if (x) ouvrir(nouveau(x)); return; }
    const l = ev.target.closest('[data-eh]');
    if (!l) return;
    const e = l.dataset.eh ? KP.trouver(S(), l.dataset.eh) : null;
    ouvrir(e ? depuis(e) : nouveau());
  });

  function dates(montant) {
    const B = A.budget();
    br.montant = montant;
    br.dates = KP.redistribuer(br.type, br.an, montant, br.dates, br.retouche, B.auj);
    if (sel != null && !br.dates[sel]) sel = null;
  }
  const refaire = () => { br.retouche = false; br.dates = KP.datesDOffice(br.type, br.an, br.montant, A.budget().auj); sel = null; rattacher = false; };
  // pendant la frappe : seules les dates, la note et la provision sont redessinées (le champ garde le curseur)
  function parties() {
    const B = A.budget();
    $('ehDates').innerHTML = V.tuiles(B, br, sel);
    $('ehNote').textContent = V.noteDates(br);
    $('ehProv').innerHTML = V.provision(B, br);
  }
  const corps = $('ehCorps');
  function saisieMontant(t) {
    const txt = t.value.trim(), v = txt ? F.saisie(txt) : 0;
    br.texte = t.value;
    if (v == null || v === br.montant) return false;
    dates(v);
    return true;
  }
  corps.addEventListener('input', ev => {
    if (!br) return;
    const t = ev.target;
    if (t.id === 'ehDm') { br.dateIllisible = F.saisie(t.value) == null; return; }
    if (t.id === 'ehLabel') br.label = t.value;
    else if (t.id === 'ehMontant') { if (saisieMontant(t)) parties(); }
    else if (t.id === 'ehPg') { br.pg = Math.min(100, Math.max(0, parseFloat(t.value.replace(',', '.')) || 0)); $('ehProv').innerHTML = V.provision(A.budget(), br); }
  });
  corps.addEventListener('change', ev => {
    if (!br) return;
    const t = ev.target;
    if (t.id === 'ehMontant') { if (saisieMontant(t)) parties(); return; }
    if (t.id === 'ehAn') { br.an = +t.value; refaire(); render(); return; }
    const d = sel != null && br.dates[sel];
    if (!d) return;
    if (t.id === 'ehD' && window.KladModele.dateValide(t.value) && t.value !== d.date) {
      d.date = t.value; br.retouche = true;
      br.dates.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
      sel = br.dates.indexOf(d);
      render();
    } else if (t.id === 'ehDm') {
      const v = F.saisie(t.value);
      br.dateIllisible = v == null;
      if (v == null || v === d.montant) return;
      // le total des dates est le montant
      d.montant = v; br.retouche = true;
      br.montant = br.dates.reduce((s, x) => s + x.montant, 0); br.texte = texte(br.montant);
      $('ehMontant').value = br.texte;
      parties();
    }
  });
  function enregistrer() {
    const refus = KP.controler(br);
    if (refus) { A.toast(refus, true); return; }
    const an = br.type === 'impot' || br.type === 'fonciere' ? br.an : +br.dates[0].date.slice(0, 4);
    let r;
    try {
      r = KP.enregistrer(S(), { id: br.id, type: br.type, label: br.label, an, etat: br.etat, montant: br.montant, dates: br.dates.filter(d => d.montant > 0), payeur: br.payeur, partage: { mode: br.mode, pg: br.pg }, retouche: br.retouche }, A.budget());
    } catch (e) { A.toast(e.message, true); return; }
    journal(br.id ? 'modifiée' : 'ajoutée', br.type);
    br = null;
    A.fermerVolet();
    A.changed('budget');
    A.toastAnnuler('Échéance enregistrée.', () => { KP.annuler(S(), r.avant); A.changed('budget'); });
  }
  // dates et montant du brouillon repris de l'échéance enregistrée (le reste de la saisie est gardé)
  function reprendre(id) {
    const e = KP.trouver(S(), id);
    if (!br || br.id !== id || !e) return;
    const x = depuis(e);
    Object.assign(br, { dates: x.dates, montant: x.montant, texte: x.texte });
  }
  function rafraichir(id) {
    muet = true;
    try { A.changed('budget'); } finally { muet = false; }
    if (!br || br.id !== id) return;
    reprendre(id);
    if (sel != null && !br.dates[sel]) sel = null;
    render();
  }
  // Rattacher, marquer payée, détacher : enregistrés aussitôt, sans perdre le reste du brouillon.
  function payer(i, valeur, msg, quoi) {
    const id = br.id, type = br.type, avant = KP.payer(S(), id, i, valeur, A.budget());
    rattacher = false; sel = i;
    journal(quoi, type);
    rafraichir(id);
    const reste = KP.resteDe(S(), id, valeur);
    if (reste) msg += ' Reste ' + F.montant(reste) + ' à payer (« Marquer payée » si tout est réglé).';
    A.toastAnnuler(msg, () => { KP.annuler(S(), avant); rafraichir(id); });
  }
  corps.addEventListener('click', ev => {
    if (!br) return;
    const q = s => ev.target.closest(s);
    let x;
    if ((x = q('[data-ehtype]'))) {
      if (x.dataset.ehtype === br.type) return;
      br.type = x.dataset.ehtype; br.an = anDe(br.type, A.budget().auj);
      if (!br.modeChoisi) br.mode = modeDe(br.type);
      refaire(); render();
    } else if ((x = q('[data-ehetat]'))) { br.etat = x.dataset.ehetat; render(); }
    else if ((x = q('[data-ehdate]'))) { const i = +x.dataset.ehdate; sel = sel === i ? null : i; rattacher = false; render(); }
    else if ((x = q('[data-ehpay]'))) { br.payeur = x.dataset.ehpay; render(); }
    else if ((x = q('[data-ehmode]'))) { br.mode = x.dataset.ehmode; br.modeChoisi = true; render(); }
    else if ((x = q('[data-ehop]'))) payer(+x.dataset.i, x.dataset.ehop, 'Opération rattachée à l\'échéance.', 'rattachée à une opération');
    else if ((x = q('[data-eha]'))) {
      const a = x.dataset.eha, i = +x.dataset.i;
      if (a === 'ok') enregistrer();
      else if (a === 'rattacher') { rattacher = !rattacher; sel = i; render(); }
      else if (a === 'main') payer(i, 'main', 'Échéance marquée payée.', 'marquée payée');
      else if (a === 'detacher') payer(i, 'non', 'Paiement détaché de l\'échéance.', 'détachée de son paiement');
      else if (a === 'rouvrir') payer(i, null, 'Échéance de nouveau à payer.', 'remise à payer');
      else if (a === 'suppr') {
        const type = br.type, avant = KP.supprimer(S(), br.id);
        journal('supprimée', type);
        br = null;
        A.fermerVolet();
        A.changed('budget');
        A.toastAnnuler('Échéance supprimée.', () => { KP.annuler(S(), avant); A.changed('budget'); });
      }
    }
  });
})();
