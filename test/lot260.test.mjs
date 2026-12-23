// Tests du lot 2.6.0 : écran « Trier » en cartes. File = opérations comptées par la pastille ; glisser à droite (c'est
// bon), à gauche (changer), vers le haut (plus tard) et les trois boutons ; « Annuler » ; détail et retour ; volet
// « Classer » ; bords de l'écran, second doigt, défilement ; verrouillage ; mode démo ; 320 à 412 px, texte à 200 %.
// Les gestes sont de vrais contacts (CDP) : le navigateur en fait ses événements de pointeur et applique touch-action.
// Données fictives uniquement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playwright, ouvrir } from '../tools/mesures/banc.mjs';
import { reprisePersonnelle } from '../tools/mesures/donnees.mjs';
import { montantSigne } from './charge.mjs';

const SAUT = !playwright() && !process.env.KLAD_PARCOURS && 'Playwright absent';

// opérations à vérifier (mêmes calculs que la pastille), dans l'ordre attendu, et leur état
async function outils(B) {
  const { page } = B;
  const cdp = await page.context().newCDPSession(page);
  const contact = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  const carte = () => page.locator('#tri-pile .tri-k.top');
  const centre = async () => { const b = await carte().boundingBox(); return { x: b.x + b.width / 2, y: b.y + Math.min(150, b.height / 2) }; };
  // glisser depuis (x, y) de dx, dy ; fin : 'touchEnd' (relâché) ou 'touchCancel'
  async function glisser(dx, dy, o = {}) {
    const c = await centre(), x = o.x == null ? c.x : o.x, y = o.y == null ? c.y : o.y;
    await contact('touchStart', [{ x, y, id: 1 }]);
    for (let i = 1; i <= 8; i++) { await contact('touchMove', [{ x: x + dx * i / 8, y: y + dy * i / 8, id: 1 }]); await page.waitForTimeout(16); }
    if (o.doigt) {
      await contact('touchStart', [{ x: x + dx, y: y + dy, id: 1 }, { x: x - 40, y: y + 40, id: 2 }]);
      await contact('touchEnd', [{ x: x + dx, y: y + dy, id: 1 }]);
    }
    await contact(o.fin || 'touchEnd', []);
    await page.waitForTimeout(450);
  }
  const bouton = async t => { await page.locator('#tri-b [data-t="' + t + '"]').click(); await page.waitForTimeout(320); };
  const annuler = async () => { await page.locator('#toast button').click(); await page.waitForTimeout(250); };
  const etat = () => page.evaluate(() => {
    const A = window.KladApp, S = A.etat(), K = window.KladClasse, cx = A.ctx(), k = document.querySelector('#tri-pile .tri-k.top');
    return {
      vue: A.vue(), n: document.getElementById('tri-n').textContent, lb: k ? k.querySelector('.tri-lb').textContent : '',
      mt: k ? k.querySelector('.tri-mt').textContent : '', sb: k ? k.querySelector('.tri-sb').textContent : '', pr: k ? k.querySelector('.tri-pr').textContent : '',
      volet: !document.getElementById('volet').hidden, nb: window.KladVues.compteursAVerifier(S, cx),
      vues: Object.values(S.ops).flat().filter(o => K.vue(S, o)).length, regles: S.classement.regles.length
    };
  });
  // opération de la carte du dessus : premier de la file attendue qui a ce libellé, ce montant et cette date
  const laCarte = () => page.evaluate(() => {
    const A = window.KladApp, S = A.etat(), V = window.KladVues, F = window.KladFormat, k = document.querySelector('#tri-pile .tri-k.top');
    const L = V.filtrer(S, { scope: 'tout', cat: '__av' }, A.ctx());
    const o = L.find(o => k.querySelector('.tri-lb').textContent === V.libelleCourt(o.libelle) && k.querySelector('.tri-mt').textContent.endsWith(F.montant(Math.abs(o.montant))) &&
      k.querySelector('.tri-sb').textContent.startsWith(o.date.slice(8, 10) + '/' + o.date.slice(5, 7)));
    return o && { compte: o.compte, id: o.id, rang: L.indexOf(o) };
  });
  const op = c => page.evaluate(c => {
    const A = window.KladApp, o = A.trouverOp(c.compte, c.id), cx = A.ctx(), r = window.KladClasse.classer(cx, o);
    return { vue: window.KladClasse.vue(A.etat(), o), nc: r.nc, cat: r.cat, rap: !!window.KladClasse.aRapprocher(cx, o), date: o.date, montant: o.montant };
  }, c);
  const ouvrirTri = async () => { await page.locator('#app-tb [data-tab="trier"]').click(); await page.waitForTimeout(400); };
  // passe les cartes (« Plus tard ») jusqu'à celle qui répond au critère
  async function jusqua(critere, max = 250) {
    for (let i = 0; i < max; i++) { const c = await laCarte(); if (c && critere(await op(c))) return c; await bouton('plus'); }
    assert.fail('aucune carte ne répond au critère');
  }
  return { cdp, contact, carte, centre, glisser, bouton, annuler, etat, laCarte, op, ouvrirTri, jusqua };
}

