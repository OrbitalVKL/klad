// Klad — coquille de l'appli (apparence de l'ancienne version) : onglets Budget, Opérations, Commun, Plus, écrans
// Équilibre, Impôts, Épargne, Relevés, volets qui montent du bas, pastille de synchro,
// tirer pour synchroniser ; banques et accès (clé Enable Banking, connexion, renouvellement, retour klad://eb).
// L'état S est fourni déverrouillé par verrou.js (KladApp.open) ; chaque modification est rechiffrée par verrou.js.
(function () {
  'use strict';

  const CFG = window.KLAD_CONFIG || {};
  const M = window.KladModele;
  const F = window.KladFormat;
  const Vu = window.KladVues;
  const KC = window.KladClasse;
  const $ = id => document.getElementById(id);
  const esc = Vu.esc;

  // ------------------------------------------------------------ Capacitor (absent dans un navigateur)
  const capX = window.capacitorExports;
  const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const plugin = name => (capX && capX.registerPlugin) ? capX.registerPlugin(name)
    : (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[name]) || null;
  const BrowserP = isNative ? plugin('Browser') : null;
  const ReseauP = isNative ? plugin('KladReseau') : null;

  // ------------------------------------------------------------ état (déchiffré par verrou.js, en mémoire seulement)
  let S = null;
  let hooks = {};
  // 0.10.10 : pendant le mode démo, rien n'est enregistré ; l'état d'avant est rendu en sortant si quelque chose a changé.
  let demoAvant = null, demoTouche = false;
  const save = () => { if (demoAvant) { demoTouche = true; return; } if (hooks.save) hooks.save(); };
  const saveLog = () => { if (hooks.saveLog) hooks.saveLog(); };

  function defaultRedirect() {
    if (!CFG.owner) return '';
    return KladEB.redirectUrlFor(CFG.owner, CFG.repo || 'klad');
  }

  // ------------------------------------------------------------ journal anonyme (ni noms, ni montants, ni identifiants)
  const bankLabel = name => KladAnon.bankAlias(S.modele.alias, name);
  function log(kind, msg) {
    if (!S) return;
    const L = S.journal.log;
    L.push(new Date().toTimeString().slice(0, 8) + (kind === 'err' ? ' ✗ ' : kind === 'ok' ? ' ✓ ' : ' · ') + KladAnon.scrub(msg));
    if (L.length > 300) L.splice(0, L.length - 300);
    saveLog(); renderLog();
  }
  // Journal affiché seulement quand son volet est ouvert (pas de mise en page à chaque ligne écrite).
  function renderLog() {
    const el = $('log'); if (!S || !el.closest('#voletCorps')) return; el.textContent = S.journal.log.join('\n'); el.scrollTop = el.scrollHeight;
    // 1.1.2 : doublons retirés à l'installation, remis en un appui pendant 7 jours
    const z = $('logAnnuler'), d = window.KladMigrations && window.KladMigrations.doublonsAnnulables ? window.KladMigrations.doublonsAnnulables(S, Date.now()) : null;
    if (z) {
      z.hidden = !d;
      z.innerHTML = d ? '<button type="button" class="btn small" data-annuler-doublons>Remettre ' + (d.n > 1 ? 'les ' + d.n + ' doublons retirés' : 'le doublon retiré') + ' le ' +
        d.le.slice(8, 10) + '/' + d.le.slice(5, 7) + '</button>' : '';
    }
  }

  // Messages en bas d'écran (1.0.1) : un seul à la fois (le suivant remplace le précédent), au-dessus de la barre
  // d'onglets (en haut de l'écran quand un volet est ouvert, pour ne pas couvrir ses boutons) ; un appui le ferme (sur
  // « Annuler » : l'action, puis la fermeture), un glissement l'écarte ; il disparaît seul après 5 s (erreur : 6 s,
  // avec « Annuler » : 8 s). Rien d'autre ne capte les appuis autour.
  const TOAST_MS = 5000, TOAST_ERR_MS = 6000, TOAST_ANNULER_MS = 8000;
  let toastT, toastAction = null, toastGlisse = false;
  function cacherToast() {
    const el = $('toast');
    clearTimeout(toastT); toastAction = null;
    el.className = ''; el.style.transform = ''; el.style.opacity = '';
    document.documentElement.classList.remove('toast-on');
  }
  function montrerToast(cls, ms) {
    const el = $('toast');
    el.style.transform = ''; el.style.opacity = '';
    el.className = 'show' + cls;
    document.documentElement.classList.add('toast-on');
    clearTimeout(toastT); toastT = setTimeout(cacherToast, ms);
  }
  function toast(msg, err) {
    const el = $('toast');
    toastAction = null;
    el.textContent = msg;
    montrerToast(err ? ' err' : '', err ? TOAST_ERR_MS : TOAST_MS);
  }
  function toastAnnuler(msg, fn) {
    const el = $('toast');
    el.innerHTML = '<span></span><button type="button" class="lien">Annuler</button>';
    el.firstChild.textContent = msg;
    montrerToast(' action', TOAST_ANNULER_MS);
    toastAction = fn;
  }
  $('toast').addEventListener('click', ev => {
    if (toastGlisse) { toastGlisse = false; return; }
    const fn = ev.target.closest('button') ? toastAction : null;
    cacherToast();
    if (fn) fn();
  });
  // Glisser pour écarter (à gauche, à droite ou vers le bas).
  (function () {
    const el = $('toast');
    let x0 = null, y0 = 0, dx = 0, dy = 0;
    el.addEventListener('pointerdown', ev => { x0 = ev.clientX; y0 = ev.clientY; dx = dy = 0; toastGlisse = false; });
    el.addEventListener('pointermove', ev => {
      if (x0 == null) return;
      dx = ev.clientX - x0; dy = Math.max(0, ev.clientY - y0);
      if (Math.abs(dx) > 8 || dy > 8) {
        el.style.transform = 'translateX(calc(-50% + ' + dx + 'px)) translateY(' + dy + 'px)';
        el.style.opacity = String(Math.max(0.2, 1 - Math.max(Math.abs(dx), dy) / 160));
      }
    });
    const fin = () => {
      if (x0 == null) return;
      x0 = null;
      if (Math.abs(dx) > 50 || dy > 30) { toastGlisse = true; cacherToast(); setTimeout(() => { toastGlisse = false; }, 400); }
      else { el.style.transform = ''; el.style.opacity = ''; }
    };
    el.addEventListener('pointerup', fin);
    el.addEventListener('pointercancel', fin);
  })();
  // Hauteur de la barre d'onglets (texte agrandi compris) : messages et bandeau posés juste au-dessus.
  function poserBarre() {
    const tb = $('app-tb');
    if (tb && tb.offsetHeight) document.documentElement.style.setProperty('--tbh', tb.offsetHeight + 'px');
    if (S) renderBadge();
  }
  window.addEventListener('resize', poserBarre);
  if (window.ResizeObserver) new ResizeObserver(poserBarre).observe($('app-tb'));

  // ------------------------------------------------------------ client Enable Banking
  // Dans un navigateur ordinaire, un faux client (données fictives) peut être fourni pour essayer l'interface.
  const client = () => (!isNative && window.KladFauxEB) ? window.KladFauxEB
    : new KladEB.Client({ appId: S.cle.appId, pem: S.cle.pem, log });

  async function busy(btn, fn) {
    if (btn) btn.disabled = true;
    try { return await fn(); }
    catch (e) { toast(e.message || String(e), true); log('err', e.message || String(e)); }
    finally { if (btn) btn.disabled = false; }
  }

  // Confirmation sans boîte de dialogue : second appui sur le même bouton dans les 4 s.
  function confirmInline(btn, label) {
    if (btn.dataset.armed === '1') return true;
    const old = btn.textContent; btn.dataset.armed = '1'; btn.textContent = label;
    setTimeout(() => { btn.dataset.armed = ''; btn.textContent = old; }, 4000);
    return false;
  }

  async function copy(text, msg) {
    try { await navigator.clipboard.writeText(text); toast(msg || 'Copié.'); }
    catch (e) {
      const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select();
      try { document.execCommand('copy'); toast(msg || 'Copié.'); } catch (e2) { toast('Copie impossible.', true); }
      t.remove();
    }
  }

  // ------------------------------------------------------------ données changées : enregistrement, affichage, événement
  // Point unique après une synchro, un import, un réglage ou une connexion (le résumé Grafit s'abonne à KladModele.surChangement).
  function changed(cause) {
    if (!S) return;
    CTX = null; BCTX = null;
    save();
    rendre();
    M.signaler(cause);
  }

  // ------------------------------------------------------------ classement : contexte (règles compilées, résultats)
  let CTX = null, BCTX = null;
  function ctx() { if (!CTX && S) CTX = KC.contexte(S, Date.now()); return CTX; }
  // Budget : contexte construit sur celui du classement (une fois par affichage).
  function budget() { if (!BCTX && S && window.KladBudget) BCTX = window.KladBudget.contexte(S, Date.now(), ctx()); return BCTX; }

  // Informations venues du verrou (sauvegarde) et de la mise à jour, pour « À vérifier » et le résumé Grafit.
  const externe = { sauvegarde: null, maj: null };
  function infoSauvegarde(v) { externe.sauvegarde = v; if (S) { renderAccueil(); M.signaler('sauvegarde'); } }
  function infoMaj(version) { if (externe.maj === version) return; externe.maj = version; if (S) { renderAccueil(); M.signaler('maj'); } }
  // → { attention, sauvegarde, maj, ctx } (lu par le rendu et par le résumé Grafit).
  function extras(now) {
    const cx = ctx();
    let rav = null, observations = 0;
    try { const B = budget(); rav = B ? window.KladBudget.suivi(B, 'perso', null).rav || null : null; } catch (e) { rav = null; }
    try { const B = budget(); observations = B && window.KladObservations ? window.KladObservations.observations(B, 'perso').faire.length : 0; } catch (e) { observations = 0; }
    return { attention: KC.attention(cx, now), sauvegarde: externe.sauvegarde, maj: externe.maj, ctx: cx, rav, budget: BCTX, observations };
  }

  // ------------------------------------------------------------ écrans et onglets (comme l'ancienne version)
  // Onglets : Budget (périmètre perso), Opérations, Commun (budget du compte commun), Plus (volet) ; depuis Plus :
  // Équilibre, Impôts, Épargne, Relevés et sauvegarde.
  const VUES = { accueil: 'view-accueil', budget: 'view-budget', commun: 'view-budget', operations: 'view-budget', operation: 'view-op', trier: 'view-trier', plus: 'view-plus',
    appartement: 'view-appart', impots: 'view-impots', epargne: 'view-epargne', crypto: 'view-crypto', donnees: 'view-data', sauvegarde: 'view-save' };
  // 1.1 : onglet Patrimoine (Impôts, Foncier, Épargne, Crypto : écrans de ecranfisc.js)
  const PATRIMOINE = ['impots', 'epargne', 'crypto'];
  const TITRES = { accueil: 'Aperçu', budget: 'Budget', commun: 'Commun', operations: 'Opérations', operation: 'Opération', trier: 'Trier', plus: 'Plus', appartement: 'Commun',
    impots: 'Patrimoine', epargne: 'Patrimoine', crypto: 'Patrimoine', donnees: 'Relevés des comptes', sauvegarde: 'Sauvegarde' };
  // Écrans « page » ouverts depuis un autre (bouton Retour de l'en-tête et retour d'Android) : écran d'où l'on vient
  // (par défaut : la liste des opérations, Plus).
  // 2.1 : Budget (Moi) et Commun (Nous) sont l'Aperçu ; leurs sous-vues (Tendance, Contrats, Trésorerie) et l'Équilibre
  // ont un Retour vers la page principale (retourPossible, retourEcran).
  const RETOUR = { operation: 'operations', trier: 'accueil', donnees: 'plus', sauvegarde: 'plus', appartement: 'commun' };
  const SV_HAUT = { perso: 'suivi', commun: 'mois' };
  const EBui = () => window.KladEcranBudget ? window.KladEcranBudget.ui : null;
  // sous-vue affichée de Budget / Commun (« suivi », « mois » : page principale de l'Aperçu)
  function svCourante() { const u = EBui(); if (!u) return SV_HAUT[scope]; const k = u.sv[scope]; return k === 'equilibre' || !k ? SV_HAUT[scope] : k; }
  const pagePrincipale = () => (vue === 'budget' || vue === 'commun') && svCourante() === SV_HAUT[scope];
  // 2.1 : l'Aperçu est l'écran du budget dès qu'un compte existe (avant : l'Accueil seul, « Connectez une banque »)
  const apercuBudget = () => !!(S && S.modele.comptes.length && budget());
  const retourPossible = () => !!RETOUR[vue] || ((vue === 'budget' || vue === 'commun') && !pagePrincipale());
  let retourDe = {};
  const pos = {};                    // position de défilement de chaque écran
  let vue = 'accueil', scope = 'perso';
  function montrer(v, opts) {
    if (!VUES[v]) v = 'accueil';
    // 2.1 : l'Aperçu est l'écran Budget (Moi) ou Commun (Nous), sur sa page principale (suivi du budget, ce mois)
    if (v === 'accueil' && apercuBudget()) {
      v = apCote === 'nous' ? 'commun' : 'budget';
      const u = EBui(); if (u) u.sv[v === 'commun' ? 'commun' : 'perso'] = SV_HAUT[v === 'commun' ? 'commun' : 'perso'];
      opts = Object.assign({ force: true }, opts || {});
    }
    const avant = vue;
    pos[avant] = window.scrollY;
    // 2.6.0 : l'écran d'où l'on vient à « Trier » est posé par trier() (le retour depuis le détail d'une carte ne le change pas)
    if (RETOUR[v] && avant !== v && v !== 'trier') retourDe[v] = avant;
    vue = v;
    if (v === 'budget') { scope = 'perso'; apCote = 'moi'; }
    else if (v === 'commun') { scope = 'commun'; apCote = 'nous'; }
    const html = document.documentElement;
    html.classList.toggle('ops-mode', v === 'operations');
    html.classList.toggle('tri-mode', v === 'trier');
    annulerGeste();
    if (v !== 'operations') html.classList.remove('q-open');
    for (const id of new Set(Object.values(VUES))) $(id).hidden = id !== VUES[v];
    document.querySelectorAll('[data-scope]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.scope === scope)));
    const el = $(VUES[v]);
    if (avant !== v) { el.classList.remove('v-in'); void el.offsetWidth; el.classList.add('v-in'); }
    if (opts && opts.rendre !== false) { if (avant !== v || (opts && opts.force)) rendre(); }
    chrome();
    if (avant !== v) requestAnimationFrame(() => window.scrollTo(0, (opts && opts.haut) ? 0 : pos[v] || 0));
  }
  // En-tête : titre, ligne du dessus (période), pastille de synchro, recherche (opérations), thème.
  function chrome() {
    // 2.0 : Budget, Commun et Équilibre s'ouvrent depuis l'Aperçu (plus d'onglet à eux)
    const tb = RETOUR[vue] === 'plus' ? 'plus' : vue === 'operation' ? (retourDe.operation === 'trier' ? 'trier' : 'operations') : vue === 'appartement' || vue === 'budget' || vue === 'commun' ? 'accueil' : PATRIMOINE.indexOf(vue) >= 0 ? 'patrimoine' : vue;
    $('ah-back').hidden = !retourPossible();
    document.querySelectorAll('#app-tb [data-tab]').forEach(b => { if (b.dataset.tab === tb) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    $('ah-title').textContent = (vue === 'budget' || vue === 'commun') ? ({ tendance: 'Tendance', contrats: 'Contrats', tresorerie: 'Trésorerie' }[svCourante()] || 'Aperçu') : TITRES[vue] || 'Accueil';
    let e = '';
    if (S && vue === 'accueil') {
      try { const B = budget(); e = B ? window.KladVuesAccueil.surTitre(window.KladBudget.suivi(B, 'perso', null)) : ''; } catch (x) { e = ''; }
    } else if (S && (vue === 'budget' || vue === 'commun')) {
      try { const B = budget(); const per = B && window.KladBudget.periode(B, scope, window.KladEcranBudget ? window.KladEcranBudget.ui.nav : null);
        if (per) e = per.cyc ? 'Cycle du ' + U.jjmm(per.cyc.start) + ' au ' + U.jjmm(per.cyc.end) : U.mLabel(per.pm0);
        if (per && per.past) e += ' · terminé'; } catch (x) { e = ''; }
    } else if (S && vue === 'operations') {
      e = (perOps.k === 'tout' ? 'Toutes' : bornesOps().libelle) + ' · ' + ({ perso: 'Perso', commun: 'Commun', tout: 'Perso et commun' }[perimOps]);
    } else if (S && vue === 'trier' && tri) {
      const n = tri.nc ? fileTri().length : compteursAV()[tri.perim];
      e = n ? n + (n > 1 ? ' opérations ' : ' opération ') + (tri.nc ? 'non classée' + (n > 1 ? 's' : '') : 'à vérifier') : tri.nc ? 'Rien à classer' : 'Rien à vérifier';
    } else if (S && vue === 'appartement') {
      e = 'Équilibre des apports';
    } else if (S && vue === 'operation') {
      const o = opCourante && trouverOp(opCourante[0], opCourante[1]);
      e = o ? F.jour(o.date) : '';
    }
    $('ah-e').textContent = e;
    renderPastille();
  }
  const AF = window.KladAffichage;
  const U = window.KladUI;
  // automatique : le téléphone a changé de thème, appli ouverte ; ou palette changée (graphiques et icône du thème redessinés)
  function redessiner() { if (!S) return; chrome(); rendus.forEach(fn => { try { fn({ theme: true }); } catch (e) { /* rendu suivant */ } }); }
  AF.surTheme = redessiner;
  $('app-tb').addEventListener('click', ev => {
    const b = ev.target.closest('[data-tab]');
    if (!b || !S) return;
    const k = b.dataset.tab;
    if (k === 'plus') { montrer('plus', { force: true, haut: true }); return; }
    if (k === 'trier') {                                           // 2.0 : bouton central
      // déjà ouvert avec une carte à vérifier : haut de page ; file finie ou « non classées » seulement : toute la file
      if (vue === 'trier' && tri && !tri.nc && tri.tete) window.scrollTo({ top: 0, behavior: 'auto' }); else trier('av', 'tout');
      return;
    }
    if (k === 'patrimoine') {
      if (PATRIMOINE.indexOf(vue) >= 0) { window.scrollTo({ top: 0, behavior: 'auto' }); return; }
      montrer(window.KladEcranFisc ? window.KladEcranFisc.vuePatrimoine() : 'impots', { force: true, haut: true }); return;
    }
    if (k === vue || (k === 'accueil' && pagePrincipale())) { window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); return; }
    if (k === 'operations') { opsFin = 0; montrer('operations', { rendre: false }); renderOps(true); return; }
    montrer(k, { force: true });
  });
  // Retour (écran ouvert depuis un autre) : vers l'écran d'où l'on vient.
  function retourEcran() {
    // 2.1 : sous-vue de Budget / Commun → page principale de l'Aperçu
    if ((vue === 'budget' || vue === 'commun') && !pagePrincipale()) { const u = EBui(); if (u) u.sv[scope] = SV_HAUT[scope]; montrer(vue, { force: true, haut: true }); return; }
    if (vue === 'appartement') { const u = EBui(); if (u) u.sv.commun = 'mois'; montrer('commun', { force: true, haut: true }); return; }
    // 2.4.1 : retour à l'opération d'où l'on a ouvert l'opération liée
    if (vue === 'operation' && opPile.length) {
      const p = opPile.pop();
      if (trouverOp(p[0], p[1])) { opCourante = p; renderDetail(); window.scrollTo(0, 0); return; }
      opPile = [];
    }
    montrer(retourDe[vue] || RETOUR[vue] || 'accueil', { force: vue === 'operation' });
  }
  $('ah-back').addEventListener('click', retourEcran);

  // ------------------------------------------------------------ période d'analyse (tendance et opérations)
  // Comme l'ancienne version : du mois de début au mois de fin (12 derniers mois complets au départ), gardée sur ce téléphone.
  let perMemo = null;
  function dernierMoisComplet() {
    let d = '';
    for (const c of S.modele.comptes) {
      if (c.masque || (c.role !== 'courant' && c.role !== 'commun')) continue;
      let max = ''; for (const o of S.ops[c.id] || []) if (o.date > max) max = o.date;
      if (max && (!d || max < d)) d = max;
    }
    const auj = M.jourLocal(Date.now());
    d = d || auj;
    const [y, m, dd] = d.split('-').map(Number), fin = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return dd >= fin - 1 ? d.slice(0, 7) : window.KladBudget.shift(d.slice(0, 7), -1);
  }
  function periode() {
    if (perMemo) return perMemo;
    let p = null;
    p = U.pref('periode');
    const to = dernierMoisComplet();
    // 1.2.0 : période personnalisée au jour près { n: 'perso', du, au } (dernier choix gardé sur ce téléphone)
    if (p && p.n === 'perso') {
      if (M.dateValide(p.du) && M.dateValide(p.au)) {
        const du = p.du <= p.au ? p.du : p.au, au = p.du <= p.au ? p.au : p.du;
        return (perMemo = { n: 'perso', du, au, from: du.slice(0, 7), to: au.slice(0, 7) });
      }
      p = null;
    }
    if (!p || !/^\d{4}-\d{2}$/.test(p.from || '') || !/^\d{4}-\d{2}$/.test(p.to || '')) p = { from: window.KladBudget.shift(to, -11), to, n: 12 };
    if (p.n && p.n !== 'tout') { p.to = to; p.from = window.KladBudget.shift(to, -(p.n - 1)); }
    // bornes au jour : du premier jour du premier mois au dernier jour du dernier mois
    p = Object.assign({}, p, { du: p.from + '-01', au: window.KladBudget.finMois(p.to) });
    return (perMemo = p);
  }
  function choisirPeriode(p) {
    perMemo = null;
    U.pref('periode', p);
  }

  // ------------------------------------------------------------ volets (sections rangées, posées dans la feuille du bas)
  const pile = [];
  const preparer = {};          // id de section → fonction appelée avant affichage (et à chaque rendu)
  const fermetures = [];        // appelées quand le volet est refermé (et au verrouillage) : brouillons vidés
  let voletT = null;
  function ouvrirVolet(id, opts) {
    const sec = $(id);
    if (!sec) return;
    clearTimeout(voletT);
    if (!(opts && opts.empiler)) while (pile.length) $('rangement').appendChild($(pile.pop()));
    else if (pile.length) $('rangement').appendChild($(pile[pile.length - 1]));
    pile.push(id);
    if (preparer[id]) preparer[id](opts || {});
    $('voletCorps').appendChild(sec);
    $('voletTitre').textContent = (opts && opts.titre) || sec.dataset.titre || '';
    document.querySelector('#volet [data-retour]').hidden = pile.length < 2;
    const v = $('volet');
    const deja = !v.hidden;
    v.hidden = false;
    document.documentElement.classList.add('volet-ouvert');
    document.querySelector('#volet .sh-body').scrollTop = 0;
    if (!deja) requestAnimationFrame(() => requestAnimationFrame(() => { v.querySelector('.sheet-scrim').classList.add('on'); v.querySelector('.sheet').classList.add('on'); }));
  }
  function fermerVolet(vite) {
    // 2.6.0 : volet « Classer » ouvert depuis une carte de « Trier » et refermé : la pile est remise à jour
    if (cls && cls.tri) { cls.tri = null; if (tri) tri.retenue = false; if (S && vue === 'trier') renderTri(); }
    const v = $('volet');
    v.querySelector('.sheet-scrim').classList.remove('on'); v.querySelector('.sheet').classList.remove('on');
    const fin = () => { while (pile.length) $('rangement').appendChild($(pile.pop())); v.hidden = true; document.documentElement.classList.remove('volet-ouvert'); $('voletTitre').textContent = ''; fermetures.forEach(fn => fn()); };
    clearTimeout(voletT);
    if (vite || v.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) fin(); else voletT = setTimeout(fin, 240);
  }
  function retourVolet() {
    $('rangement').appendChild($(pile.pop()));
    if (!pile.length) { fermerVolet(true); return; }
    const id = pile[pile.length - 1];
    if (preparer[id]) preparer[id]({});
    $('voletCorps').appendChild($(id));
    $('voletTitre').textContent = $(id).dataset.titre || '';
    document.querySelector('#volet [data-retour]').hidden = pile.length < 2;
  }
  $('volet').addEventListener('click', ev => {
    if (ev.target.closest('[data-fermer]')) fermerVolet();
    else if (ev.target.closest('[data-retour]')) retourVolet();
  });
  // glisser la poignée ou l'en-tête vers le bas pour fermer
  (function () {
    const sh = document.querySelector('#volet .sheet');
    let y0 = null, dy = 0;
    sh.addEventListener('touchstart', e => { if (!e.target.closest('.sh-grip') && !e.target.closest('.sh-head')) return; y0 = e.touches[0].clientY; dy = 0; sh.classList.add('drag'); }, { passive: true });
    sh.addEventListener('touchmove', e => { if (y0 === null) return; dy = Math.max(0, e.touches[0].clientY - y0); sh.style.transform = 'translateY(' + dy + 'px)'; }, { passive: true });
    sh.addEventListener('touchend', () => { if (y0 === null) return; y0 = null; sh.classList.remove('drag'); sh.style.transform = ''; if (dy > 90) fermerVolet(); });
  })();
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !$('volet').hidden && $('modal').hidden) fermerVolet(); });
  // Champs de montant : un calcul (« 29,99+64 », « =566,19/3 ») est remplacé par son résultat avant tout autre traitement ;
  // la formule revient à la prise du champ, comme dans l'ancienne version.
  const champMontant = el => el && el.matches && el.matches('input[inputmode="decimal"]');
  document.addEventListener('change', ev => {
    const i = ev.target;
    if (!champMontant(i)) return;
    const brut = i.value.trim();
    if (!brut || !U.estCalcul(brut)) { delete i.dataset.formule; return; }
    const v = U.calcul(brut);
    if (v === null) { toast('Calcul non reconnu : « ' + brut + ' »', true); i.value = ''; delete i.dataset.formule; return; }
    i.dataset.formule = brut.startsWith('=') ? brut : '=' + brut;
    i.value = String(v).replace('.', ',');
  }, true);
  document.addEventListener('focusin', ev => {
    const i = ev.target;
    if (!champMontant(i)) return;
    if (i.dataset.formule) i.value = i.dataset.formule;
    if (!i.title) i.title = 'Calcul possible : 29,99+64 ou 566,19/3';
  });
  document.addEventListener('focusout', ev => {
    const i = ev.target;
    if (champMontant(i) && i.dataset.formule && i.value === i.dataset.formule) i.value = String(U.calcul(i.value)).replace('.', ',');
  });
  document.addEventListener('click', ev => {
    const v = ev.target.closest('[data-volet]');
    if (v && S) { ouvrirVolet(v.dataset.volet, { empiler: !!v.closest('#volet') && v.dataset.empiler === '1' }); return; }
    const vv = ev.target.closest('[data-vue]');
    if (vv && S) { fermerVolet(true); montrer(vv.dataset.vue, { force: true, haut: true }); }
  });
  // Bouton retour d'Android : ferme le volet, sinon revient au Budget, sinon met l'appli en arrière-plan.
  const AppP = isNative ? plugin('App') : null;
  if (AppP && AppP.addListener) {
    AppP.addListener('backButton', () => {
      if (!$('modal').hidden) return;
      if (!$('volet').hidden) { if (pile.length > 1) retourVolet(); else fermerVolet(); return; }
      if (S && RETOUR[vue]) { retourEcran(); return; }
      if (S && vue !== 'accueil') { montrer('accueil', { force: true }); return; }
      if (AppP.minimizeApp) AppP.minimizeApp();
    });
  }

  // ------------------------------------------------------------ Plus (page, 0.10.3) : Verrouiller en tête, puis 6 groupes
  // Comptes et banques · Données · Modules · Extras · Réglages · Aide et à propos. Synchroniser (pastille, Accueil),
  // le thème (Réglages › Apparence) et les observations (Accueil, Budget) n'y sont plus.
  function renderPlus() {
    // 2.2 : l'état d'une entrée reste visible (etat) ; sa description passe en info (ⓘ du groupe)
    const it = (ic, t, s2, attr, etat) => '<button type="button" class="sh-li" ' + attr + '><span class="ic" aria-hidden="true">' + ic + '</span><span>' + esc(t) + (etat ? '<small class="vis">' + esc(etat) + '</small>' : '') + (s2 ? '<small>' + esc(s2) + '</small>' : '') + '</span><span class="r" aria-hidden="true">›</span></button>';
    const grp = (t, corps) => '<section class="pl-grp" aria-label="' + esc(t) + '"><h2 class="sh-lab">' + esc(t) + '</h2><div class="sh-list">' + corps + '</div></section>';
    const n = Object.keys(S.modele.connexions).length, c = S.modele.comptes.length;
    const t = AF.theme(), p = AF.palette ? AF.palette() : 'klad';
    $('plusCorps').innerHTML =
      '<button type="button" id="btnLock" class="btn pl-lock"><span aria-hidden="true">🔒</span> Verrouiller maintenant</button>' +
      grp('Comptes et banques',
        it('🏦', 'Banques et accès', '', 'data-volet="secBanques"', n ? n + ' banque' + (n > 1 ? 's' : '') + ' connectée' + (n > 1 ? 's' : '') : 'Aucune banque connectée') +
        it('💳', 'Comptes', '', 'data-volet="secComptes"', c ? c + ' compte' + (c > 1 ? 's' : '') : 'Aucun compte') +
        it('🧾', 'Relevés des comptes', 'État de chaque compte, relevé manuel', 'data-vue="donnees"')) +
      grp('Données',
        it('💾', 'Sauvegarde', 'Export chiffré, restauration', 'data-vue="sauvegarde"') +
        it('📥', 'Importer', 'Relevé d\'un compte, reprise et complément, avec aperçu', 'data-volet="secImporter"') +
        it('🧮', 'Contrôle', 'Relevé pour comparer avec l\'ancienne version', 'data-volet="secControle"')) +
      grp('Modules',
        it('🧩', 'Lien Grafit', window.KladLienGrafit && window.KladLienGrafit.etiquette ? '' : 'Résumé pour Grafit', 'data-volet="secModules"', window.KladLienGrafit && window.KladLienGrafit.etiquette ? window.KladLienGrafit.etiquette() : '')) +
      grp('Extras',
        it('✨', 'Mail et Claude', window.KladExtras && window.KladExtras.resume ? '' : 'Mail, Claude', 'data-volet="secExtras"', window.KladExtras && window.KladExtras.resume ? window.KladExtras.resume(S) : '')) +
      grp('Réglages',
        it('🎨', 'Apparence', 'thème, palette, mode démo', 'data-volet="secAffichage"', 'Thème ' + ({ auto: 'automatique', clair: 'clair', sombre: 'sombre' }[t]) + ' · palette ' + (p === 'grafit' ? 'Grafit' : 'Klad')) +
        it('🔒', 'Verrou', 'Code, empreinte, effacement', 'data-volet="secVerrou"') +
        it('🗂️', 'Classement', 'Catégories, règles', 'data-volet="secClassement"') +
        it('📐', 'Budget', 'Cycle, salaire, reste à vivre affiché, personnes du commun, compte secondaire', 'data-volet="secReglBudget"') +
        it('🧰', 'Complément', 'Motifs, mots-clés, taxe foncière, livret, PEE, carburant, éditeur avancé', 'data-volet="secReglages"')) +
      grp('Aide et à propos',
        it('ℹ️', 'À propos', 'notes de version, mise à jour', 'data-volet="secMaj"', 'Version ' + (CFG.version || 'dev') + (CFG.date ? ' du ' + CFG.date.split('-').reverse().join('/') : '')) +
        it('📜', 'Journal', 'Anonyme, à copier pour un diagnostic', 'data-volet="secLog"') +
        it('📏', 'Diagnostic d\'affichage', 'Mesures de l\'écran copiées, sans donnée personnelle', 'data-plus="diagaff"'));
  }
  // Réglages › Budget, Réglages › Complément et Données › Importer : reglages.js (1.0).

  // Tableaux trop larges sur téléphone : chaque ligne devient une carte, l'intitulé de colonne est recopié dans chaque
  // case (comme l'ancienne version).
  function cartesTableaux() {
    const etroit = matchMedia('(max-width:620px)').matches;
    document.querySelectorAll('#appli .tablewrap > table').forEach(t => {
      if (t.classList.contains('budget') || t.classList.contains('marges') || t.classList.contains('txv2')) return;
      if (!etroit) { t.classList.remove('mcards'); return; }
      if (t.offsetParent === null) return;
      const w = t.parentElement;
      if (!t.classList.contains('mcards') && w.scrollWidth <= w.clientWidth + 2) return;
      t.classList.add('mcards');
      const hs = [], hr = t.querySelector('thead tr');
      if (hr) for (const th of hr.children) for (let k = 0; k < (th.colSpan || 1); k++) hs.push(th.textContent.trim());
      t.querySelectorAll('tbody tr, tfoot tr').forEach(tr => { let i = 0; for (const td of tr.children) { if (td.dataset.l === undefined && hs[i] !== undefined) td.dataset.l = hs[i]; i += td.colSpan || 1; } });
    });
  }
  let ctT;
  const cartesBientot = () => { clearTimeout(ctT); ctT = setTimeout(cartesTableaux, 60); };
  new MutationObserver(cartesBientot).observe($('appli'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  addEventListener('resize', cartesBientot);

  // ------------------------------------------------------------ rendu
  const rendus = [];            // fonctions de rendu ajoutées par les autres fichiers (écrans)
  // Badge de l'onglet Opérations (1.2.0) : le total « à vérifier » (pastille « Tout » du haut de la liste) : non vues,
  // non classées des 3 derniers mois et prélèvements à rapprocher, chacune comptée une fois. Avant : non vues seules.
  let avMemo = null;
  function compteursAV() {
    if (!avMemo) { try { avMemo = Vu.compteursAVerifier(S, ctx()); } catch (e) { avMemo = { perso: 0, commun: 0, tout: 0 }; } }
    return avMemo;
  }
  function renderBadge() { avMemo = null; afficherBadge(); }
  function afficherBadge() {
    // 1.1 : six onglets ; onglet étroit (petit écran, texte agrandi) : « 9+ » pour ne toucher ni l'icône voisine ni le libellé
    const n = compteursAV().tout, b = $('tb-badge'), etroit = b.parentElement && b.parentElement.dataset.tab !== 'trier' && b.parentElement.offsetWidth > 0 && b.parentElement.offsetWidth < 64;
    const t = n > 99 ? (etroit ? '9+' : '99+') : n > 9 && etroit ? '9+' : String(n);
    if (b.textContent !== t && b.textContent !== '' && !b.classList.contains('point')) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
    b.classList.remove('point');
    b.hidden = !n; b.textContent = t;
    b.setAttribute('aria-label', n + ' à vérifier');
    // place insuffisante à droite de l'icône (texte très agrandi) : simple point, le nombre reste lu (aria-label)
    const bt = b.parentElement;
    if (n && bt && bt.dataset.tab !== 'trier' && bt.offsetWidth && b.offsetWidth > bt.offsetWidth / 2 - 12 + 4) { b.classList.add('point'); b.textContent = ''; }
  }
  // Haut de l'onglet Budget : grande carte, cartes des comptes, « à voir », « À vérifier ».
  function renderHaut() {
    if (!S) return;
    const now = Date.now();
    const ex = extras(now);
    U.reglerApparence(S);
    $('app-hero').innerHTML = Vu.hero(S, scope, now);
    const dettes = {}, livrets = {};
    for (const c of S.modele.comptes) if (c.role === 'carte_differee') dettes[c.id] = KC.dette(S, c, now);
    try { const B = budget(); if (B && window.KladFisc && window.KladFisc.livretCarte) Object.assign(livrets, window.KladFisc.livretCarte(B)); } catch (e) { /* estimation indisponible */ }
    let fdm = null;
    if (scope === 'commun') { try { const B = budget(); fdm = B && window.KladCommun ? window.KladCommun.finDeMois(B) : null; } catch (e) { fdm = null; } }
    $('bal-panel').innerHTML = Vu.rangee(S, scope, now, { dettes, livrets, fdm });
    const av = Vu.aVoir(S, scope, ctx());
    $('app-seen').hidden = !av; $('app-seen').innerHTML = av;
    // 0.10.1 : le haut de l'onglet Budget (grande carte, cartes des comptes, à voir, à vérifier) est passé à l'Accueil
    // 2.1 : le haut de Budget et de Commun est l'Aperçu (cadran, soldes, à vérifier) : plus de grande carte ni de cartes
    // de comptes séparées
    $('app-hero').hidden = true; $('bal-panel').hidden = true; $('app-seen').hidden = true;
    $('av-zone').hidden = true; $('av-zone').innerHTML = '';
    renderBadge();
    renderAccueilEcran(now, ex, dettes, livrets);
  }
  // Onglet Accueil : mêmes fonctions de calcul que les écrans d'origine (aucun calcul propre).
  function renderAccueilEcran(now, ex, dettes, livrets) {
    const el = $('view-accueil');
    if (!el || !window.KladVuesAccueil) return;
    let B = null, res = null, fdm = null, pl = null, R = {}, ech = [];
    try { B = budget(); } catch (e) { B = null; }
    if (B) {
      try { res = window.KladBudget.suivi(B, 'perso', null); } catch (e) { res = null; }
      try { fdm = window.KladCommun ? window.KladCommun.finDeMois(B) : null; } catch (e) { fdm = null; }
      try { pl = window.KladCommun ? window.KladCommun.plan(B) : null; } catch (e) { pl = null; }
      try { R = window.KladCommun ? window.KladCommun.reglages(B) : {}; } catch (e) { R = {}; }
      try { ech = window.KladBudget.echeances(B, 31); } catch (e) { ech = []; }
    }
    const dA = { S, B, now, ext: ex, res, dettes, livrets, fdm, plan: pl, R, ech, avCommun: compteursAV().commun };
    const AP = window.KladVuesApercu;
    // 2.1 : haut (cadran, où va l'argent, à vérifier, soldes) et bas (prochains jours, verrouiller) de l'Aperçu, dans
    // Budget (Moi) et Commun (Nous) ; l'écran Accueil seul ne sert plus que sans budget (aucun compte encore)
    if (B && AP && AP.haut && apercuBudget()) {
      try { $('ap-haut').innerHTML = AP.haut(dA, scope); $('ap-bas').innerHTML = AP.bas(dA, scope); $('ap-fin').innerHTML = window.KladVuesAccueil.actions(); }
      catch (e) { $('ap-haut').innerHTML = '<p class="muted">Affichage impossible.</p>'; log('err', 'Aperçu : ' + (e.message || e)); }
      if (vue !== 'accueil') { el.innerHTML = ''; return; }
    }
    try { el.innerHTML = AP ? AP.ecran(dA, coteApercu()) : window.KladVuesAccueil.ecran(dA); }
    catch (e) { el.innerHTML = '<p class="muted">Affichage impossible.</p>'; log('err', 'Accueil : ' + (e.message || e)); }
  }
  // 2.0 : page de l'Aperçu affichée (« moi » ou « nous »), en mémoire seulement (rien en clair sur le téléphone) :
  // l'Aperçu rouvre sur « Moi » à chaque déverrouillage
  let apCote = 'moi';
  const coteApercu = () => apCote;
  function choisirCote(c) {
    apCote = c === 'nous' ? 'nous' : 'moi';
    // 2.1 : avec un budget, Moi et Nous sont les écrans Budget et Commun
    if (apercuBudget() && vue !== 'accueil') { montrer('accueil', { haut: true }); return; }
    renderAccueilEcran(Date.now(), extras(Date.now()), dettesDe(Date.now()), {});
    window.scrollTo(0, 0);
  }
  function dettesDe(now) { const d = {}; for (const c of S.modele.comptes) if (c.role === 'carte_differee') d[c.id] = KC.dette(S, c, now); return d; }
  function rendre() {
    if (!S) return;
    CTX = null; BCTX = null;
    // 2.1 : premier compte arrivé (banque connectée, reprise) pendant que l'Accueil seul est affiché : l'Aperçu devient
    // l'écran du budget
    if (vue === 'accueil' && apercuBudget()) { montrer('accueil', { haut: true }); return; }
    renderHaut();
    if (vue === 'operations') renderOps(true);
    if (vue === 'operation') renderDetail();
    if (vue === 'trier') renderTri();
    if (vue === 'plus') renderPlus();
    rendus.forEach(fn => { try { fn({}); } catch (e) { log('err', 'Affichage : ' + (e.message || e)); } });
    chrome();
    if (pile.length && preparer[pile[pile.length - 1]]) preparer[pile[pile.length - 1]]({ rendu: true });
  }
  const renderAccueil = renderHaut;

  // Haut du Budget : un appui sur une carte de compte ouvre ses opérations ; « à voir » les opérations non vues ;
  // une ligne de « À vérifier » l'écran concerné.
  const AV = { comptes: 'secComptes', banques: 'secBanques', sync: 'secSync', maj: 'secMaj', observations: 'secObs' };
  // Accueil : lignes « À vérifier », comptes, raccourcis vers les onglets, actions rapides.
  $('view-accueil').addEventListener('click', ev => clicApercu(ev));
  function clicApercu(ev) {
    if (!S) return;
    const ap = ev.target.closest('[data-apcote]');
    if (ap) { if (ap.getAttribute('aria-selected') !== 'true') choisirCote(ap.dataset.apcote); return; }
    const av = ev.target.closest('[data-av]');
    if (av) {
      const k = av.dataset.av;
      if (k === 'nonvues') versOps({ nonVues: true });
      else if (k === 'averifier') versOps({ cat: '__av', perimetre: 'tout' });      // 1.3.5 : la liste du même nombre
      else if (k === 'nonclassees' || k === 'rapprocher' || k === 'ecarts') versOps({ cat: k === 'nonclassees' ? '__nc' : k === 'ecarts' ? '__ecart' : '__rap' });
      else if (k === 'sauvegarde') montrer('sauvegarde', { force: true, haut: true });
      else if (k === 'averifier-commun') versOps({ cat: '__av', perimetre: 'commun' });      // 2.1 : à vérifier du commun (Nous)
      else if (k === 'bilan') { if (window.KladEcranBudget) window.KladEcranBudget.ui.sv.perso = 'suivi'; montrer('budget', { force: true, haut: true }); if (window.KladEcranBudget && window.KladEcranBudget.cyclePrecedent) window.KladEcranBudget.cyclePrecedent(); }
      else if (AV[k]) ouvrirVolet(AV[k]);
      return;
    }
    const c = ev.target.closest('[data-compte]');
    if (c) {
      const k = M.compte(S, c.dataset.compte);
      if (k && k.role === 'epargne' && k.source.type === 'manuel') montrer('epargne', { force: true, haut: true });
      else versOps({ compte: c.dataset.compte });
      return;
    }
    const a = ev.target.closest('[data-aller]');
    if (a) {
      const k = a.dataset.aller;
      if (k === 'rav') ouvrirVolet('secRav');
      else if (k === 'tendance' || k === 'tresorerie') {
        // 2.0 : sous-vues ouvertes depuis l'Aperçu (Budget › Tendance, Commun › Trésorerie)
        const EB = window.KladEcranBudget;
        if (EB) EB.ui.sv[k === 'tendance' ? 'perso' : 'commun'] = k;
        montrer(k === 'tendance' ? 'budget' : 'commun', { force: true, haut: true });
      } else if (k === 'equilibre') montrer('appartement', { force: true, haut: true });
      else if (k === 'budget' || k === 'commun' || k === 'contrats-perso' || k === 'contrats-commun') {
        // sous-vue : Budget › Suivi, Commun › Ce mois, Budget › Contrats, Commun › Trésorerie (contrats du commun)
        const EB = window.KladEcranBudget, perso = k === 'budget' || k === 'contrats-perso';
        if (EB) EB.ui.sv[perso ? 'perso' : 'commun'] = k === 'budget' ? 'suivi' : k === 'commun' ? 'mois' : perso ? 'contrats' : 'tresorerie';
        montrer(perso ? 'budget' : 'commun', { force: true, haut: true });
      }
      return;
    }
    const act = ev.target.closest('[data-act]');
    if (!act) return;
    if (act.dataset.act === 'sync') synchro('manuel');
    else if (act.dataset.act === 'trier') trier('av', 'tout');
    else if (act.dataset.act === 'sauvegarde') montrer('sauvegarde', { force: true, haut: true });
  }
  // 2.0 : glisser horizontalement sur l'Aperçu : Moi ⇄ Nous ; 2.1 : sur la page principale de Budget / Commun aussi
  for (const el of [$('view-accueil'), $('view-budget')]) {
    let x0 = null, y0 = 0, t0 = 0;
    el.addEventListener('touchstart', e => { const t = e.touches[0]; if (e.target.closest('input, select, textarea, .ap-days, .tablewrap, #an-zone, .txr') || (el.id === 'view-budget' && !pagePrincipale())) { x0 = null; return; } x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); }, { passive: true });
    el.addEventListener('touchend', e => {
      if (x0 == null || !S) return;
      const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
      x0 = null;
      if (Math.abs(dx) < 60 || Math.abs(dy) > Math.abs(dx) * 0.6 || Date.now() - t0 > 800) return;
      const c = coteApercu();
      if (dx < 0 && c === 'moi') choisirCote('nous'); else if (dx > 0 && c === 'nous') choisirCote('moi');
    }, { passive: true });
  }
  preparer.secRav = () => {
    let rav = null;
    try {
      const B = budget(), res = B ? window.KladBudget.suivi(B, 'perso', null) : null;
      rav = res ? res.rav : null;
    } catch (e) { rav = null; }
    $('ravCorps').innerHTML = window.KladVuesBudget ? window.KladVuesBudget.detailRav(rav, window.KladBudget.baseRav(S)) : '';
  };
  // Base du reste à vivre (0.10.7) : interrupteur de l'Accueil, du détail et du Budget ; réglage du budget (Réglages ›
  // Budget), suivi par le résumé Grafit.
  document.addEventListener('click', ev => {
    const b = ev.target.closest && ev.target.closest('[data-ravbase]');
    if (!b || !S || b.disabled || !window.KladBudget) return;
    ev.stopPropagation();
    if (window.KladBudget.baseRav(S) === b.dataset.ravbase) return;
    window.KladBudget.choisirBaseRav(S, b.dataset.ravbase);
    log('info', 'Reste à vivre : base « ' + window.KladBudget.BASES_RAV[window.KladBudget.baseRav(S)] + ' ».');
    changed('budget');
    if ($('secRav').closest('#volet')) preparer.secRav();
    if ($('reglBudgetCorps').closest('#volet')) preparer.secReglBudget();
  }, true);
  function versOps(f) {
    f = Object.assign({}, f || {});
    perimOps = f.perimetre || 'tout';            // depuis l'Accueil : les compteurs portent sur perso et commun
    delete f.perimetre;
    Object.assign(filtre, { compte: '', cat: '', nonVues: false }, f);
    perOps.k = 'tout';                // depuis l'accueil : toutes les opérations (les compteurs portent sur tout)
    $('q').value = f.q || '';
    opsFin = 0;
    montrer('operations', { rendre: false, haut: true });
    renderOps(true);
  }
  $('view-budget').addEventListener('click', ev => {
    if (ev.target.closest('#ap-haut, #ap-bas, #ap-fin, [data-av="bilan"], #budget-main [data-aller]')) { clicApercu(ev); return; }      // 2.1 : l'Aperçu
    if (ev.target.closest('#app-seen')) { ev.preventDefault(); versOps({ nonVues: true }); return; }
    const av = ev.target.closest('[data-av]');
    if (av) {
      const k = av.dataset.av;
      if (k === 'nonclassees' || k === 'rapprocher' || k === 'ecarts') versOps({ cat: k === 'nonclassees' ? '__nc' : k === 'ecarts' ? '__ecart' : '__rap' });
      else if (k === 'sauvegarde') montrer('sauvegarde', { force: true, haut: true });
      else if (AV[k]) ouvrirVolet(AV[k]);
      return;
    }
    const b = ev.target.closest('#bal-panel [data-compte]');
    if (!b) return;
    // livret saisi à la main : son solde et son taux se règlent dans Épargne (comme le ✎ de l'ancienne version)
    const c = M.compte(S, b.dataset.compte);
    if (c && c.role === 'epargne' && c.source.type === 'manuel') montrer('epargne', { force: true, haut: true });
    else versOps({ compte: b.dataset.compte });
  });

  // ------------------------------------------------------------ opérations (liste par jour, recherche, filtres)
  const filtre = { compte: '', q: '', cat: '', nonVues: false, ordre: 'date' };   // ordre (0.10.8) : gardé pour la session
  // Périmètre de la liste (Perso · Commun · Tout), toujours visible ; le dernier choix est gardé sur ce téléphone.
  let perimOps = ['perso', 'commun', 'tout'].indexOf(U.pref('opsPerimetre')) >= 0 ? U.pref('opsPerimetre') : 'perso';
  let opsListe = [], opsFin = 0;
  // Période des opérations : gardée tant que l'appli reste ouverte (« Toute période » au démarrage).
  const perOps = { k: 'tout', du: '', au: '' };
  const bornesOps = () => Vu.bornesPeriode(perOps.k, M.jourLocal(Date.now()), budget(), perimOps === 'commun' ? 'commun' : 'perso', perOps.du, perOps.au);
  // 1.3.0 : statut de chaque mouvement du compte commun (prévu, écart, imprévu), une fois par contexte du budget.
  function statutsCommun() {
    try {
      const B = budget();
      const M0 = B && window.KladCommun && window.KladCommun.statuts ? window.KladCommun.statuts(B) : null;
      // 1.3.4 : prélèvements perso après la fin d'un contrat : même pastille « non prévu »
      if (!B || !B.np || !B.np.size) return M0;
      const out = new Map(M0 || []);
      for (const [id, c] of B.np) if (!out.has(id)) out.set(id, { statut: 'imprevu', quoi: 'prélevé après la fin du contrat ' + c.label + ' (fin le ' + c.fin.slice(8, 10) + '/' + c.fin.slice(5, 7) + ')', ecart: null, sorte: 'apresfin' });
      return out;
    } catch (e) { return null; }
  }
  // Compteurs de l'écran Opérations : pastilles du périmètre (Perso · Commun · Tout), filtres (Non vues, Non classées,
  // Internes, Imprévus, Écarts) et « Trier une à une (N) ». 2.0.1 : recalculés aussi seuls, sans reconstruire la liste
  // (opération marquée vue d'un glissement ou depuis son détail : tous les nombres changent tout de suite).
  function compteursListe() {
    const cx = ctx();
    avMemo = null;
    $('ops-scope').innerHTML = Vu.perimetre(perimOps, compteursAV());
    afficherBadge();
    const base = Object.assign({}, filtre, { cat: '', nonVues: false });
    const unseen = Vu.filtrer(S, Object.assign({}, base, { nonVues: true }), cx).length;
    const nc = Vu.filtrer(S, Object.assign({}, base, { cat: '__nc' }), cx).length;
    const int = Vu.filtrer(S, Object.assign({}, base, { cat: '__int' }), cx).length;
    // 1.3.0 : imprévus et écarts du compte commun (périmètres Commun et Tout)
    const imp = perimOps !== 'perso' ? Vu.filtrer(S, Object.assign({}, base, { cat: '__imp' }), cx).length : null;
    const eca = perimOps !== 'perso' ? Vu.filtrer(S, Object.assign({}, base, { cat: '__eca' }), cx).length : null;
    $('app-chips').innerHTML = Vu.filtres(S, filtre, cx, { unseen, nc, int, imp, eca, visiblesNonVues: opsListe.some(o => !KC.vue(S, o)) });
    // « Trier une à une » : avec le filtre Non vues, Non classées ou « À vérifier » ; 2.6.0 : le nombre est celui des
    // cartes de l'écran « Trier » (tout le périmètre à vérifier, ou les non classées seulement) ; sans objet sur un seul
    // compte ou une recherche, que cet écran ne suit pas
    const nTri = opsListe.length && !filtre.compte && !filtre.q && (filtre.nonVues || filtre.cat === '__nc' || filtre.cat === '__av') ? fileTri(perimOps, filtre.cat === '__nc').length : 0;
    $('ops-tri').hidden = !nTri;
    $('ops-tri').innerHTML = nTri ? '<button type="button" class="btn primary" data-tri="1">' + (filtre.cat === '__nc' ? 'Classer une à une' : 'Trier une à une') + ' (' + nTri + ')</button>' : '';
  }
  function renderOps(reset) {
    if (!S) return;
    if (reset) {
      const cx = ctx();
      filtre.q = $('q').value.trim(); filtre.scope = perimOps;
      if (filtre.compte && !M.compte(S, filtre.compte)) filtre.compte = '';
      if (filtre.cat && filtre.cat[0] !== '_' && !cx.C.categories[filtre.cat]) filtre.cat = '';
      const bp = bornesOps();
      filtre.du = bp.du; filtre.au = bp.au; filtre.per = perOps.k;
      filtre.statuts = statutsCommun();
      opsListe = Vu.ordonner(Vu.filtrer(S, filtre, cx), filtre.ordre, cx);
      opsFin = 0;
      compteursListe();
      $('ops-perso').hidden = perOps.k !== 'perso';
      if (perOps.k === 'perso') { $('opsDu').value = perOps.du; $('opsAu').value = perOps.au; }
      $('ops-pastille').hidden = perOps.k === 'tout';
      $('ops-pastille').innerHTML = perOps.k === 'tout' ? '' : '<span class="per-pill"><span>' + Vu.esc(bp.libelle) + '</span><button type="button" data-per-effacer aria-label="Effacer la période">×</button></span>';
      const T = Vu.totaux(opsListe);
      $('ops-tot').hidden = !opsListe.length;
      $('ops-tot').innerHTML = opsListe.length ? '<span>' + T.n + ' opération' + (T.n > 1 ? 's' : '') + '</span><span>Débit <b class="num">' + Vu.esc(F.montant(T.debit)) +
        '</b></span><span>Crédit <b class="num">' + Vu.esc(F.montant(T.credit)) + '</b></span>' : '';
      $('tx').innerHTML = opsListe.length ? '' : '<div class="muted tx-vide">' +
        (filtre.cat === '__av' ? '✓ Rien à vérifier.' : filtre.nonVues ? '✓ Toutes les opérations de la période ont été vues.' : filtre.q || filtre.cat || filtre.compte || perOps.k !== 'tout' ? 'Aucune opération ne correspond.' : 'Aucune opération pour l\'instant.') + '</div>';
      $('tx-suite').innerHTML = '';
      if (opsListe.length) plus(30);
      chrome();
      return;
    }
    plus(30);
  }
  function plus(nbJours) {
    if (opsFin >= opsListe.length) return;
    let ratt = null;
    try { ratt = window.KladBudget && budget() ? window.KladBudget.rattachements(budget()) : null; } catch (e) { ratt = null; }
    const statuts = filtre.statuts || null;
    const r = Vu.ordreParJour(filtre.ordre) ? Vu.tranche(S, opsListe, opsFin, nbJours, { annee: new Date().getFullYear(), ctx: ctx(), ratt, statuts })
      : Vu.trancheSansJours(S, opsListe, opsFin, nbJours * 2, { ctx: ctx(), ratt, statuts });
    $('tx').insertAdjacentHTML('beforeend', r.html);
    opsFin = r.fin;
    $('tx-suite').innerHTML = opsFin < opsListe.length ? '<div class="row center"><button type="button" class="btn" data-suite>Afficher plus</button></div>' : '';
  }
  $('tx-suite').addEventListener('click', ev => { if (ev.target.closest('[data-suite]')) renderOps(false); });
  $('tx').addEventListener('click', ev => {
    if (Date.now() - finGeste < 400) return;
    const tr = ev.target.closest('div.txr[data-op]');
    if (!tr) return;
    if (ev.target.closest('[data-classer]')) ouvrirClasser(tr.dataset.c, tr.dataset.op);
    else ouvrirOp(tr.dataset.c, tr.dataset.op);
  });
  // clavier (ou contacteur) : Entrée ou Espace sur une ligne ouvre son détail
  $('tx').addEventListener('keydown', ev => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const tr = ev.target.closest('div.txr[data-op]');
    if (!tr || ev.target !== tr) return;
    ev.preventDefault();
    ouvrirOp(tr.dataset.c, tr.dataset.op);
  });
  $('ops-scope').addEventListener('click', ev => {
    const b = ev.target.closest('[data-perimetre]');
    if (!b) return;
    // 1.2.0 : un choix avec une pastille ouvre la liste de ce périmètre filtrée sur « À vérifier », toute période ;
    // « Toutes » (ou « À vérifier ») retire le filtre.
    const av = +b.dataset.avN > 0;
    if (b.dataset.perimetre === perimOps && (!av || filtre.cat === '__av')) return;
    perimOps = b.dataset.perimetre;
    U.pref('opsPerimetre', perimOps);
    if (filtre.compte) filtre.compte = '';
    if (av) { filtre.cat = '__av'; filtre.nonVues = false; perOps.k = 'tout'; }
    else if (filtre.cat === '__av') filtre.cat = '';
    if (perimOps === 'perso' && (filtre.cat === '__imp' || filtre.cat === '__eca')) filtre.cat = '';
    opsFin = 0; renderOps(true);
  });
  $('ops-tri').addEventListener('click', ev => { if (ev.target.closest('[data-tri]')) trier(filtre.cat === '__nc' ? 'nc' : 'av', perimOps); });
  $('app-chips').addEventListener('click', ev => {
    const b = ev.target.closest('[data-f]');
    if (!b) return;
    const f = b.dataset.f;
    if (f === 'toutes') { filtre.nonVues = false; filtre.cat = ''; filtre.compte = ''; }
    else if (f === 'nonVues') filtre.nonVues = !filtre.nonVues;
    else if (f === 'nc') filtre.cat = filtre.cat === '__nc' ? '' : '__nc';
    else if (f === 'rap') filtre.cat = '';
    else if (f === 'int') filtre.cat = filtre.cat === '__int' ? '' : '__int';
    else if (f === 'imp' || f === 'eca') { const c = f === 'imp' ? '__imp' : '__eca'; filtre.cat = filtre.cat === c ? '' : c; filtre.nonVues = false; }
    else if (f === 'toutVu') {
      const l = opsListe.filter(o => !KC.vue(S, o));
      const avant = KC.marquer(S, l, true);
      if (!avant.length) return;
      log('info', 'Opérations vues : ' + avant.length + '.');
      changed('vu');
      toastAnnuler(avant.length + ' opération(s) marquée(s) vue(s).', () => { KC.annulerVues(avant); changed('vu'); });
      return;
    }
    opsFin = 0; renderOps(true);
  });
  $('app-chips').addEventListener('change', ev => {
    if (ev.target.id === 'opsCat') filtre.cat = ev.target.value;
    else if (ev.target.id === 'opsCompte') filtre.compte = ev.target.value;
    else if (ev.target.id === 'opsPer') perOps.k = ev.target.value;
    else if (ev.target.id === 'opsOrdre') filtre.ordre = ev.target.value;
    else return;
    opsFin = 0; renderOps(true);
  });
  // Période personnalisée (sélecteur de dates du téléphone) et pastille de la période (croix : toute période).
  $('ops-perso').addEventListener('change', () => { perOps.du = $('opsDu').value; perOps.au = $('opsAu').value; opsFin = 0; renderOps(true); });
  $('ops-pastille').addEventListener('click', ev => {
    if (!ev.target.closest('[data-per-effacer]')) return;
    perOps.k = 'tout'; perOps.du = ''; perOps.au = '';
    opsFin = 0; renderOps(true);
  });
  // En défilant : la suite de la liste est ajoutée par petites tranches, une par image, tant qu'il reste moins de
  // 2 500 px d'avance (tâches courtes, 0.10.6) ; les jours hors écran ne sont pas dessinés (content-visibility).
  let remplissage = false;
  const reste = () => document.documentElement.scrollHeight - (window.scrollY + window.innerHeight);
  function remplir() {
    remplissage = false;
    if (vue !== 'operations' || opsFin >= opsListe.length || reste() > 2500) return;
    plus(8);
    remplissage = true;
    requestAnimationFrame(remplir);
  }
  window.addEventListener('scroll', () => {
    if (!remplissage && vue === 'operations' && opsFin < opsListe.length && reste() < 2500) { remplissage = true; requestAnimationFrame(remplir); }
  }, { passive: true });
  let qT;
  $('q').addEventListener('input', () => { clearTimeout(qT); qT = setTimeout(() => { opsFin = 0; renderOps(true); }, 200); });

  // ------------------------------------------------------------ gestes sur une opération (comme l'ancienne version)
  // Glisser vers la droite : vue / non vue ; vers la gauche : volet « Classer ». Le détail de l'opération offre les
  // mêmes actions par boutons. 0.10.7 : pendant le glissement, l'action qui va se produire apparaît sous la ligne
  // (icône et mot : « Vue » ou « Non vue » à droite, « Classer » à gauche), fond plus soutenu une fois le seuil atteint,
  // retour haptique léger au seuil (si le téléphone le permet). « Réduire les animations » : la ligne ne bouge pas,
  // l'action s'affiche par-dessus, sans transition.
  let finGeste = 0;
  const ICO_GESTE = {
    vue: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5"/></svg>',
    nonvue: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/></svg>',
    classer: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7.5" cy="7.5" r="1.3" fill="currentColor"/></svg>'
  };
  // Action affichée sous la ligne : sens 'r' (vue / non vue) ou 'l' (classer).
  function actionGeste(tr, sens) {
    let el = tr.querySelector(':scope > .sw-act');
    const k = sens === 'r' ? (tr.classList.contains('unseen') ? 'vue' : 'nonvue') : 'classer';
    if (el && el.dataset.k === k) return el;
    if (!el) { el = document.createElement('div'); el.className = 'sw-act'; el.setAttribute('aria-hidden', 'true'); tr.insertBefore(el, tr.firstChild); }
    el.dataset.k = k;
    el.className = 'sw-act sw-' + k;
    el.innerHTML = '<span class="sw-in">' + ICO_GESTE[k] + '<b>' + ({ vue: 'Vue', nonvue: 'Non vue', classer: 'Classer' }[k]) + '</b></span>';
    return el;
  }
  const vibrer = () => { try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) { /* sans vibreur */ } };
  const animationsReduites = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  (function () {
    const box = $('tx');
    let G = null;
    const SEUIL = 90;
    box.addEventListener('touchstart', ev => {
      const tr = ev.target.closest('div.txr[data-op]');
      if (!tr || ev.touches.length > 1) { G = null; return; }
      G = { tr, x: ev.touches[0].clientX, y: ev.touches[0].clientY, dx: 0, lock: false, go: false };
    }, { passive: true });
    box.addEventListener('touchmove', ev => {
      if (!G) return;
      const dx = ev.touches[0].clientX - G.x, dy = ev.touches[0].clientY - G.y;
      if (!G.lock) {
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.4) { G.lock = true; G.tr.classList.toggle('was-seen', !G.tr.classList.contains('unseen')); }
        else { if (Math.abs(dy) > 12) G = null; return; }
      }
      G.dx = dx;
      const c = Math.max(-150, Math.min(150, dx)), tr = G.tr, go = Math.abs(c) >= SEUIL;
      actionGeste(tr, c >= 0 ? 'r' : 'l');
      tr.classList.add('swiping'); tr.classList.toggle('sw-r', c > 0); tr.classList.toggle('sw-l', c < 0); tr.classList.toggle('sw-go', go);
      tr.classList.toggle('sw-fixe', animationsReduites());
      if (go && !G.go) vibrer();
      G.go = go;
      tr.style.setProperty('--sx', (animationsReduites() ? 0 : c) + 'px');
    }, { passive: true });
    const fin = () => {
      if (!G) return;
      const { tr, dx, lock } = G;
      G = null;
      if (!lock) return;
      finGeste = Date.now();
      const nettoyer = () => { tr.classList.remove('swiping', 'sw-r', 'sw-l', 'sw-go', 'sw-back', 'sw-fixe', 'was-seen'); tr.style.removeProperty('--sx'); const a = tr.querySelector(':scope > .sw-act'); if (a) a.remove(); };
      if (animationsReduites()) nettoyer();
      else { tr.classList.add('sw-back'); tr.style.setProperty('--sx', '0px'); setTimeout(nettoyer, 220); }
      if (dx >= SEUIL) basculerVue(tr.dataset.c, tr.dataset.op);
      else if (dx <= -SEUIL) setTimeout(() => ouvrirClasser(tr.dataset.c, tr.dataset.op), animationsReduites() ? 0 : 120);
    };
    box.addEventListener('touchend', fin, { passive: true });
    box.addEventListener('touchcancel', fin, { passive: true });
  })();

  const trouverOp = (cid, id) => (S && S.ops[cid] || []).find(o => o.id === id) || null;
  function basculerVue(cid, id) {
    const o = trouverOp(cid, id);
    if (!o) return;
    const on = !KC.vue(S, o);
    const avant = KC.marquer(S, [o], on);
    const tr = document.querySelector('#tx div.txr[data-op="' + CSS.escape(id) + '"]');
    if (tr) tr.classList.toggle('unseen', !on);
    save(); M.signaler('vu'); renderHaut();
    compteursListe();            // 2.0.1 : pastilles, filtres et « Trier une à une » à jour tout de suite
    toastAnnuler(on ? 'Opération marquée vue.' : 'Opération remise en non vue.', () => { KC.annulerVues(avant); changed('vu'); });
  }

  // ------------------------------------------------------------ détail d'une opération (page avec Retour, 0.10.2)
  let opCourante = null;            // [compte, id]
  // 2.4.1 : opérations liées ouvertes l'une depuis l'autre ; Retour revient à la précédente
  let opPile = [];
  function ouvrirOp(cid, id, opts) {
    if (!trouverOp(cid, id)) return;
    if (opts && opts.lie && vue === 'operation' && opCourante) opPile.push(opCourante); else opPile = [];
    opCourante = [cid, id];
    fermerVolet(true);
    renderDetail();
    montrer('operation', { rendre: false, haut: true });
  }
  function renderDetail() {
    const o = opCourante && trouverOp(opCourante[0], opCourante[1]);
    if (!o) { $('opDetail').innerHTML = '<p class="muted">Opération introuvable.</p>'; return; }
    let B = null;
    try { B = window.KladBudget ? budget() : null; } catch (e) { B = null; }
    $('opDetail').innerHTML = Vu.detail(S, o, ctx(), B);
  }
  // depuis le détail, une action qui remet l'opération dans la liste ramène à la liste
  const versListe = () => { if (vue === 'operation') montrer(retourDe.operation || 'operations', { force: true }); };
  // 1.3.3 : champ d'un choix d'affectation (année, poste, précision) modifié alors que ce choix est le choix actuel :
  // l'affectation est mise à jour (même chemin qu'un appui sur le choix, annulable)
  $('opDetail').addEventListener('change', ev => {
    const t = ev.target;
    if (!t || ['cmAn', 'cmPour', 'cmTxt', 'cmEq'].indexOf(t.id) < 0) return;
    const c = t.closest('.cm-ch'), b = c && c.querySelector('.cm-ch-b[aria-pressed="true"]');
    if (b) b.click();
  });
  $('opDetail').addEventListener('click', ev => {
    const b = ev.target.closest('[data-a]');
    if (!b || !opCourante) return;
    if (b.dataset.a === 'vue') { basculerVue(opCourante[0], opCourante[1]); renderDetail(); }
    else if (b.dataset.a === 'retirerop') {
      // 1.3.2 : opération que la banque ne renvoie plus, retirée à la main (double) ; annulable
      const [cid, id] = opCourante, list = S.ops[cid] || [], i = list.findIndex(x => x.id === id);
      if (i < 0 || !list[i].nonRenvoyee) return;
      if (!confirmInline(b, 'Confirmer le retrait ?')) return;
      const [o] = list.splice(i, 1);
      log('info', 'Opération plus renvoyée par la banque retirée à la main.');
      changed('ops');
      versListe();
      toastAnnuler('Opération retirée.', () => { const l = S.ops[cid] || (S.ops[cid] = []); if (!l.some(x => x.id === o.id)) { l.splice(Math.min(i, l.length), 0, o); changed('ops'); } });
    }
    else if (b.dataset.a === 'classer') ouvrirClasser(opCourante[0], opCourante[1]);
    else if (b.dataset.a === 'liee') ouvrirOp(b.dataset.cid, b.dataset.id, { lie: true });
    else if (b.dataset.a === 'semblables') {
      const o = trouverOp(opCourante[0], opCourante[1]);
      if (o) versOps({ q: KC.motPropose(o.libelle) || Vu.libelleCourt(o.libelle) });
    }
    else if (b.dataset.a === 'interne') {
      const o = trouverOp(opCourante[0], opCourante[1]);
      const w = o && KC.aRapprocher(ctx(), o);
      if (!w) return;
      const snap = KC.marquerInterne(ctx(), o, w);
      log('info', 'Prélèvement de portefeuille rapproché à la main.');
      fermerVolet();
      versListe();
      const venu = filtre.cat === '__rap';
      if (venu) filtre.cat = '__int';          // elle reste sous les yeux : filtre « Internes »
      changed('classement');
      toastAnnuler('Prélèvement marqué interne (réglé par ' + w.libelle + ')' + (venu ? ' : il reste dans la liste, filtre « Internes ».' : '.'),
        () => { KC.annulerInterne(snap); if (venu && filtre.cat === '__int') filtre.cat = '__rap'; changed('classement'); });
    } else if (['rapprocher', 'rapprocherb', 'garder', 'arapprocher', 'autrement', 'pasautrement'].indexOf(b.dataset.a) >= 0) {
      rapprochement(b.dataset.a);
    } else if (b.dataset.a === 'affecter' || b.dataset.a === 'relier' || b.dataset.a === 'statutcm') {
      // 1.3.0 : affectation d'un virement ponctuel du commun, enveloppe qui paie un débit, statut choisi à la main
      const o = trouverOp(opCourante[0], opCourante[1]), KCo = window.KladCommun;
      if (!o || !KCo) return;
      let avant, msg;
      if (b.dataset.a === 'affecter') {
        const k = b.dataset.k;
        let aff = null;
        if (k === 'proposee') { const x = KCo.ponctuels(budget()).find(y => y.r.id === o.id); aff = x ? x.prop : (KCo.propositionOp ? KCo.propositionOp(budget(), o.id) : null); }
        else if (k === 'impots') aff = { k, an: $('cmAn') ? $('cmAn').value : null };
        else if (k === 'avance') aff = { k, pour: $('cmPour') ? $('cmPour').value : 'renflouement' };
        else if (k === 'echeance') { const id = $('cmEch') ? $('cmEch').value : '', e = window.KladPonctuelles.trouver(S, id); aff = { k, ech: id, type: e ? e.type : null }; }
        else if (k === 'autre') aff = { k, txt: $('cmTxt') ? $('cmTxt').value.trim() : '', eq: $('cmEq') ? $('cmEq').value : '' };
        else if (k) aff = { k };
        avant = KCo.affecter(o, aff);
        msg = aff ? 'Virement affecté : ' + KCo.texteAff(budget(), o.commun.aff) + '.' : 'Virement de nouveau à affecter.';
        log('info', 'Commun : virement ponctuel ' + (aff ? 'affecté (' + KCo.AFFECTATIONS[aff.k] + ')' : 'remis à affecter') + '.');
      } else if (b.dataset.a === 'relier') {
        const v = $('cmLien') ? $('cmLien').value : '';
        avant = KCo.corriger(o, 'lien', v || null);
        msg = v === 'aucun' ? 'Paiement sorti des enveloppes.' : v ? 'Paiement relié à une enveloppe.' : 'Enveloppe choisie automatiquement.';
        log('info', 'Commun : enveloppe d\'un paiement ' + (v ? 'choisie à la main' : 'automatique') + '.');
      } else {
        const v = b.dataset.val || null;
        avant = KCo.corriger(o, 'statut', v);
        msg = v ? 'Compté comme ' + (v === 'prevu' ? 'prévu' : 'imprévu') + '.' : 'Statut automatique.';
        log('info', 'Commun : statut d\'un mouvement ' + (v ? 'choisi à la main' : 'automatique') + '.');
      }
      changed('classement');
      renderDetail();
      toastAnnuler(msg + ' Commun et équilibre recalculés.', () => { KCo.restaurer(o, avant); changed('classement'); renderDetail(); });
    } else if (b.dataset.a === 'comptepour') {
      // 1.1.2 : période de comptage choisie à la main (« compte pour : octobre / novembre »), annulable
      const o = trouverOp(opCourante[0], opCourante[1]);
      if (!o || !window.KladBudget) return;
      const v = b.dataset.val || null, rt = window.KladBudget.rattachement(budget(), o.id);
      // choisir la période de l'échéance reconnue automatiquement revient à l'automatique
      const val = v && rt && rt.auto && v === rt.compte ? null : v;
      const avant = window.KladBudget.rattacherA(o, val);
      log('info', 'Période de comptage d\'une opération choisie à la main.');
      changed('classement');
      renderDetail();
      toastAnnuler('Période de comptage modifiée : budget, commun et échéances recalculés.', () => {
        window.KladBudget.rattacherA(o, avant); changed('classement'); renderDetail();
      });
    } else if (b.dataset.a === 'ecartvu' || b.dataset.a === 'ecartnonvu') {
      const o = trouverOp(opCourante[0], opCourante[1]);
      const e = o && KC.ecartDe(ctx(), o);
      if (!e) return;
      const on = b.dataset.a === 'ecartvu';
      const snap = KC.marquerEcartVu(e.banque, on);
      log('info', on ? 'Écart de rapprochement vérifié.' : 'Écart de rapprochement remis à vérifier.');
      changed('classement');
      renderDetail();
      toastAnnuler(on ? 'Écart vérifié : il n\'est plus signalé dans « À vérifier ».' : 'Écart de nouveau signalé dans « À vérifier ».',
        () => { KC.annulerEcartVu(snap); changed('classement'); if (vue === 'operation') renderDetail(); });
    } else if (b.dataset.a === 'depense') {
      const o = trouverOp(opCourante[0], opCourante[1]);
      const snap = o && KC.compterEnDepense(o);
      if (!snap) return;
      log('info', 'Opération remise en dépense (marquée interne à la main auparavant).');
      fermerVolet();
      versListe();
      changed('classement');
      toastAnnuler('Opération comptée en dépense : elle revient dans « À vérifier ».', () => { KC.annulerInterne(snap); changed('classement'); });
    }
  });

  // ------------------------------------------------------------ rapprochement à la main (1.1)
  let rapEnCours = null;            // { cid, id, achats } : opération à rapprocher, sens du choix
  function rapprochement(a) {
    const o = trouverOp(opCourante[0], opCourante[1]);
    if (!o) return;
    const cx = ctx();
    const fini = (msg, snap) => { changed('classement'); renderDetail(); toastAnnuler(msg, () => { KC.annulerRapprochement(snap); changed('classement'); if (vue === 'operation') renderDetail(); }); };
    if (a === 'garder') {
      if (!KC.aRapprocher(cx, o)) return;
      log('info', 'Prélèvement de portefeuille gardé en dépense.');
      fini('Prélèvement gardé en dépense : il ne sera plus proposé au rapprochement.', KC.garderDepense(o));
    } else if (a === 'arapprocher') {
      const snap = [{ op: o, categorie: o.categorie, vue: o.vue, rapprochement: o.rapprochement }];
      delete o.rapprochement;
      fini('Prélèvement remis « à rapprocher ».', snap);
    } else if (a === 'autrement') {
      log('info', 'Achat de portefeuille marqué payé autrement.');
      fini('Achat marqué « payé autrement » : aucun prélèvement n\'est attendu.', KC.payeAutrement(o));
    } else if (a === 'pasautrement') {
      const snap = [{ op: o, categorie: o.categorie, vue: o.vue, rapprochement: o.rapprochement }];
      delete o.rapprochement;
      fini('Achat de nouveau en attente de son prélèvement.', snap);
    } else {
      rapEnCours = { cid: o.compte, id: o.id, achats: a === 'rapprocher' };
      ouvrirVolet('secRapprocher', { titre: a === 'rapprocher' ? 'Rapprocher avec un achat' : 'Rapprocher avec un prélèvement' });
    }
  }
  preparer.secRapprocher = () => {
    const o = rapEnCours && trouverOp(rapEnCours.cid, rapEnCours.id);
    if (!o) { $('rapCorps').innerHTML = '<p class="muted">Opération introuvable.</p>'; return; }
    const cx = ctx(), w = rapEnCours.achats ? KC.aRapprocher(cx, o) : null;
    const L = rapEnCours.achats ? (w ? KC.candidatsPortefeuille(cx, o, w) : []) : KC.candidatsBanque(cx, o);
    $('rapCorps').innerHTML = Vu.choixRapprochement(S, o, L, rapEnCours.achats);
  };
  // 1.1.1 : montants différents → confirmation (prélèvement, achat, écart, catégorie) avant de rapprocher.
  $('rapCorps').addEventListener('click', ev => {
    if (!rapEnCours) return;
    if (ev.target.closest('[data-rapnon]')) { delete rapEnCours.choix; preparer.secRapprocher(); return; }
    const ok = ev.target.closest('[data-rapok]');
    const b = ok ? null : ev.target.closest('[data-rapid]');
    if (!ok && !b) return;
    const ref = ok ? rapEnCours.choix : b.dataset.rapid;
    if (!ref) return;
    const [cid, id] = [ref.slice(0, ref.indexOf('|')), ref.slice(ref.indexOf('|') + 1)];
    const o = trouverOp(rapEnCours.cid, rapEnCours.id), x = trouverOp(cid, id);
    if (!o || !x) return;
    const cx = ctx();
    const banque = rapEnCours.achats ? o : x, achat = rapEnCours.achats ? x : o;
    const w = M.compte(S, achat.compte);
    if (!KC.aRapprocher(cx, banque) || !w) return;
    const ecart = KC.ecartPrevu(banque, achat);
    if (ecart && !ok) {
      rapEnCours.choix = ref;
      $('rapCorps').innerHTML = Vu.confirmationEcart(S, cx, banque, achat);
      return;
    }
    const snap = KC.rapprocherAvec(cx, banque, w, achat);
    log('info', 'Prélèvement de portefeuille rapproché à la main d\'un achat' + (ecart ? ', avec un écart de rapprochement.' : '.'));
    rapEnCours = null;
    fermerVolet();
    changed('classement');
    if (vue === 'operation') renderDetail();
    toastAnnuler(ecart ? 'Rapproché : l\'achat compte comme dépense, l\'écart de ' + U.e2(Math.abs(ecart)) + (ecart > 0 ? ' aussi.' : ' vient en moins.')
      : 'Rapproché : le prélèvement est interne, l\'achat compte comme dépense.', () => { KC.annulerRapprochement(snap); changed('classement'); if (vue === 'operation') renderDetail(); });
  });

  // ------------------------------------------------------------ volet « Classer »
  let cls = null;                   // { cid, id, st }
  function ouvrirClasser(cid, id, empiler, opts) {
    const o = trouverOp(cid, id);
    if (!o) return;
    const r = KC.classer(ctx(), o);
    const cat = r.cat;
    // mot présent dans le libellé. 2.4.0 : « Classer aussi les autres » n'est plus activé d'office ; le volet indique
    // combien d'autres opérations contiennent ce mot (demande du propriétaire, 11/11/2026).
    const mot = KC.motPropose(o.libelle);
    cls = { cid, id, st: { cat, sub: r.nc ? cat : r.sub, autres: false, mot, compte: false, sens: '', toutes: false, nouvelle: null }, sub0: r.nc ? cat : r.sub, tri: (opts && opts.tri) || null };
    ouvrirVolet('secClasser', { empiler: !!empiler });
  }
  function concerneesCls() {
    const st = cls.st;
    if (!st.autres || !st.mot.trim()) return [];
    return KC.concernees(S, st.mot, { compte: st.compte ? cls.cid : null, sens: st.sens });
  }
  const nbConcernees = () => concerneesCls().length;
  // 2.4.0 : autres opérations qui contiennent le mot (affiché même interrupteur coupé)
  function nbSemblables() {
    const st = cls.st, o = trouverOp(cls.cid, cls.id);
    if (!st.mot || !st.mot.trim()) return 0;
    return KC.concernees(S, st.mot, { compte: st.compte ? cls.cid : null, sens: st.sens }).filter(x => x !== o).length;
  }
  function equilibrePossible(o) {
    const c = M.compte(S, o.compte);
    return !!(window.KladCommun && c && c.role !== 'commun' && o.montant < 0);
  }
  function renderClasser() {
    const o = cls && trouverOp(cls.cid, cls.id);
    if (!o) { $('clsCorps').innerHTML = '<p class="muted">Opération introuvable.</p>'; return; }
    const L = concerneesCls();
    $('clsCorps').innerHTML = Vu.classer(S, o, ctx(), cls.st, L.length, { equilibre: equilibrePossible(o), apercu: L, semblables: nbSemblables() });
    if (cls.st.nouvelle) { const i = $('clsNcNom'); if (i) i.focus(); }
  }
  function majCompte() {
    const L = concerneesCls(), n = L.length, st = cls.st;
    const ap = $('clsApercu');
    if (ap) ap.innerHTML = st.autres ? Vu.apercuRegle(S, L) : '';
    $('clsN').textContent = Vu.texteSemblables(st, n, nbSemblables());
    document.querySelector('#clsCorps [data-a="go"]').textContent = 'Classer en ' + st.cat + (st.autres && n > 1 ? ' (' + n + ')' : '');
  }
  const lireCls = () => {
    cls.st.sub = $('clsSub').value; cls.st.mot = $('clsMot').value;
    if (cls.st.nouvelle && $('clsNcNom')) { cls.st.nouvelle.nom = $('clsNcNom').value; cls.st.nouvelle.nature = $('clsNcNature').value; }
  };
  function creerCatCls() {
    lireCls();
    const nv = cls.st.nouvelle;
    let snap;
    // nom déjà pris : la catégorie existante est choisie, sans rien créer
    const dup = String(nv.nom || '').trim() && KC.listeCategories(ctx().C).find(c => KC.fold(c) === KC.fold(String(nv.nom).trim().slice(0, 40)));
    if (dup) {
      const old = cls.st.cat, sub = cls.st.sub.trim();
      cls.st.cat = dup; cls.st.sub = !sub || sub === old || sub === cls.sub0 ? dup : sub; cls.st.nouvelle = null;
      renderClasser(); toast('« ' + dup + ' » existe déjà : elle est choisie.');
      return;
    }
    try { snap = KC.creerCategorie(S, nv.nom, nv.nature); } catch (e) { toast(e.message, true); return; }
    const nom = String(nv.nom).trim().slice(0, 40), old = cls.st.cat, sub = cls.st.sub.trim();
    cls.st.cat = nom;
    cls.st.sub = !sub || sub === old || sub === cls.sub0 ? nom : sub;
    cls.st.nouvelle = null;
    cls.st.toutes = false;
    log('info', 'Catégorie créée depuis « Classer ».');
    changed('categories');
    renderClasser();
    toastAnnuler('Catégorie « ' + nom + ' » créée.', () => { KC.restaurer(S, snap); if (cls && cls.st.cat === nom) { cls.st.cat = old; cls.st.sub = old; } changed('categories'); if (cls) renderClasser(); });
  }
  preparer.secClasser = o => { if (!o.rendu) renderClasser(); };
  $('clsCorps').addEventListener('click', ev => {
    if (!cls) return;
    const t = ev.target.closest('[data-cat]');
    if (t) {
      const old = cls.st.cat;
      cls.st.cat = t.dataset.cat;
      const sub = $('clsSub').value.trim();
      cls.st.sub = !sub || sub === old || sub === cls.sub0 ? cls.st.cat : sub;
      cls.st.mot = $('clsMot').value;
      renderClasser();
      return;
    }
    if (ev.target.closest('[data-toutes]')) { cls.st.toutes = true; lireCls(); renderClasser(); return; }
    // 2.4.0 : nouvelle catégorie créée depuis le volet, puis choisie
    if (ev.target.closest('[data-nouvellecat]')) { lireCls(); cls.st.nouvelle = { nom: '', nature: 'optionnelle' }; renderClasser(); return; }
    if (ev.target.closest('[data-a="nc-non"]')) { lireCls(); cls.st.nouvelle = null; renderClasser(); return; }
    if (ev.target.closest('[data-a="nc-oui"]')) { creerCatCls(); return; }
    // 2.4.1 : règlement d'un achat détaillé ailleurs → ouvrir l'achat lié
    const li = ev.target.closest('[data-a="liee"]');
    if (li) { ouvrirOp(li.dataset.cid, li.dataset.id, { lie: true }); return; }
    if (ev.target.closest('#clsAutres')) { lireCls(); cls.st.autres = !cls.st.autres; renderClasser(); return; }
    if (ev.target.closest('[data-a="go"]')) appliquerClasser();
    if (ev.target.closest('[data-a="equilibre"]')) { lireCls(); ouvrirEquilibreOp(); }
  });
  $('clsCorps').addEventListener('input', ev => {
    if (!cls) return;
    if (ev.target.id === 'clsMot') { cls.st.mot = ev.target.value; majCompte(); }
    if (ev.target.id === 'clsSub') cls.st.sub = ev.target.value;
    if (ev.target.id === 'clsNcNom' && cls.st.nouvelle) cls.st.nouvelle.nom = ev.target.value;
  });
  $('clsCorps').addEventListener('keydown', ev => {
    if (cls && ev.target.id === 'clsNcNom' && ev.key === 'Enter') { ev.preventDefault(); creerCatCls(); }
  });
  $('clsCorps').addEventListener('change', ev => {
    if (!cls) return;
    const id = ev.target.id;
    if (id === 'clsCompte' || id === 'clsSens') {
      cls.st.compte = $('clsCompte').checked; cls.st.sens = $('clsSens').value;
      lireCls();
      renderClasser();
    }
  });
  function appliquerClasser() {
    const o = trouverOp(cls.cid, cls.id);
    if (!o) return;
    const st = cls.st;
    if (st.autres && !st.mot.trim()) { toast('Saisissez un mot du libellé.', true); return; }
    const L = st.autres ? concerneesCls() : [o];
    const snap = KC.appliquer(S, o, { cat: st.cat, sub: st.sub || st.cat, mot: st.autres ? st.mot : null, compte: st.autres && st.compte ? cls.cid : null, sens: st.autres ? st.sens : '' });
    // 2.4.0 : confirmation d'après le résultat réel (avant : « classée » affiché même si la catégorie n'avait pas changé)
    CTX = null; BCTX = null;
    const R = KC.restees(ctx(), L, st.cat), n = L.length - R.length, cat = '« ' + st.cat + ' »';
    const ici = R.find(x => x.o === o);
    // 2.6.0 : depuis une carte de « Trier », un classement réussi passe à la suivante ; sans effet, la carte reste, inchangée
    const enTri = cls.tri, k = cleOp(o), session = tri;
    cls.tri = null;
    if (enTri && tri) {
      tri.retenue = false;
      if (ici) {                                                   // « vue » posée par le classement ou par « C'est bon » : retirée
        if (snap.vue === undefined) delete o.vue; else o.vue = snap.vue;
        if (enTri.vuAvant) KC.annulerVues(enTri.vuAvant);
        tri.tete = k;
      }
      else { tri.faites.add(k); tri.tete = null; tri.passees = tri.passees.filter(x => x !== k).concat(k); }
    }
    fermerVolet();
    changed('classement');
    let msg;
    if (ici && enTri && ici.src === 'reglement') msg = 'Rien de changé : ce prélèvement règle un achat détaillé ailleurs. Classez l\'achat lié.';
    else if (ici) msg = ici.src === 'reglement' ? 'Ce prélèvement règle un achat détaillé ailleurs (carte ou portefeuille) : il reste interne. Classez l\'achat lié, visible dans le détail de l\'opération.'
      : 'La catégorie n\'a pas changé : l\'opération reste en « ' + ici.cat + ' ».';
    else if (!st.autres) msg = 'Opération classée en ' + cat + '.';
    else msg = n + ' opération' + (n > 1 ? 's classées' : ' classée') + ' en ' + cat + (R.length ? ' ; ' + R.length + ' reste' + (R.length > 1 ? 'nt' : '') + ' ailleurs (règle plus précise ou règlement détaillé).' : '.');
    log(ici ? 'err' : 'info', st.autres ? 'Règle de classement créée (' + n + ' opération(s) classée(s), ' + R.length + ' restée(s) ailleurs).' : ici ? 'Classement sans effet (' + (ici.src || '?') + ').' : 'Opération classée à la main.');
    toastAnnuler(msg, () => {
      KC.annuler(S, snap);
      if (enTri) { if (enTri.vuAvant) KC.annulerVues(enTri.vuAvant); revenirCarte(k, session); }
      log('info', 'Classement annulé.'); changed('classement');
    });
  }
  // ------------------------------------------------------------ écran « Trier » en cartes (2.6.0)
  // La file n'est pas figée : elle est relue à chaque affichage et contient exactement les opérations comptées par la
  // pastille du périmètre (« nc » : les non classées seulement), les plus récentes d'abord. Sont gardés : la carte du
  // dessus (tete), les cartes passées (« Plus tard », à la fin, dans l'ordre) et les cartes traitées (avancement).
  // Glisser à droite : c'est bon ; à gauche : changer ; vers le haut : plus tard ; les trois boutons font de même.
  let tri = null;   // { perim, nc, tete, passees: [clé], faites: Set, retenue, occupe, montree }
  const cleOp = o => o.compte + '|' + o.id;
  const opDe = k => { const i = k.indexOf('|'); return trouverOp(k.slice(0, i), k.slice(i + 1)); };
  const fileTri = (perim, nc) => Vu.filtrer(S, { scope: perim || tri.perim, cat: (perim ? nc : tri.nc) ? '__nc' : '__av' }, ctx());
  const nouveauTri = (perim, nc) => ({ perim, nc, tete: null, passees: [], faites: new Set(), retenue: false, occupe: false, montree: '' });
  // mode : 'nc' (« Classer une à une » : non classées seulement), sinon tout ce qui est à vérifier
  function trier(mode, perim) {
    if (!S) return;
    if (vue !== 'trier') retourDe.trier = vue === 'operation' ? 'accueil' : vue;
    tri = nouveauTri(['perso', 'commun', 'tout'].indexOf(perim) >= 0 ? perim : 'tout', mode === 'nc');
    log('info', 'Tri en cartes : ' + fileTri().length + ' opération(s).');
    fermerVolet(true);
    montrer('trier', { rendre: false, haut: true });
    renderTri();
    chrome();
  }
  // → [clés] dans l'ordre d'affichage : carte du dessus, puis les non passées, puis les passées
  function pileTri() {
    const L = fileTri().map(cleOp), dans = new Set(L);
    if (tri.tete && !dans.has(tri.tete) && !(tri.retenue && opDe(tri.tete))) { tri.faites.add(tri.tete); tri.tete = null; }
    tri.passees = tri.passees.filter(k => dans.has(k));
    const passees = new Set(tri.passees);
    let P = L.filter(k => !passees.has(k)).concat(tri.passees);
    if (tri.tete) P = [tri.tete].concat(P.filter(k => k !== tri.tete));
    tri.tete = P[0] || null;
    return { P, finies: [...tri.faites].filter(k => !dans.has(k)).length };
  }
  function renderTri() {
    if (!S || !tri) return;
    annulerGeste();
    avMemo = null;
    const { P, finies } = pileTri(), k = P[0];
    $('tri-scope').innerHTML = Vu.perimetre(tri.perim, compteursAV());
    $('tri-h').hidden = !k; $('tri-b').hidden = !k; $('tri-pile').hidden = !k; $('tri-fin').hidden = !!k;
    const total = finies + P.length;
    $('tri-n').textContent = k ? (finies + 1) + ' / ' + total : '';
    $('tri-h').querySelector('b').style.width = (total ? Math.round(finies / total * 100) : 0) + '%';
    const passee = !!k && tri.passees.indexOf(k) >= 0;
    $('tri-note').hidden = !passee;
    $('tri-note').textContent = !passee ? '' : P.length > 1 ? 'Mise de côté tout à l\'heure' : 'Dernière opération, mise de côté tout à l\'heure';
    const fin = tri.nc ? 'Tout est classé' : 'Tout est trié';
    $('tri-fin-t').textContent = fin;
    let annonce = fin;
    if (k) {
      const c = Vu.carteTri(S, opDe(k), ctx());
      annonce = 'Opération ' + (finies + 1) + ' sur ' + total + (passee ? ', mise de côté' : '') + ' : ' + c.annonce;
      $('tri-pile').innerHTML = (P.length > 2 ? '<div class="tri-k b2" aria-hidden="true"></div>' : '') + (P.length > 1 ? '<div class="tri-k b1" aria-hidden="true"></div>' : '') +
        '<div class="tri-k top" role="button" tabindex="0">' +
        '<span class="tri-st ok" aria-hidden="true">C\'EST BON</span><span class="tri-st ch" aria-hidden="true">CHANGER</span><span class="tri-st pl" aria-hidden="true">PLUS TARD</span>' +
        c.html + '<span class="sr">, voir le détail</span></div>';
    } else $('tri-pile').textContent = '';
    if (tri.montree !== annonce) { tri.montree = annonce; $('tri-live').textContent = annonce; }
    chrome();
  }
  // après « Annuler » : la carte revient en tête (même tri : sinon l'opération reprend seulement sa place par date)
  function revenirCarte(k, t) {
    if (!tri || tri !== t) return;
    tri.tete = k; tri.faites.delete(k); tri.passees = tri.passees.filter(x => x !== k);
  }
  const apresVue = () => { save(); M.signaler('vu'); renderHaut(); if (vue === 'trier') renderTri(); else if (vue === 'operations') renderOps(true); };
  function marquerCarte(k, o) {
    const avant = KC.marquer(S, [o], true), t = tri;
    log('info', 'Tri : opération marquée vue.');
    return { avant, annuler: () => { if (!S) return; KC.annulerVues(avant); revenirCarte(k, t); changed('vu'); } };
  }
  // La carte sort (sauf « réduire les animations »), puis l'action ; rien d'autre n'est pris pendant ce temps.
  function sortirCarte(vers, fn) {
    const t = tri, el = $('tri-pile').querySelector('.tri-k.top'), reduit = animationsReduites();
    t.occupe = true;
    if (el && !reduit) { el.classList.add('anim'); el.style.transform = vers; el.style.opacity = '0'; }
    setTimeout(() => { t.occupe = false; if (!reduit && S && tri === t) fn(); }, reduit ? 250 : 220);
    if (reduit) fn();
  }
  function agirTri(a) {
    if (!S || !tri || tri.occupe || vue !== 'trier' || !tri.tete) return;
    const k = tri.tete, o = opDe(k);
    if (!o) { renderTri(); return; }
    if (a === 'plus') {
      sortirCarte('translate(0,-110%)', () => {
        tri.passees = tri.passees.filter(x => x !== k).concat(k); tri.tete = null;
        renderTri();
      });
      return;
    }
    const rap = !!KC.aRapprocher(ctx(), o), nc = !rap && KC.classer(ctx(), o).nc;
    if (a === 'ok' && !rap && !nc) {
      sortirCarte('translate(130%,0) rotate(14deg)', () => {
        const x = opDe(k);                                         // relue : une synchro a pu remplacer l'opération entre-temps
        if (!x) { renderTri(); return; }
        const m = marquerCarte(k, x);
        if (tri.tete === k) { tri.faites.add(k); tri.tete = null; }
        apresVue();
        toastAnnuler('Opération marquée vue.', m.annuler);
      });
      return;
    }
    if (a === 'ch') { ouvrirClasser(o.compte, o.id, false, { tri: {} }); return; }
    // « C'est bon » sur une opération non classée ou à rapprocher : vue, et la suite se fait dans Classer ou dans le détail
    let m = null;
    if (!KC.vue(S, o)) {
      m = marquerCarte(k, o);
      tri.retenue = !rap;
      apresVue();
    }
    if (rap) ouvrirOp(o.compte, o.id); else ouvrirClasser(o.compte, o.id, false, { tri: { vuAvant: m && m.avant } });
    if (m) toastAnnuler('Opération marquée vue.', m.annuler);
  }
  const ouvrirCarte = () => { const o = tri && !tri.occupe && tri.tete && opDe(tri.tete); if (o) ouvrirOp(o.compte, o.id); };
  $('view-trier').addEventListener('click', ev => {
    if (!S || !tri) return;
    const b = ev.target.closest('[data-t]');
    if (b) { if (b.dataset.t === 'fin') montrer('accueil', { force: true, haut: true }); else agirTri(b.dataset.t); return; }
    // un appui sur une pastille : toute la file de ce périmètre
    const p = ev.target.closest('[data-perimetre]');
    if (p) {
      if ((p.dataset.perimetre !== tri.perim || tri.nc) && !tri.occupe) { tri = nouveauTri(p.dataset.perimetre, false); renderTri(); $('tri-scope').querySelector('[aria-pressed="true"]').focus({ preventScroll: true }); }
      return;
    }
    if (ev.target.closest('.tri-k.top') && Date.now() - finGlisse > 400) ouvrirCarte();
  });
  $('tri-pile').addEventListener('keydown', ev => {
    if ((ev.key !== 'Enter' && ev.key !== ' ') || !ev.target.closest('.tri-k.top')) return;
    ev.preventDefault();
    ouvrirCarte();
  });
  // Gestes (événements de pointeur). Un geste parti à moins de 24 px d'un bord est ignoré (retour d'Android) ; vers le
  // bas, la page défile (touch-action) ; annulé par le système ou par un second doigt, la carte revient.
  const BORD = 24, SEUIL = 90;
  let geste = null, finGlisse = 0;
  function annulerGeste() {
    const G = geste;
    geste = null;
    if (!G || G.bord) return;
    G.el.classList.remove('glisse'); G.el.style.transform = '';
    G.el.querySelectorAll('.tri-st').forEach(s => { s.style.opacity = ''; });
  }
  const sensGeste = (dx, dy) => Math.abs(dx) >= Math.abs(dy) ? (dx >= SEUIL ? 'ok' : dx <= -SEUIL ? 'ch' : '') : dy <= -SEUIL ? 'plus' : '';
  $('tri-pile').addEventListener('pointerdown', ev => {
    const el = ev.target.closest('.tri-k.top');
    if (!el || !ev.isPrimary || ev.button > 0 || !tri || tri.occupe) return;
    annulerGeste();
    geste = { el, id: ev.pointerId, x: ev.clientX, y: ev.clientY, bord: ev.clientX < BORD || ev.clientX > window.innerWidth - BORD, bouge: false, sens: '' };
    if (!geste.bord) { try { el.setPointerCapture(ev.pointerId); } catch (e) { /* pointeur déjà relâché */ } }
  });
  document.addEventListener('pointerdown', ev => { if (geste && ev.pointerId !== geste.id) { finGlisse = Date.now(); annulerGeste(); } }, true);
  $('tri-pile').addEventListener('pointermove', ev => {
    const G = geste;
    if (!G || ev.pointerId !== G.id) return;
    const dx = ev.clientX - G.x, dy = ev.clientY - G.y;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) G.bouge = true;
    if (G.bord || !G.bouge) return;
    const sens = sensGeste(dx, dy);
    if (sens && sens !== G.sens) vibrer();
    G.sens = sens;
    G.el.classList.add('glisse');
    const h = Math.abs(dx) >= Math.abs(dy);
    if (!animationsReduites()) G.el.style.transform = 'translate(' + dx + 'px,' + Math.min(0, dy) + 'px) rotate(' + dx / 18 + 'deg)';
    const op = (c, v) => { G.el.querySelector('.tri-st.' + c).style.opacity = String(Math.max(0, Math.min(1, v / SEUIL))); };
    op('ok', h ? dx : 0); op('ch', h ? -dx : 0); op('pl', h ? 0 : -dy);
  });
  $('tri-pile').addEventListener('pointerup', ev => {
    const G = geste;
    if (!G || ev.pointerId !== G.id) return;
    const sens = G.bord ? '' : sensGeste(ev.clientX - G.x, ev.clientY - G.y);
    if (G.bouge) finGlisse = Date.now();
    annulerGeste();
    if (sens) agirTri(sens);
  });
  $('tri-pile').addEventListener('pointercancel', ev => { if (geste && ev.pointerId === geste.id) { finGlisse = Date.now(); annulerGeste(); } });

  // « Ajouter à l'équilibre » : une dépense perso payée pour le logement commun (formulaire dans le même volet).
  function ouvrirEquilibreOp() {
    const o = trouverOp(cls.cid, cls.id);
    if (!o) return;
    const R = window.KladCommun.reglages(budget());
    // 0.10.8 : une opération n'est ajoutée qu'une fois (sinon double compte dans l'équilibre)
    const deja = window.KladCommun.equipementDeOp(S, o.id);
    if (deja) {
      $('clsCorps').innerHTML = '<div class="sh-lab">Déjà dans l\'équilibre des apports</div><p>« ' + esc(deja.label) + ' », ' + esc(F.montant((deja.moi || 0) + (deja.autre || 0))) +
        ' (' + esc((deja.moi ? (R.moi || 'Moi') : '') + (deja.moi && deja.autre ? ' et ' : '') + (deja.autre ? (R.autre || 'l\'autre personne') : '')) + ').</p>' +
        '<p class="muted small">Pour la modifier, retirez-la puis ajoutez-la de nouveau.</p><button type="button" class="btn danger" data-a="lkretirer">Retirer de l\'équilibre</button>';
      return;
    }
    $('clsCorps').innerHTML = '<div class="sh-lab">Ajouter à l\'équilibre des apports</div>' +
      '<label class="sh-l"><span class="sh-lab">Libellé</span><input type="text" class="sh-in" id="lkLab" maxlength="80" value="' + esc(Vu.libelleCourt(o.libelle)) + '"></label>' +
      '<label class="sh-l"><span class="sh-lab">Montant</span><input type="text" class="sh-in" id="lkMt" inputmode="decimal" value="' + esc(F.versSaisie(Math.abs(o.montant))) + '"></label>' +
      '<label class="sh-l"><span class="sh-lab">Payé par</span><select class="sh-in" id="lkQui"><option value="moi">' + esc(R.moi || 'Moi') + '</option><option value="autre">' + esc(R.autre || 'L\'autre personne') + '</option><option value="moitie">Moitié-moitié</option></select></label>' +
      '<button type="button" class="sh-go" data-a="lkok">Ajouter à l\'équilibre</button>';
  }
  $('clsCorps').addEventListener('click', ev => {
    const rt = ev.target.closest('[data-a="lkretirer"]');
    if (rt && cls) {
      const it = window.KladCommun.equipementDeOp(S, cls.id);
      if (!it) return;
      const avant = window.KladCommun.retirerEquipement(S, it.id);
      log('info', 'Dépense retirée de l\'équilibre.');
      fermerVolet();
      changed('budget');
      toastAnnuler('Dépense retirée de l\'équilibre.', () => { window.KladCommun.annulerEquilibre(S, avant); changed('budget'); });
      return;
    }
    if (!ev.target.closest('[data-a="lkok"]') || !cls) return;
    const o = trouverOp(cls.cid, cls.id);
    if (window.KladCommun.equipementDeOp(S, o.id)) return;
    const m = F.saisie($('lkMt').value), lab = $('lkLab').value.trim().slice(0, 80), qui = $('lkQui').value;
    if (!lab || m == null || !m) { toast('Indiquez un libellé et un montant.', true); return; }
    const part = qui === 'moitie' ? [Math.round(m / 2), m - Math.round(m / 2)] : qui === 'moi' ? [m, 0] : [0, m];
    const avant = window.KladCommun.ajouterEquipement(S, { label: lab, date: o.date, moi: part[0], autre: part[1], src: 'op', op: o.id });
    log('info', 'Dépense ajoutée à l\'équilibre depuis une opération.');
    fermerVolet();
    changed('budget');
    toastAnnuler('Dépense ajoutée à l\'équilibre.', () => { window.KladCommun.annulerEquilibre(S, avant); changed('budget'); });
  });

  // ------------------------------------------------------------ synchronisation : pastille, automatique, tirer
  let syncP = null;
  function erreursSync() { return S.modele.comptes.filter(c => c.source.type === 'eb' && c.sync && c.sync.erreur); }
  function renderPastille() {
    const p = $('ah-sync');
    if (!S) { p.className = 'ah-pill'; p.innerHTML = '<span class="ic" aria-hidden="true">✓</span><span class="lb">—</span>'; return; }
    const d = S.modele.sync.derniere;
    const now = Date.now();
    const err = erreursSync().length;
    const late = S.modele.comptes.filter(c => c.source.type === 'eb' && !c.masque && !(c.sync && c.sync.erreur) && M.alerteCompte(S, c, now) === 'Relevé de plus de 30 h').length;
    document.documentElement.classList.toggle('syncing', !!syncP);
    p.className = 'ah-pill' + (syncP ? ' busy' : err ? ' bad' : late ? ' warn' : '');
    p.innerHTML = '<span class="ic" aria-hidden="true">' + (syncP ? '↻' : err || late ? '!' : '✓') + '</span><span class="lb">' +
      (syncP ? 'Synchro…' : err ? 'Erreur' : late ? late + ' en retard' : d ? F.heure(d) : 'Synchroniser') + '</span>';
    p.title = syncP ? 'Synchronisation en cours' : err ? err + ' compte(s) en erreur — toucher pour le détail' : late ? late + ' compte(s) en retard — toucher pour synchroniser' : 'Relevés lus à ' + (d ? F.heure(d) : '—') + ' — toucher pour synchroniser';
  }
  async function dispoPSU() {
    // 2.3.0 : synchro planifiée (Klad fermé) : l'utilisateur n'est pas là, aucun en-tête « utilisateur présent »
    if (window.KLAD_FOND) return {};
    let ip = '';
    if (ReseauP) { try { ip = (await ReseauP.adresse()).ip || ''; } catch (e) { ip = ''; } }
    return { 'Psu-Ip-Address': ip, 'Psu-User-Agent': navigator.userAgent + ' Klad/' + (CFG.version || 'dev'), 'Psu-Accept-Language': navigator.language || 'fr-FR' };
  }
  function synchro(raison) {
    if (!S) return Promise.resolve(null);
    if (syncP) return syncP;
    if (AF.demoActif && AF.demoActif()) {
      if (raison !== 'auto') toast('Synchronisation suspendue pendant le mode démo.');
      return Promise.resolve(null);
    }
    const comptes = S.modele.comptes.filter(c => c.source.type === 'eb' && !c.aReassocier && S.modele.connexions[c.source.connexion]);
    if (!comptes.length) {
      if (raison !== 'auto') toast('Aucun compte bancaire connecté.');
      return Promise.resolve(null);
    }
    const s0 = S;
    log('info', 'Synchronisation (' + raison + '), ' + comptes.length + ' compte(s)');
    if (window.KladArret) window.KladArret.action('synchronisation');
    // 2.4.2 : synchro planifiée (Klad fermé) : enregistrement et widget après chaque compte
    const apresCompte = window.KLAD_FOND ? async () => {
      if (S !== s0) return;
      save(); saveLog();
      if (hooks.flush) await hooks.flush();
      if (window.KladWidget) await window.KladWidget.maj();
    } : null;
    syncP = KladSync.synchroniser(S, { client, dispo: dispoPSU, log, now: () => Date.now(), apresCompte }, () => S === s0)
      .then(r => {
        if (!r || S !== s0) return r;
        // 1.0.1 : banque momentanément indisponible : message neutre, sans erreur (voir KladSync.passager)
        if (raison !== 'auto' || r.erreurs) toast(r.erreurs ? r.erreurs + ' compte(s) en erreur : appuyez sur la pastille.' : r.passagers ? KladSync.MSG_PASSAGER : 'Synchronisation terminée.', !!r.erreurs);
        return r;
      })
      .catch(e => { toast(e.message || String(e), true); log('err', e.message || String(e)); return null; })
      .finally(() => { syncP = null; if (window.KladArret) window.KladArret.action(''); if (S === s0) changed('synchro'); else renderPastille(); });
    renderPastille();
    return syncP;
  }
  $('ah-sync').addEventListener('click', () => {
    if (!S || syncP) return;
    if (erreursSync().length) ouvrirVolet('secSync'); else synchro('manuel');
  });
  preparer.secSync = () => {
    const now = Date.now();
    const rows = S.modele.comptes.filter(c => c.source.type === 'eb').map(c =>
      '<li><div class="grow">' + esc(c.libelle) + '<small>' + (c.sync && c.sync.erreur ? '<span class="bad">' + esc(c.sync.erreur) + '</span>'
        : 'Lu ' + esc(F.ilYa(c.sync && c.sync.lu, now)) + (KladSync.passagerDe(c) ? ' · ' + esc(KladSync.passagerDe(c)) : '')) + '</small></div></li>').join('');
    $('syncDetail').innerHTML = '<p class="muted">Dernière synchronisation : ' + (S.modele.sync.derniere ? esc(F.ilYa(S.modele.sync.derniere, now)) : 'jamais') + '.</p>' +
      '<ul class="list">' + (rows || '<li class="muted">Aucun compte bancaire.</li>') + '</ul>' +
      '<div class="row"><button type="button" class="btn primary" data-a="sync">Synchroniser maintenant</button></div>';
  };
  $('syncDetail').addEventListener('click', ev => { if (ev.target.closest('[data-a="sync"]')) { fermerVolet(); synchro('manuel'); } });

  // Tirer vers le bas en haut de l'écran pour synchroniser (comme l'ancienne version).
  (function () {
    const ptr = $('app-ptr');
    let y0 = null, d = 0;
    addEventListener('touchstart', e => {
      if (!S || !$('volet').hidden || window.scrollY > 0 || e.touches.length > 1 || e.target.closest('.bal-row,.app-chips,#tx div.txr,.tri-p,.screen')) { y0 = null; return; }
      y0 = e.touches[0].clientY; d = 0;
    }, { passive: true });
    addEventListener('touchmove', e => {
      if (y0 === null) return;
      d = e.touches[0].clientY - y0;
      if (window.scrollY > 0 || d <= 0) { ptr.style.opacity = 0; ptr.style.transform = ''; return; }
      const p = Math.min(1, d / 110);
      ptr.style.opacity = p; ptr.style.transform = 'translateY(' + (Math.min(d * 0.6, 80) - 40) + 'px) rotate(' + (d * 2) + 'deg)'; ptr.classList.toggle('go', d >= 110);
    }, { passive: true });
    addEventListener('touchend', () => {
      if (y0 === null) return;
      const ok = d >= 110 && window.scrollY <= 0;
      y0 = null;
      if (ok && !syncP) {
        ptr.classList.add('spin'); ptr.style.transform = 'translateY(28px)';
        const fin = () => { ptr.classList.remove('spin', 'go'); ptr.style.opacity = 0; ptr.style.transform = ''; };
        Promise.resolve(synchro('tirer')).finally(fin);
      } else { ptr.classList.remove('go'); ptr.style.opacity = 0; ptr.style.transform = ''; }
    }, { passive: true });
  })();

  // ------------------------------------------------------------ banques et accès : clé
  function renderKey() {
    $('appId').value = S.cle.appId || '';
    $('redirectUrl').value = S.cle.redirectUrl || '';
    const k = $('keyState');
    if (S.cle.pem) {
      const kind = (S.cle.pem.match(/BEGIN ([A-Z ]+)-----/) || [])[1] || 'clé';
      k.innerHTML = '<span class="ok">✓</span> Clé enregistrée (' + esc(kind) + ', ' + S.cle.pem.length + ' caractères).';
    } else k.textContent = 'Aucune clé enregistrée.';
  }

  $('pemFile').addEventListener('change', async ev => {
    const f = ev.target.files && ev.target.files[0];
    if (!f) return;
    $('pemText').value = await f.text();
    toast('Fichier lu. Appuyez sur « Enregistrer ».');
  });

  $('btnSaveKey').addEventListener('click', ev => busy(ev.target, async () => {
    const appId = $('appId').value.trim();
    const pem = $('pemText').value.trim() || S.cle.pem;
    if (!appId) throw new Error('Saisissez l\'identifiant d\'application.');
    if (!pem) throw new Error('Choisissez le fichier .pem ou collez la clé.');
    await KladEB.importKey(pem);                       // vérifie le format avant d'enregistrer
    S.cle.appId = appId; S.cle.pem = pem; save();
    $('pemText').value = ''; $('pemFile').value = '';
    renderKey(); log('info', 'Clé enregistrée et lisible.');
    toast('Clé enregistrée.');
  }));

  $('btnTestKey').addEventListener('click', ev => busy(ev.target, async () => {
    const a = await client().application();
    const urls = a.redirect_urls || [];
    const okRedirect = S.cle.redirectUrl && urls.indexOf(S.cle.redirectUrl) >= 0;
    // /application ne dit pas toujours si l'application est active : un appel réel le vérifie.
    let inactive = a.active === false;
    if (!inactive) {
      try { await client().aspsps($('country').value); }
      catch (e) { if (e.status === 403 && /not active/i.test(e.message)) inactive = true; else throw e; }
    }
    $('appInfo').innerHTML =
      '<p><span class="ok">✓</span> Clé acceptée : <b>' + esc(a.name || '?') + '</b> ' +
      '<span class="chip">' + esc(a.environment || '') + '</span></p>' +
      (inactive ? '<p class="bad">Application inactive : dans le Control Panel Enable Banking, l\'activer avec « Activate by linking accounts » (relier ses comptes).</p>'
        : '<p class="ok">✓ Application active.</p>') +
      '<p class="muted">Adresses de retour déclarées : ' + (urls.length ? urls.map(esc).join('<br>') : 'aucune') + '</p>' +
      (okRedirect ? '<p class="ok">✓ L\'adresse de retour de Klad est bien déclarée.</p>'
        : '<p class="bad">L\'adresse de retour de Klad (' + esc(S.cle.redirectUrl || 'non réglée') + ') n\'est pas dans la liste : ajoutez-la dans le Control Panel Enable Banking.</p>');
    log(inactive ? 'err' : 'info', 'Application ' + (a.environment || '?') + (inactive ? ' INACTIVE' : ' active') + ', ' + urls.length + ' adresse(s) de retour, retour Klad ' + (okRedirect ? 'déclaré' : 'ABSENT'));
  }));

  $('redirectUrl').addEventListener('change', ev => { S.cle.redirectUrl = ev.target.value.trim(); save(); });
  $('btnCopyRedirect').addEventListener('click', () => copy($('redirectUrl').value, 'Adresse copiée.'));

  // ------------------------------------------------------------ banques et accès : liste des banques, connexion
  let bankList = [];
  function renderBanks() {
    const q = $('bankSearch').value.trim().toLowerCase();
    const items = bankList.filter(b => !q || b.name.toLowerCase().indexOf(q) >= 0);
    $('banks').innerHTML = items.length ? items.slice(0, 200).map(b =>
      '<li><div class="grow">' + esc(b.name) + '<small>' + esc(b.country) +
      (b.maximum_consent_validity ? ' · accès max ' + Math.round(b.maximum_consent_validity / 86400) + ' j' : '') +
      (b.psu_types ? ' · ' + esc(b.psu_types.join(', ')) : '') + '</small></div>' +
      '<button class="btn primary small" data-bank="' + bankList.indexOf(b) + '">Connecter</button></li>').join('')
      : '<li class="muted">' + (bankList.length ? 'Aucune banque ne correspond.' : 'Appuyez sur « Charger ».') + '</li>';
  }
  $('btnLoadBanks').addEventListener('click', ev => busy(ev.target, async () => {
    const c = $('country').value;
    bankList = await client().aspsps(c);
    S.modele.banks[c] = { at: Date.now(), n: bankList.length }; save();
    log('info', bankList.length + ' banque(s) pour ' + c);
    renderBanks();
  }));
  $('bankSearch').addEventListener('input', renderBanks);
  $('banks').addEventListener('click', ev => {
    const b = ev.target.closest('[data-bank]');
    if (!b) return;
    const bank = bankList[+b.dataset.bank];
    autoriser({ banque: bank.name, pays: bank.country, psu: bank.required_psu_headers || null, maxSecondes: bank.maximum_consent_validity || null }, b);
  });

  function newState() {
    const a = new Uint8Array(16); crypto.getRandomValues(a);
    return Array.from(a, x => x.toString(16).padStart(2, '0')).join('');
  }

  // Autorisation auprès de la banque (nouvelle connexion ou renouvellement : p.renouvelle = session remplacée).
  async function autoriser(p, btn) {
    await busy(btn, async () => {
      if (!S.cle.redirectUrl) throw new Error('Adresse de retour non réglée (Banques et accès › Adresse de retour bancaire).');
      const state = newState();
      S.modele.pending[state] = Object.assign({ ts: Date.now() }, p);
      save();
      if (hooks.flush) await hooks.flush();            // l'appli peut être arrêtée pendant l'autorisation
      const r = await client().startAuth({ name: p.banque, country: p.pays, maxSeconds: p.maxSecondes, redirectUrl: S.cle.redirectUrl, state });
      if (!r.url) throw new Error('Pas d\'adresse d\'autorisation renvoyée.');
      log('info', (p.renouvelle ? 'Renouvellement lancé : ' : 'Autorisation lancée : ') + bankLabel(p.banque) + ' (' + p.pays + ')');
      if (BrowserP) await BrowserP.open({ url: r.url });
      else window.location.href = r.url;
    });
  }

  // Renouvellement en un appui : même banque ; au retour, les comptes sont réassociés par leur empreinte d'IBAN.
  async function renouveler(sid, btn) {
    const cx = S.modele.connexions[sid];
    if (!cx) return;
    let psu = cx.psu;
    if (!Array.isArray(psu)) {          // connexion venue de la 0.2 : en-têtes exigés relus dans la liste des banques
      try { const b = (await client().aspsps(cx.pays)).find(x => x.name === cx.banque); if (b) psu = b.required_psu_headers || []; }
      catch (e) { psu = null; }
    }
    autoriser({ banque: cx.banque, pays: cx.pays, psu, maxSecondes: cx.maxSecondes, renouvelle: sid }, btn);
  }

  // ------------------------------------------------------------ retour bancaire (klad://eb?code=…&state=…)
  let handled = {};
  async function handleReturn(url) {
    if (!S || !url || handled[url]) return;
    handled[url] = true;
    let u;
    try { u = new URL(url); } catch (e) { log('err', 'Lien de retour illisible'); return; }
    const p = u.searchParams;
    if (!p.get('code') && !p.get('error')) return;
    if (BrowserP) { try { await BrowserP.close(); } catch (e) { /* Android : sans effet */ } }
    const state = p.get('state') || '';
    const pend = S.modele.pending[state];
    if (!isNative && location.search) history.replaceState(null, '', location.pathname);   // nettoie l'adresse en mode navigateur
    if (p.get('error')) {
      delete S.modele.pending[state]; save();
      log('err', 'Autorisation refusée ou annulée : ' + (p.get('error_description') || p.get('error')));
      toast('Autorisation annulée : ' + (p.get('error_description') || p.get('error')), true);
      return;
    }
    if (!pend) {
      log('err', 'Retour bancaire avec un « state » inconnu : ignoré.');
      toast('Retour bancaire inattendu (state inconnu). Relancez la connexion.', true);
      return;
    }
    await busy(null, async () => {
      log('info', 'Retour reçu de ' + bankLabel(pend.banque) + ', création de la session…');
      const s = await client().createSession(p.get('code'));
      delete S.modele.pending[state];
      const ce = (s.accounts || []).map(M.compteEB);
      const emp = {};
      for (const a of ce) emp[a.uid] = await M.empreinte(S.modele.sel, a);
      ce.forEach(a => { delete a.iban; });                // l'IBAN complet n'est pas gardé
      const valid = (s.access && s.access.valid_until) || '';
      const r = M.associerSession(S, s.session_id, { banque: pend.banque, pays: pend.pays, valid_until: valid, psu: pend.psu,
        maxSecondes: pend.maxSecondes, renouvelle: pend.renouvelle }, ce, emp, Date.now());
      for (const o of r.orphelines) { try { await client().deleteSession(o); } catch (e) { /* déjà expirée */ } }
      log('ok', bankLabel(pend.banque) + (pend.renouvelle ? ' : accès renouvelé, ' : ' : session créée, ') + ce.length + ' compte(s), ' +
        r.associes + ' réassocié(s), ' + r.nouveaux + ' nouveau(x)' + (r.perdus ? ', ' + r.perdus + ' non retrouvé(s)' : '') +
        ', accès jusqu\'au ' + F.date(valid.slice(0, 10)));
      toast((pend.renouvelle ? 'Accès renouvelé : ' : 'Banque connectée : ') + ce.length + ' compte(s).');
      changed('connexion');
      synchro('connexion');
    });
  }

  // ------------------------------------------------------------ banques connectées
  function renderConnexions() {
    const ids = Object.keys(S.modele.connexions);
    const now = Date.now();
    if (!ids.length) { $('connexions').innerHTML = '<p class="muted">Aucune banque connectée.</p>'; return; }
    $('connexions').innerHTML = ids.map(id => {
      const cx = S.modele.connexions[id];
      const a = M.etatAcces(cx, now);
      const comptes = M.comptesDe(S, id);
      return '<div class="sess"><div class="row"><b class="grow">' + esc(cx.banque) + ' <span class="chip">' + esc(cx.pays) + '</span></b></div>' +
        '<p class="muted">' + (a === 'expire' ? '<span class="bad">Accès expiré le ' + esc(F.date(cx.valid_until.slice(0, 10))) + '</span>'
          : 'Accès jusqu\'au ' + esc(F.date((cx.valid_until || '').slice(0, 10))) + (a ? ' <span class="bad">(bientôt expiré)</span>' : '')) + '</p>' +
        (comptes.length ? '<ul class="list">' + comptes.map(c => '<li><div class="grow">' + esc(c.libelle) + '<small>' +
          esc([c.source.intitule, c.source.fin4 ? '…' + c.source.fin4 : '', c.aReassocier ? 'non retrouvé au renouvellement' : ''].filter(Boolean).join(' · ')) +
          '</small></div></li>').join('') + '</ul>' : '<p class="muted">Aucun compte.</p>') +
        '<div class="row"><button class="btn primary small" data-renouveler="' + esc(id) + '">Renouveler l\'accès</button>' +
        '<button class="btn danger small" data-del="' + esc(id) + '">Déconnecter</button></div></div>';
    }).join('');
  }
  $('connexions').addEventListener('click', ev => {
    const rb = ev.target.closest('[data-renouveler]');
    if (rb) return renouveler(rb.dataset.renouveler, rb);
    const del = ev.target.closest('[data-del]');
    if (del) return busy(del, async () => {
      if (!confirmInline(del, 'Confirmer ?')) return;
      const id = del.dataset.del, cx = S.modele.connexions[id];
      try { await client().deleteSession(id); } catch (e) { if (e.status !== 404) throw e; }
      delete S.modele.connexions[id];
      log('info', bankLabel(cx.banque) + ' : session supprimée (comptes et historique gardés)');
      changed('connexion');
    });
  });
  preparer.secBanques = o => { renderConnexions(); if (!o.rendu) { renderKey(); renderBanks(); } };

  // ------------------------------------------------------------ journal
  // 2.5.1 : « Copier le journal » ne prend que les dernières lignes de texte (un message peut en compter plusieurs) ;
  // « Tout copier » prend tout. La version reste en tête ; un journal tronqué le dit en deuxième ligne.
  const LIGNES_COPIEES = 60;
  function copierJournal(tout) {
    const L = S.journal.log.join('\n').split('\n'), tronque = !tout && L.length > LIGNES_COPIEES;
    const tete = ['Klad ' + (CFG.version || '') + ' (' + (CFG.build || 'dev') + ')'];
    if (tronque) tete.push(LIGNES_COPIEES + ' dernières lignes sur ' + L.length);
    return copy(tete.concat(tronque ? L.slice(-LIGNES_COPIEES) : L).join('\n'),
      tronque ? LIGNES_COPIEES + ' dernières lignes copiées.' : 'Journal copié en entier.');
  }
  $('btnCopyLog').addEventListener('click', () => copierJournal(false));
  $('btnCopyLogTout').addEventListener('click', () => copierJournal(true));
  // 1.3.2 : vider le journal demande un second appui (« Confirmer ? ») et reste annulable
  $('btnClearLog').addEventListener('click', ev => {
    const b = ev.currentTarget;
    if (!S) return;
    // 1.3.3 : « Confirmer ? » en rouge (action qui efface)
    if (!confirmInline(b, 'Confirmer ?')) { b.classList.add('danger'); setTimeout(() => b.classList.remove('danger'), 4000); return; }
    b.dataset.armed = ''; b.textContent = 'Vider'; b.classList.remove('danger');
    const avant = S.journal.log.slice();
    S.journal.log = []; saveLog(); renderLog();
    toastAnnuler('Journal vidé.', () => { S.journal.log = avant.concat(S.journal.log); saveLog(); renderLog(); });
  });
  $('logAnnuler').addEventListener('click', e => {
    if (!e.target.closest('[data-annuler-doublons]') || !S || !window.KladMigrations.annulerDoublons(S, Date.now())) return;
    log('ok', 'Doublons remis (retrait annulé).');
    toast('Opérations remises.');
    changed('ops');
    renderLog();
  });
  preparer.secLog = () => renderLog();

  // ------------------------------------------------------------ ouverture (après déverrouillage) et premier plan
  // ouvertures : fonctions appelées au déverrouillage et à chaque retour au premier plan, appli déverrouillée
  // (résumé Grafit : l'ancienneté des relevés et les jours restants évoluent avec le temps).
  const ouvertures = [];
  function premierPlan() {
    if (!S) return;
    ouvertures.forEach(fn => { try { fn(); } catch (e) { /* un abonné défaillant ne bloque pas les autres */ } });
  }

  $('ver').textContent = 'v' + (CFG.version || 'dev') + (isNative ? '' : ' · navigateur');
  // trois appuis sur le numéro de version : mode démo (0.10.10)
  if (AF.surVersion) ['ver', 'majVer'].forEach(id => { if ($(id)) AF.surVersion($(id), () => S); });

  function open(state, h) {
    S = state; hooks = h || {}; CTX = null; BCTX = null;
    if (!S.cle.redirectUrl) S.cle.redirectUrl = defaultRedirect();
    // nettoie les autorisations restées en suspens plus d'une heure
    Object.keys(S.modele.pending).forEach(k => { if (Date.now() - (S.modele.pending[k].ts || 0) > 3600e3) delete S.modele.pending[k]; });
    save();
    vue = 'accueil'; scope = 'perso'; apCote = 'moi';
    montrer('accueil', { rendre: false, haut: true });
    // 0.10.6 : l'Accueil est dessiné d'abord ; le reste (autres écrans, résumé Grafit, reprise, synchro) après le premier affichage
    renderHaut();
    chrome();
    const s0 = S;
    const ensuite = () => {
      if (S !== s0) return;
      rendus.forEach(fn => { try { fn({}); } catch (e) { log('err', 'Affichage : ' + (e.message || e)); } });
      premierPlan();
      preparerClassement(S);
      if (KladSync.aFaire(S, Date.now())) synchro('auto');
    };
    if (window.requestAnimationFrame) requestAnimationFrame(() => setTimeout(ensuite, 0)); else setTimeout(ensuite, 0);
  }

  // Première ouverture de la 0.5 : classement repris du carnet (déjà importé), date de départ des opérations vues.
  async function preparerClassement(s0) {
    try {
      let modifie = false;          // 0.10.6 : nouvel affichage seulement si quelque chose a changé
      if (!s0.classement && s0.carnet != null && window.KladCarnet.utilisable(s0.carnet)) {
        modifie = true;
        const r = await window.KladCarnet.convertir(s0, s0.carnet, { now: Date.now() });
        if (S !== s0) return;
        log('ok', 'Classement repris de l\'ancienne version : ' + r.categories + ' catégorie(s), ' + r.base + ' règle(s) de base, ' + r.regles +
          ' règle(s), ' + r.correctionsRetrouvees + '/' + r.corrections + ' correction(s), ' + r.vuesRetrouvees + '/' + r.vues + ' opération(s) cochée(s).');
        toast('Classement repris de l\'ancienne version.');
      }
      if (S !== s0) return;
      const init = KC.initialiserVues(s0, Date.now());
      if (!s0.classement) { KC.donnees(s0); modifie = true; }
      // Première ouverture de la 0.6 : budget, contrats et virements repris du carnet (le carnet reste intact).
      let bud = false;
      if (!s0.budget && s0.carnet != null && window.KladBudget) {
        try {
          const r = window.KladBudget.importer(s0, s0.carnet, { now: Date.now(), renommer: window.KladCarnet.renommeur(s0.carnet) });
          log('ok', 'Budget repris de l\'ancienne version : ' + r.postes + ' poste(s), ' + r.contrats + ' contrat(s), ' + r.virements + ' virement(s).');
          bud = true;
        } catch (e) { log('err', 'Budget : ' + (e.message || e)); }
      }
      // 0.7 : appels de fonds et équilibre du compte commun repris du carnet (une fois, y compris depuis la 0.6).
      if (s0.budget && (s0.budget.v || 1) < 2 && s0.carnet != null && window.KladCommun) {
        try {
          const r = window.KladCommun.importer(s0, s0.carnet);
          if (r) log('ok', 'Compte commun repris de l\'ancienne version : ' + r.appels + ' copropriété(s) avec appels de fonds, ' + r.equipements + ' dépense(s) d\'équipement ajoutée(s).');
          bud = true;
        } catch (e) { log('err', 'Compte commun : ' + (e.message || e)); }
      }
      // 0.8 : impôts, taxe foncière, épargne, livret et points « fait » repris du carnet (une fois).
      if (s0.budget && (s0.budget.v || 1) < 3 && s0.carnet != null && window.KladFisc) {
        try {
          const r = window.KladFisc.importer(s0, s0.carnet);
          if (r) log('ok', 'Impôts et épargne repris de l\'ancienne version : ' + r.avis + ' avis, ' + r.bulletins + ' bulletin(s).');
          bud = true;
        } catch (e) { log('err', 'Impôts : ' + (e.message || e)); }
      }
      // 0.9.3 : données figées de l'ancienne version (« _payload » du fichier de reprise) qui n'avaient pas été lues.
      if (window.KladMigrations && !window.KladMigrations.faite(s0) && s0.carnet != null) {
        try {
          const r = await window.KladMigrations.payload(s0, Date.now());
          if (S !== s0) return;
          if (r) {
            log('ok', 'Réglages de l\'ancienne version complétés : ' + r.base + ' règle(s) de base, ' + r.categories + ' catégorie(s) ajoutée(s), ' + r.postes +
              ' poste(s) de budget ajouté(s), ' + r.revprev + ' mois de revenu prévu, ' + r.eqops + ' mouvement(s) d\'équilibre, ' + r.ecartees + ' crédit(s) de règlement de carte retiré(s).');
            if (r.change) toast('Mise à jour des réglages : classement, budget et équilibre complétés depuis l\'ancienne version.');
            bud = true;
          }
        } catch (e) { log('err', 'Mise à jour des réglages : ' + (e.message || e)); }
      }
      // 0.10.7 : une icône pour chaque catégorie (proposée d'après le nom ; les icônes déjà présentes sont gardées).
      if (window.KladMigrations && window.KladMigrations.icones && s0.classement) {
        try {
          const r = window.KladMigrations.icones(s0, Date.now());
          if (r && r.n) { log('ok', 'Icônes : ' + r.n + ' catégorie(s) sans icône en ont reçu une (modifiable dans Plus › Classement).'); modifie = true; }
        } catch (e) { log('err', 'Icônes : ' + (e.message || e)); }
      }
      // 0.10.9 : tout en icônes dessinées (émojis d'office et repris remplacés par l'icône la plus proche ; couleur gardée).
      if (window.KladMigrations && window.KladMigrations.dessins && s0.classement) {
        try {
          const r = window.KladMigrations.dessins(s0, Date.now());
          if (r && r.n) { log('ok', 'Icônes : ' + r.n + ' émoji(s) de catégorie remplacé(s) par une icône dessinée (modifiable dans Plus › Classement).'); modifie = true; }
        } catch (e) { log('err', 'Icônes dessinées : ' + (e.message || e)); }
      }
      // 1.1.2 : une même opération bancaire enregistrée deux fois (relue avec une référence) : la première version
      // est retirée, une fois ; annulable 7 jours depuis Plus › Journal.
      if (window.KladMigrations && window.KladMigrations.doublons) {
        try {
          const r = window.KladMigrations.doublons(s0, Date.now());
          if (r && r.n) { log('ok', r.n + ' doublon(s) retiré(s) (opération lue deux fois par la banque) ; annulable 7 jours depuis Plus › Journal.'); modifie = true; }
        } catch (e) { log('err', 'Doublons : ' + (e.message || e)); }
      }
      // 1.3.2 : historique bancaire relu une fois (opérations retirées à tort avant la 1.3.2), à la prochaine synchro
      if (window.KladMigrations && window.KladMigrations.relecture) {
        try {
          const r = window.KladMigrations.relecture(s0, Date.now());
          if (r && r.n) { log('info', r.n + ' compte(s) : historique bancaire relu à la prochaine synchro (opérations retirées à tort remises si la banque les renvoie).'); modifie = true; }
        } catch (e) { log('err', 'Relecture : ' + (e.message || e)); }
      }
      // 1.3.2 : début du suivi des avances au commun (coffre passé par la 1.3.0), une fois
      if (window.KladMigrations && window.KladMigrations.debutAvances) {
        try {
          const r = window.KladMigrations.debutAvances(s0, Date.now());
          if (r && r.pose) { log('ok', 'Commun : avances comptées dans l\'équilibre à partir du 01/10/2026 ; avant, classement d\'origine (Réglages › Personnes du commun).'); modifie = true; }
        } catch (e) { log('err', 'Suivi des avances : ' + (e.message || e)); }
      }
      if (init || modifie || bud) changed('classement');
    } catch (e) { log('err', 'Classement : ' + (e.message || e)); }
  }

  // Mode démo (KladAffichage) : état d'avant gardé en entrant, rendu en sortant (rien n'a été enregistré entre-temps).
  function demoDebut() {
    if (!S) return;
    const j = S.journal; S.journal = undefined;
    try { demoAvant = JSON.stringify(S); } finally { S.journal = j; }
    demoTouche = false;
  }
  function demoFin() {
    const avant = demoAvant;
    demoAvant = null;
    if (!S || !avant || !demoTouche) { demoTouche = false; return; }
    const j = S.journal;
    for (const k of Object.keys(S)) delete S[k];
    Object.assign(S, JSON.parse(avant));
    S.journal = j;
    demoTouche = false; CTX = null; BCTX = null; opCourante = null;
    log('info', 'Mode démo : changements faits pendant la démo annulés.');
  }

  // Verrouillage : l'état et tout ce qui était affiché sont effacés.
  function close() {
    // 0.10.9 : le verrouillage quitte le mode démo (captures d'écran de nouveau interdites)
    if (AF.demoActif && AF.demoActif()) AF.arreterDemo({ sansRendu: true });
    S = null; hooks = {}; bankList = []; handled = {}; opsListe = []; opsFin = 0; CTX = null; BCTX = null; cls = null; opCourante = null;
    filtre.cat = ''; filtre.nonVues = false; filtre.compte = ''; tri = null; annulerGeste(); retourDe = {};
    fermerVolet(true);
    cacherToast();
    ['view-accueil', 'ravCorps', 'app-hero', 'bal-panel', 'app-seen', 'av-zone', 'tx', 'tx-suite', 'app-chips', 'cyc-nav', 'sv-bar', 'sv-eq', 'appart-corps', 'cm-tres', 'actions', 'rav-m', 'cm-plan', 'budget-main', 'tend-panel', 'ctr-zone',
      'view-impots', 'view-epargne', 'imp-panel', 'sauvState', 'plusCorps', 'connexions', 'banks', 'appInfo', 'keyState', 'log', 'listeComptes', 'formCompte',
      'repriseApercu', 'repriseEtat', 'reglBudgetCorps', 'importerCorps', 'reglagesCorps', 'reglThemeCorps', 'reglAvanceCorps', 'syncDetail', 'opDetail', 'clsCorps', 'ehCorps', 'classementCorps', 'iconeCorps', 'posteCorps', 'ajoutCorps', 'virementsCorps', 'obsCorps', 'controleCorps', 'extrasCorps', 'claudeCorps', 'diagAffCorps', 'tri-scope', 'tri-pile', 'tri-n', 'tri-note', 'tri-live']
      .forEach(id => { const e = $(id); if (e) e.textContent = ''; });
    $('tb-badge').hidden = true;
    ['appId', 'pemText', 'redirectUrl', 'pemFile', 'bankSearch', 'q'].forEach(id => { $(id).value = ''; });
    renderPastille(); $('ah-e').textContent = '';
  }

  window.KladApp = {
    open, close, handleReturn, log, toast, toastAnnuler, copy, confirmInline, busy, changed, synchro, montrer, ouvertures, premierPlan,
    ouvrirVolet, fermerVolet, retourVolet, preparer, fermetures, rendus, rendre, redessiner, renderHaut, chrome, vue: () => vue, scope: () => scope, periode, choisirPeriode, versOps, etat: () => S, hooks: () => hooks, esc, isNative,
    ctx, budget, extras, infoSauvegarde, infoMaj, renouveler, ouvrirOp, trouverOp, trier, demoDebut, demoFin, ouvrirClasser,
    // 2.3.0 : nombre « à vérifier » (pastille « Tout »), recalculé (widget d'écran d'accueil)
    aVerifier: () => { if (!S) return 0; try { return Vu.compteursAVerifier(S, ctx()).tout; } catch (e) { return 0; } }
  };
})();