test('file, carte, gestes, boutons, « Annuler », détail et retour, Classer, second doigt et bords', { skip: SAUT, timeout: 600000 }, async () => {
  const B = await ouvrir({ mobile: true, largeur: 390, reprise: reprisePersonnelle });
  try {
    const { page } = B;
    const T = await outils(B);
    await T.ouvrirTri();
    let e = await T.etat();
    assert.equal(e.vue, 'trier');
    assert.equal(await page.textContent('#ah-title'), 'Trier');
    assert.equal(await page.locator('#ah-back').isVisible(), true);
    assert.equal(await page.getAttribute('#app-tb [data-tab="trier"]', 'aria-current'), 'page');
    assert.equal(await page.getAttribute('#tri-scope [data-perimetre="tout"]', 'aria-pressed'), 'true', 's\'ouvre sur Tout');
    assert.equal(e.n, '1 / ' + e.nb.tout, 'autant de cartes que la pastille');
    assert.ok(e.nb.tout > 10, 'jeu avec des opérations à vérifier');
    const c1 = await T.laCarte();
    assert.equal(c1.rang, 0, 'la plus récente d\'abord');
    assert.ok(!montantSigne(await T.carte().innerHTML()), 'aucun montant avec un signe moins');
    assert.equal(await page.locator('#tri-pile .tri-k[aria-hidden="true"]').count(), 2, 'deux cartes derrière');
    assert.match(await page.textContent('#tri-live'), /^Opération 1 sur \d+ : .+, (débit|crédit) /);

    // chaque périmètre : même nombre que sa pastille
    for (const p of ['perso', 'commun', 'tout']) {
      await page.click('#tri-scope [data-perimetre="' + p + '"]');
      e = await T.etat();
      assert.equal(e.n, e.nb[p] ? '1 / ' + e.nb[p] : '', 'périmètre ' + p);
    }

    // glisser à droite : vue ; « Annuler » : état et carte revenus
    const simple = await T.jusqua(o => !o.nc && !o.rap && !o.vue);
    const avant = await T.etat();
    await T.glisser(150, 0);
    assert.equal((await T.op(simple)).vue, true, 'glissée à droite : vue');
    e = await T.etat();
    assert.notDeepEqual(await T.laCarte(), simple);
    assert.equal(e.nb.tout, avant.nb.tout - 1);
    assert.match(await page.textContent('#toast'), /marquée vue/);
    await T.annuler();
    assert.equal((await T.op(simple)).vue, false);
    assert.deepEqual(await T.laCarte(), simple, 'la carte revient en tête');
    assert.equal((await T.etat()).n, avant.n);

    // trop court, vers le bas, pointercancel, second doigt, départ à moins de 24 px d'un bord : rien
    const b = await T.carte().boundingBox();
    for (const [nom, dx, dy, o] of [['trop court', 60, 0], ['vers le bas', 0, 140], ['annulé par le système', 150, 0, { fin: 'touchCancel' }],
      ['second doigt', 150, 0, { doigt: true }], ['bord gauche', 170, 0, { x: b.x + 4 }], ['bord droit', -170, 0, { x: b.x + b.width - 4 }]]) {
      await T.glisser(dx, dy, o);
      e = await T.etat();
      assert.deepEqual(await T.laCarte(), simple, nom + ' : la carte reste');
      assert.equal(e.vues, avant.vues, nom + ' : rien de modifié');
      assert.equal(e.vue + e.volet, 'trierfalse', nom);
      assert.equal(await T.carte().evaluate(k => k.style.transform), '', nom + ' : carte en place');
    }

    // glisser vers le haut et « Plus tard » : rien n'est modifié, la carte passe en fin de pile
    await T.glisser(0, -150);
    assert.notDeepEqual(await T.laCarte(), simple, 'vers le haut : carte suivante');
    assert.equal((await T.etat()).vues, avant.vues);
    assert.equal((await T.etat()).n, avant.n, 'passer n\'avance pas le compte des cartes traitées');

    // appui : détail de l'opération ; Retour (flèche) : même carte
    let c = await T.laCarte();
    await T.carte().click();
    assert.equal((await T.etat()).vue, 'operation');
    assert.equal(await page.getAttribute('#app-tb [data-tab="trier"]', 'aria-current'), 'page');
    await page.click('#ah-back');
    await page.waitForTimeout(200);
    assert.equal((await T.etat()).vue, 'trier');
    assert.deepEqual(await T.laCarte(), c, 'même carte');
    await page.click('#ah-back');
    await page.waitForTimeout(200);
    assert.notEqual((await T.etat()).vue, 'trier', 'Retour quitte « Trier »');
    await T.ouvrirTri();

    // glisser à gauche : volet « Classer » ; fermé sans classer, la carte reste
    c = await T.laCarte();
    await T.glisser(-150, 0);
    assert.equal((await T.etat()).volet, true);
    assert.equal(await page.textContent('#voletTitre'), 'Classer');
    assert.equal(await page.locator('#clsCorps [data-nouvellecat]').count(), 1, '« + Nouvelle »');
    assert.match(await page.textContent('#clsN'), /^Seule cette opération/);
    await page.click('#volet [data-fermer].sh-x');
    await page.waitForTimeout(150);
    assert.deepEqual(await T.laCarte(), c);

    // non classée : « C'est bon » la marque vue, la carte reste, « Classer » s'ouvre ; classer passe à la suivante ;
    // « Annuler » remet catégorie, « vue » et carte
    const nc = await T.jusqua(o => o.nc && !o.rap && !o.vue && o.date >= '2026-09-01');
    assert.equal((await T.etat()).pr, 'Non classée');
    const n0 = (await T.etat()).n;
    await T.bouton('ok');
    assert.equal((await T.etat()).volet, true);
    assert.equal((await T.op(nc)).vue, true);
    assert.deepEqual(await T.laCarte(), nc, 'la carte est revenue en place');
    await page.locator('#clsCorps [data-cat]:not([aria-checked="true"])').first().click();
    const cat = await page.locator('#clsCorps [data-cat][aria-checked="true"]').getAttribute('data-cat');
    await page.click('#clsCorps [data-a="go"]');
    await page.waitForTimeout(350);
    let o = await T.op(nc);
    assert.deepEqual([o.cat, o.vue], [cat, true]);
    assert.notDeepEqual(await T.laCarte(), nc, 'carte suivante');
    await T.annuler();
    o = await T.op(nc);
    assert.deepEqual([o.nc, o.vue], [true, false]);
    assert.deepEqual(await T.laCarte(), nc, 'la carte revient en tête');
    assert.equal((await T.etat()).n, n0);

    // « Changer » puis classement réussi d'une opération déjà classée : vue, carte suivante
    await page.click('#tri-scope [data-perimetre="perso"]');
    await page.click('#tri-scope [data-perimetre="tout"]');
    const cl = await T.jusqua(o => !o.nc && !o.rap && !o.vue && o.montant < 0);
    await T.bouton('ch');
    await page.locator('#clsCorps [data-cat]:not([aria-checked="true"])').first().click();
    await page.click('#clsCorps [data-a="go"]');
    await page.waitForTimeout(350);
    assert.equal((await T.op(cl)).vue, true);
    assert.notDeepEqual(await T.laCarte(), cl);

    // « Classer aussi les autres » : les opérations classées par la règle sortent de la file
    await page.click('#tri-scope [data-perimetre="perso"]');
    await page.click('#tri-scope [data-perimetre="tout"]');
    // trois opérations du même marchand inconnu : deux déjà vues (à vérifier seulement parce que non classées)
    await page.evaluate(() => {
      const A = window.KladApp, S = A.etat(), c = S.modele.comptes.find(c => c.role === 'courant');
      for (const [id, vue] of [['z1', false], ['z2', true], ['z3', true]]) {
        S.ops[c.id].push({ id: c.id + ':m:' + id, compte: c.id, date: id === 'z1' ? '2026-10-28' : '2026-10-02', montant: -990, libelle: 'CB QXZWV ENSEIGNE', statut: 'comptabilisee', source: 'manuel', vue });
      }
      A.changed('ops');
    });
    await page.click('#tri-scope [data-perimetre="perso"]');
    await page.click('#tri-scope [data-perimetre="tout"]');
    await T.jusqua(o => o.nc && !o.vue && o.montant === -990);
    const t0 = (await T.etat()).nb.tout;
    await T.bouton('ch');
    await page.locator('#clsCorps [data-cat]:not([aria-checked="true"])').first().click();
    await page.click('#clsAutres');
    await page.click('#clsCorps [data-a="go"]');
    await page.waitForTimeout(350);
    e = await T.etat();
    assert.equal(e.nb.tout, t0 - 3, 'les semblables sortent aussi');
    assert.equal(e.n.split(' / ')[1], String(e.nb.tout + 1), 'total : la carte traitée et la file restante');
    assert.deepEqual(B.erreurs, []);
    const journal = await page.evaluate(() => window.KladApp.etat().journal.log.filter(l => /Tri/.test(l)).join('\n'));
    assert.match(journal, /Tri en cartes : \d+ opération\(s\)\./);
    assert.doesNotMatch(journal, /FICTI|€/);
  } finally { await B.fin(); }
});

test('« Classer une à une », cartes passées, à rapprocher, fin de file, synchro, verrouillage, mode démo', { skip: SAUT, timeout: 600000 }, async () => {
  const B = await ouvrir({ mobile: true, largeur: 390, reprise: reprisePersonnelle });
  try {
    const { page } = B;
    const T = await outils(B);
    // depuis la liste filtrée « Non classées » : seulement les non classées, sur le périmètre de la liste
    await B.operationsPerso();
    await page.locator('#app-chips [data-f="nc"]').click();
    const nNc = await page.locator('#tx .txr').count();
    const txt = await page.locator('#ops-tri button').innerText();
    assert.match(txt, /^Classer une à une \(\d+\)$/);
    await page.locator('#ops-tri button').click();
    await page.waitForTimeout(400);
    let e = await T.etat();
    assert.equal(e.vue, 'trier');
    assert.equal(await page.getAttribute('#tri-scope [data-perimetre="perso"]', 'aria-pressed'), 'true');
    assert.equal(e.n, '1 / ' + txt.match(/\d+/)[0]);
    assert.ok(nNc > 0);
    assert.equal(e.pr, 'Non classée');
    assert.match(await page.textContent('#ah-e'), /non classées?$/);
    await page.click('#ah-back');
    await page.waitForTimeout(300);
    assert.equal((await T.etat()).vue, 'operations', 'Retour à la liste');

    // cartes passées : elles reviennent, sans boucle ni blocage (trois opérations restantes)
    await page.evaluate(() => {
      const A = window.KladApp, S = A.etat(), L = window.KladVues.filtrer(S, { scope: 'tout', cat: '__av' }, A.ctx());
      const garder = L.filter(o => !window.KladClasse.aRapprocher(A.ctx(), o) && !window.KladClasse.classer(A.ctx(), o).nc).slice(0, 3);
      for (const c of Object.keys(S.ops)) S.ops[c] = S.ops[c].filter(o => garder.indexOf(o) >= 0 || !L.includes(o));
      garder.forEach(o => { o.vue = false; });
      A.changed('ops');
    });
    await T.ouvrirTri();
    assert.equal((await T.etat()).n, '1 / 3');
    const vues = [];
    for (let i = 0; i < 7; i++) { vues.push((await T.laCarte()).id); await T.bouton('plus'); }
    assert.equal(new Set(vues.slice(0, 3)).size, 3);
    assert.deepEqual(vues.slice(3, 6), vues.slice(0, 3), 'les cartes passées reviennent dans l\'ordre');
    assert.equal(await page.locator('#tri-note').isVisible(), true);

    // double appui pendant l'animation : une seule carte traitée
    await page.evaluate(() => { const b = document.querySelector('#tri-b [data-t="ok"]'); b.click(); b.click(); b.click(); });
    await page.waitForTimeout(400);
    assert.equal((await T.etat()).n, '2 / 3');
    await T.bouton('ok');
    await T.bouton('ok');
    assert.equal(await page.locator('#tri-fin').isVisible(), true);
    assert.match(await page.textContent('#tri-fin'), /Tout est trié/);
    assert.equal(await page.locator('#tri-b').isVisible(), false);
    assert.match(await page.textContent('#tri-live'), /Tout est trié/);
    await T.annuler();
    assert.equal(await page.locator('#tri-fin').isVisible(), false, '« Annuler » remet la dernière carte');
    assert.equal((await T.etat()).n, '3 / 3');
    await T.bouton('ok');
    await page.click('#tri-fin [data-t="fin"]');
    await page.waitForTimeout(300);
    assert.equal(await page.textContent('#ah-title'), 'Aperçu');

    // à rapprocher : « C'est bon » marque vue et ouvre le détail où se fait le rapprochement ; Retour : même carte
    await page.evaluate(() => {
      const A = window.KladApp, S = A.etat(), M = window.KladModele, c = S.modele.comptes.find(c => c.role === 'courant');
      const w = M.nouveauCompte(S, { libelle: 'PORTEFEUILLE FICTIF', role: 'paiement_en_ligne', prelevement: { motif: 'PFICTIF' } });
      const op = (compte, id, montant, libelle) => ({ id: compte + ':m:' + id, compte, date: '2026-10-27', montant, libelle, statut: 'comptabilisee', source: 'manuel', vue: true });
      S.ops[w.id] = [op(w.id, 'achat', -4000, 'ACHAT FICTIF')];
      S.ops[c.id].push(Object.assign(op(c.id, 'prel', -4100, 'PRLV SEPA PFICTIF'), { vue: false }));
      A.changed('ops');
    });
    await T.ouvrirTri();
    {
      const rap = await T.jusqua(o => o.rap);
      assert.equal((await T.etat()).pr, 'À rapprocher');
      await T.bouton('ok');
      assert.equal((await T.etat()).vue, 'operation');
      assert.equal(await page.locator('#opDetail [data-a="rapprocher"], #opDetail [data-a="garder"]').count() > 0, true);
      assert.equal((await T.op(rap)).vue, true);
      await page.click('#ah-back');
      await page.waitForTimeout(200);
      assert.deepEqual(await T.laCarte(), rap);
    }

    // synchro pendant le tri : la carte disparue des données n'est plus affichée ; une nouvelle entre dans la file
    await page.evaluate(() => {
      const A = window.KladApp, S = A.etat(), c = S.modele.comptes.find(c => c.role === 'courant');
      for (const k of Object.keys(S.ops)) S.ops[k] = [];
      S.ops[c.id] = [{ id: c.id + ':m:a', compte: c.id, date: '2026-10-27', montant: -1234, libelle: 'CB BOUTIQUE FICTIVE UN', statut: 'comptabilisee', source: 'manuel', vue: false }];
      A.changed('synchro');
    });
    e = await T.etat();
    assert.equal(e.lb, 'CB BOUTIQUE FICTIVE UN');
    await page.evaluate(() => {
      const A = window.KladApp, S = A.etat(), c = S.modele.comptes.find(c => c.role === 'courant');
      S.ops[c.id] = [{ id: c.id + ':m:b', compte: c.id, date: '2026-10-28', montant: 500, libelle: 'VIR AMI FICTIF', statut: 'comptabilisee', source: 'manuel', vue: false }];
      A.changed('synchro');
    });
    e = await T.etat();
    assert.equal(e.lb, 'AMI FICTIF');
    assert.match(e.mt, /^\+5,00/, 'crédit : « + »');
    assert.equal(await page.locator('#tri-pile .tri-mt.cr').count(), 1);
    assert.equal(e.nb.tout, 1);

    // mode démo : rien de réel à l'écran, et rien n'est gardé
    await page.evaluate(() => { const A = window.KladApp; window.KladAffichage.demarrerDemo(A.etat()); });
    await page.waitForTimeout(300);
    assert.doesNotMatch(await page.locator('#view-trier').innerText(), /AMI FICTIF/);
    await T.bouton('ok');
    await page.evaluate(() => { window.KladApp.fermerVolet(true); window.KladAffichage.arreterDemo(); });
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => Object.values(window.KladApp.etat().ops).flat()[0].vue), false, 'démo : lecture seule');

    // verrouillage pendant le tri (et pendant l'animation) : plus rien à l'écran, pas d'erreur
    await T.ouvrirTri();
    await page.evaluate(() => document.querySelector('#tri-b [data-t="plus"]').click());
    await B.verrouiller();
    await page.waitForSelector('.pad');
    await page.waitForTimeout(400);
    assert.equal(await page.locator('#tri-pile').textContent(), '');
    assert.equal(await page.locator('#tri-live').textContent(), '');
    await B.code();
    await page.waitForSelector('#appli:not([hidden])');
    assert.deepEqual(B.erreurs, []);
  } finally { await B.fin(); }
});

test('classement sans effet, « Rien à classer » puis bouton central, recherche, animations actives et synchro pendant la sortie', { skip: SAUT, timeout: 600000 }, async () => {
  const B = await ouvrir({ mobile: true, largeur: 390, reprise: reprisePersonnelle });
  try {
    const { page } = B;
    const T = await outils(B);
    // [libellé, montant, catégorie ou null] : seules opérations du compte courant ; un achat de portefeuille déjà vu en face
    const poser = L => page.evaluate(L => {
      const A = window.KladApp, S = A.etat(), M = window.KladModele, c = S.modele.comptes.find(c => c.role === 'courant');
      for (const k of Object.keys(S.ops)) S.ops[k] = [];
      const w = S.modele.comptes.find(x => x.libelle === 'PORTEFEUILLE FICTIF') || M.nouveauCompte(S, { libelle: 'PORTEFEUILLE FICTIF', role: 'paiement_en_ligne', prelevement: { motif: 'PFICTIF' } });
      S.ops[w.id] = [{ id: 'achat', compte: w.id, date: '2026-10-26', montant: -4100, libelle: 'ACHAT FICTIF', statut: 'comptabilisee', source: 'manuel', vue: true }];
      const cat = window.KladClasse.listeCategories(A.ctx().C)[0];
      S.ops[c.id] = L.map((x, i) => ({ id: 't' + i, compte: c.id, date: '2026-10-2' + (7 - i), montant: x[1], libelle: x[0], statut: 'comptabilisee', source: 'manuel', vue: false, categorie: x[2] ? { cat, sub: cat } : null }));
      A.changed('ops');
    }, L);
    const vues = () => page.evaluate(() => { const A = window.KladApp, S = A.etat(), c = S.modele.comptes.find(c => c.role === 'courant'); return S.ops[c.id].map(o => !!o.vue); });
    const classer = async () => {
      await page.locator('#clsCorps [data-cat]:not([aria-checked="true"])').first().click();
      await page.click('#clsCorps [data-a="go"]');
      await page.waitForTimeout(400);
    };
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    // règlement d'un achat détaillé ailleurs : classer ne change rien ; la carte reste, non vue, et c'est dit
    await poser([['PRLV PFICTIF', -4100], ['CB DEUX', -200, true], ['CB TROIS', -300, true]]);
    await T.ouvrirTri();
    const c = await T.laCarte(), n = (await T.etat()).n;
    await T.bouton('ch');
    await classer();
    assert.match(await page.textContent('#toast'), /Rien de changé/);
    assert.deepEqual(await vues(), [false, false, false], 'classement sans effet : pas marquée vue');
    assert.deepEqual(await T.laCarte(), c, 'la carte reste');
    assert.equal((await T.etat()).n, n);
    const boite = await page.locator('#toast').boundingBox();
    assert.ok(boite.width > 300 && boite.x >= 0 && boite.x + boite.width <= 390, 'message sur la largeur de l\'écran : ' + JSON.stringify(boite));

    // animations actives : l'opération remplacée par une synchro pendant que la carte sort est bien marquée vue
    await T.bouton('ok');
    assert.deepEqual(await vues(), [true, false, false]);
    await page.evaluate(() => {
      document.querySelector('#tri-b [data-t="ok"]').click();
      const S = window.KladApp.etat();
      for (const k of Object.keys(S.ops)) S.ops[k] = S.ops[k].map(o => Object.assign({}, o));
      window.KladApp.changed('synchro');
    });
    await page.waitForTimeout(450);
    assert.deepEqual(await vues(), [true, true, false]);
    assert.equal((await T.etat()).n, '3 / 3');
    await T.annuler();
    assert.deepEqual(await vues(), [true, false, false]);

    // « Classer une à une » fini : « Rien à classer » ; le bouton central ouvre ce qui reste à vérifier, retour inchangé
    await poser([['CB QXZWV INCONNU', -100], ['CB DEUX', -200, true]]);
    await page.click('#ah-back');
    await B.operationsPerso();
    await page.locator('#app-chips [data-f="nc"]').click();
    assert.equal(await page.locator('#ops-tri button').innerText(), 'Classer une à une (1)');
    await page.fill('#q', 'QXZWV');
    await page.waitForTimeout(500);
    assert.equal(await page.locator('#ops-tri').isVisible(), false, 'recherche en cours : pas de tri, qui ne la suivrait pas');
    await page.fill('#q', '');
    await page.waitForTimeout(500);
    await page.locator('#ops-tri button').click();
    await page.waitForTimeout(400);
    await T.bouton('ch');
    await classer();
    assert.equal(await page.textContent('#ah-e'), 'Rien à classer');
    assert.match(await page.locator('#tri-fin').innerText(), /Tout est classé/);
    await T.ouvrirTri();
    assert.equal((await T.etat()).n, '1 / 1');
    assert.equal(await page.textContent('#ah-e'), '1 opération à vérifier');
    await page.click('#ah-back');
    await page.waitForTimeout(300);
    assert.equal((await T.etat()).vue, 'operations');
    assert.deepEqual(B.erreurs, []);
  } finally { await B.fin(); }
});

test('accessibilité : boutons de 48 px et nommés, rien ne déborde de 320 à 412 px avec le texte à 100, 150 et 200 %, animations respectées', { skip: SAUT, timeout: 600000 }, async () => {
  const B = await ouvrir({ mobile: true, largeur: 390, reprise: reprisePersonnelle });
  try {
    const { page } = B;
    const T = await outils(B);
    await T.ouvrirTri();
    assert.deepEqual(await page.locator('#tri-b button').evaluateAll(L => L.map(b => b.innerText.replace(/[←→\s]+/g, ' ').trim())), ['Changer', 'Plus tard', 'C\'est bon']);
    for (const [l, h] of [[320, 640], [360, 780], [412, 915]]) {
      await page.setViewportSize({ width: l, height: h });
      for (const pc of [100, 150, 200]) {
        await B.texte(pc);
        const r = await page.evaluate(() => {
          window.scrollTo(0, 0);
          const tb = document.getElementById('app-tb').getBoundingClientRect(), k = document.querySelector('.tri-k.top').getBoundingClientRect();
          const dehors = [...document.querySelectorAll('.tri-k.top > :not(.tri-st):not(.sr), #tri-b button, #tri-h > *')].filter(el => { const b = el.getBoundingClientRect(); return b.width && (b.left < -1 || b.right > window.innerWidth + 1); }).map(el => el.className || el.textContent);
          return {
            page: document.documentElement.scrollWidth <= window.innerWidth, dehors, carte: k.left >= 0 && k.right <= window.innerWidth,
            boutons: [...document.querySelectorAll('#tri-b button')].map(b => { const x = b.getBoundingClientRect(); return x.width >= 48 && x.height >= 48 && x.bottom <= tb.top + 1 && x.top >= 0; })
          };
        });
        assert.deepEqual(r, { page: true, dehors: [], carte: true, boutons: [true, true, true] }, l + ' px, texte ' + pc + ' %');
      }
    }
    await B.texte(100);
    await page.setViewportSize({ width: 390, height: 844 });
    // « réduire les animations » (réglage du banc) : la carte ne bouge pas sous le doigt, le tampon s'affiche
    const c = await T.centre();
    await T.contact('touchStart', [{ x: c.x, y: c.y }]);
    for (let i = 1; i <= 6; i++) await T.contact('touchMove', [{ x: c.x + 20 * i, y: c.y }]);
    await page.waitForTimeout(100);
    assert.deepEqual(await T.carte().evaluate(k => [k.style.transform, k.querySelector('.tri-st.ok').style.opacity]), ['', '1']);
    await T.contact('touchCancel', []);
    // sans ce réglage : la carte suit le doigt, puis revient
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await T.contact('touchStart', [{ x: c.x, y: c.y }]);
    for (let i = 1; i <= 6; i++) await T.contact('touchMove', [{ x: c.x - 20 * i, y: c.y }]);
    await page.waitForTimeout(100);
    assert.match(await T.carte().evaluate(k => k.style.transform), /translate\(-1\d\dpx, 0px\) rotate/);
    await T.contact('touchCancel', []);
    await page.waitForTimeout(100);
    assert.equal(await T.carte().evaluate(k => k.style.transform), '');
    // au clavier : Entrée sur la carte ouvre le détail
    await T.carte().press('Enter');
    assert.equal((await T.etat()).vue, 'operation');
    assert.deepEqual(B.erreurs, []);
  } finally { await B.fin(); }
});
