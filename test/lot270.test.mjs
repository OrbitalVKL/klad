// Tests du lot 2.7.0 : « Grosses échéances » (échéances ponctuelles). Unitaires (dates, reconnaissance, double compte,
// provision, reste à vivre, enveloppe, Grafit), non-régression sans échéance (mêmes objets que la version précédente,
// au centime), et parcours dans Chromium. Données fictives uniquement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { json, montantSigne } from './charge.mjs';
import { outils, etatDepuisReprise, empreintes } from './jeux.mjs';
import { repriseMesures, reprisePersonnelle } from '../tools/mesures/donnees.mjs';
import { playwright, ouvrir } from '../tools/mesures/banc.mjs';

const AUJ = '2026-10-28', NOW = Date.parse(AUJ + 'T10:00:00Z');
const RACINE = new URL('..', import.meta.url).pathname;
const REF = JSON.parse(fs.readFileSync(new URL('./references/sans-echeance-2.6.0.json', import.meta.url)));
const SAUT = !playwright() && !process.env.KLAD_PARCOURS && 'Playwright absent';

const X = outils(['ponctuelles.js', 'ui.js', 'vues.js', 'vponctuelles.js']);
const KP = X.KladPonctuelles, KC = X.KladCommun, KB = X.KladBudget, M = X.KladModele, VP = X.KladVuesPonctuelles;
const ctx = (S, now = NOW, Y = X) => Y.KladBudget.contexte(S, now, Y.KladClasse.contexte(S, now));
const etatFictif = () => etatDepuisReprise(X, repriseMesures(AUJ), NOW);
const commun = S => S.modele.comptes.find(c => c.role === 'commun').id;
const courant = S => S.modele.comptes.find(c => c.role === 'courant').id;
let nOp = 0;
function op(S, compte, date, montant, libelle) {
  const o = { id: compte + ':m:e' + (++nOp), compte, date, montant, libelle, statut: 'comptabilisee', source: 'manuel', vue: true };
  S.ops[compte].push(o);
  return o;
}
const ech = (S, o) => {
  const an = o.an || 2026, montant = o.montant || 76300;
  const e = Object.assign({ type: 'fonciere', an, etat: 'estimee', payeur: 'commun', partage: { mode: 'moitie' } }, o);
  if (!e.dates) e.dates = KP.datesDOffice(e.type, an, montant, AUJ);
  delete e.montant;
  return KP.enregistrer(S, e).id;
};

test('dates d\'office, jours ouvrés, répartition au centime, redistribution', () => {
  assert.deepEqual(json(KP.datesDOffice('impot', 2027, 124000, AUJ)),
    [{ date: '2027-09-27', montant: 31000 }, { date: '2027-10-25', montant: 31000 }, { date: '2027-11-25', montant: 31000 }, { date: '2027-12-27', montant: 31000 }]);
  assert.deepEqual(json(KP.datesDOffice('impot', 2026, 30000, AUJ)), [{ date: '2026-09-25', montant: 30000 }]);
  assert.deepEqual(json(KP.datesDOffice('impot', 2026, 100001, AUJ)).map(d => d.montant), [25001, 25000, 25000, 25000]);
  assert.deepEqual(json(KP.datesDOffice('fonciere', 2027, 77400, AUJ)), [{ date: '2027-10-15', montant: 77400 }]);
  assert.deepEqual(json(KP.datesDOffice('appel', 2026, 50000, AUJ)), [{ date: '2026-11-27', montant: 50000 }]);
  // dates non retouchées : reproposées ; retouchées : gardées, le total suit le montant
  const d = KP.datesDOffice('impot', 2027, 124000, AUJ);
  assert.equal(KP.redistribuer('impot', 2027, 20000, d, false, AUJ).length, 1);
  const r = json(KP.redistribuer('impot', 2027, 130000, d, true, AUJ));
  assert.equal(r.length, 4);
  assert.equal(r.reduce((t, x) => t + x.montant, 0), 130000);
  assert.deepEqual(r.map(x => x.date), json(d).map(x => x.date));
});

test('paiement reconnu : libellé, montant, fenêtre, une opération pour une date ; rattachement à la main', async () => {
  const S = await etatFictif(), c = commun(S);
  const a = ech(S, {}), b = ech(S, {});
  op(S, c, '2026-10-02', -30000, 'PRLV FONCIA SYNDIC FICTIF');
  let B = ctx(S);
  assert.equal(KP.etat(B, a).payee, false, 'FONCIA n\'est pas la taxe foncière');
  assert.equal(KP.etat(B, a).retard.date, '2026-10-15', 'passée sans paiement : reste à traiter');
  const o = op(S, c, '2026-10-20', -76300, 'PRLV DGFIP TAXE FONCIERE FICTIVE');
  B = ctx(S);
  assert.equal(KP.etats(B).filter(s => s.payee).length, 1, 'une opération ne règle qu\'une date');
  // charges : jamais automatique, rattachement à la main
  const h = ech(S, { type: 'charges', label: 'Régularisation fictive', montant: 30000, dates: [{ date: '2026-10-05', montant: 30000 }] });
  B = ctx(S);
  assert.equal(KP.etat(B, h).payee, false);
  const cand = KP.candidats(B, h, 0);
  assert.equal(cand[0].label, 'PRLV FONCIA SYNDIC FICTIF', 'montant le plus proche en premier');
  const avant = KP.payer(S, h, 0, KP.cle(cand[0]));
  assert.equal(KP.etat(ctx(S), h).payee, true);
  KP.annuler(S, avant);
  assert.equal(KP.etat(ctx(S), h).payee, false);
  // détachée (« non ») : plus de rattachement automatique
  const paye = KP.etat(ctx(S), a).payee ? a : b;
  KP.payer(S, paye, 0, 'non');
  assert.equal(KP.etat(ctx(S), paye).payee, false);
  assert.ok(o);
  // hors fenêtre
  const S2 = await etatFictif(), e = ech(S2, { an: 2027 });
  op(S2, commun(S2), '2026-10-20', -76300, 'PRLV TAXE FONCIERE FICTIVE');
  assert.equal(KP.etat(ctx(S2), e).payee, false);
});

test('solde d\'impôt : motif et montant proche (15 % si estimé, 2 € sur avis)', async () => {
  for (const [etat, montant, attendu] of [['estimee', 33000, true], ['avis', 33000, false], ['avis', 31100, true], ['estimee', 50000, false]]) {
    const S = await etatFictif();
    const e = ech(S, { type: 'impot', etat, dates: [{ date: '2026-09-25', montant: 31000 }] });
    op(S, commun(S), '2026-09-28', -montant, 'PRLV DIRECTION GENERALE DES FINANCES PUBLIQUES');
    assert.equal(KP.etat(ctx(S), e).payee, attendu, etat + ' ' + montant);
  }
  const S = await etatFictif();
  const e = ech(S, { type: 'impot', dates: [{ date: '2026-09-25', montant: 31000 }] });
  op(S, commun(S), '2026-09-28', -31000, 'PRLV DGFIP IMPOT A LA SOURCE');
  assert.equal(KP.etat(ctx(S), e).payee, false, 'prélèvement à la source exclu');
});

test('trésorerie et échéances : comptées une fois ; ligne « Taxe foncière » du budget remplacée', async () => {
  const S = await etatFictif();
  S.budget.plan.commun['f|Taxe foncière'] = { on: true, amt: 6358, per: 12, ech: 76300 };
  const sans = json(KC.tresorerie(ctx(S)));
  const lignes = sans.ev.filter(e => e.key === 'f|Taxe foncière');
  assert.ok(lignes.length, 'la ligne du budget prévoit une occurrence');
  const an = +lignes[0].m.slice(0, 4);
  const id = ech(S, { an, dates: [{ date: an + '-12-15', montant: 80000 }] });
  const B = ctx(S), avec = json(KC.tresorerie(B));
  assert.equal(avec.ev.filter(e => e.key === 'f|Taxe foncière' && e.m.slice(0, 4) === String(an)).length, 0, 'pas de double compte');
  assert.equal(avec.ev.filter(e => e.ponct === id).length, 1);
  assert.equal(avec.ev.filter(e => e.ponct === id)[0].v, -80000);
  assert.deepEqual(avec.ev.filter(e => !e.ponct), sans.ev.filter(e => !(e.key === 'f|Taxe foncière' && e.m.slice(0, 4) === String(an))), 'rien d\'autre ne change');
  assert.equal(KB.echeances(B, 120).filter(e => e.sorte === 'ponctuelle').length, 1);
  // au-delà de 12 mois : listée à part, non comptée
  ech(S, { type: 'autre', label: 'Échéance lointaine fictive', an: 2028, dates: [{ date: '2028-03-01', montant: 10000 }] });
  const C = json(KC.tresorerie(ctx(S)));
  assert.equal(C.auDela.length, 1);
  assert.equal(C.months[11].end, avec.months[11].end);
  // payeur perso : pas dans la trésorerie du commun
  const P = await etatFictif(), t0 = json(KC.tresorerie(ctx(P)));
  ech(P, { payeur: 'perso', an: 2027 });
  assert.deepEqual(json(KC.tresorerie(ctx(P))).ev, t0.ev);
});

test('provision : mois entiers, de côté, arrondi à l\'euro supérieur, couverte, date passée', () => {
  const d = [{ date: '2027-09-27', montant: 62000 }, { date: '2027-10-25', montant: 62000 }];
  assert.deepEqual(json(KP.calculProvision(AUJ, d, 0)), { restant: 124000, cote: 0, mois: 10, parMois: 12400 });
  assert.equal(KP.calculProvision(AUJ, d, 14001).parMois, 11000);
  assert.equal(KP.calculProvision(AUJ, d, 124000).parMois, 0);
  assert.equal(KP.calculProvision(AUJ, [{ date: '2026-11-01', montant: 500 }], 0).mois, 1);
  assert.equal(KP.calculProvision(AUJ, [{ date: '2026-10-01', montant: 500 }], 0), null);
});

test('reste à vivre : seulement une échéance perso non payée du cycle en cours', async () => {
  const S = await etatFictif();
  const rav = () => json(KB.suivi(ctx(S), 'perso', null).rav);
  const r0 = rav();
  ech(S, { type: 'autre', label: 'Hors cycle fictif', dates: [{ date: '2027-03-01', montant: 20000 }] , payeur: 'perso' });
  ech(S, { type: 'autre', label: 'Commune fictive', dates: [{ date: '2026-11-10', montant: 20000 }] });
  assert.deepEqual(rav(), r0, 'hors cycle ou payée par le commun : rien');
  const id = ech(S, { type: 'autre', label: 'Perso fictive', dates: [{ date: '2026-11-10', montant: 20000 }], payeur: 'perso' });
  const r1 = rav();
  assert.equal(r1.comptes.fixes, r0.comptes.fixes + 20000);
  assert.equal(r1.comptes.reste, r0.comptes.reste - 20000);
  assert.equal(r1.poche.avenir, r0.poche.avenir + 20000);
  assert.equal(r1.budget.reste, r0.budget.reste, '« dernier salaire » inchangé avant le paiement');
  KP.payer(S, id, 0, 'main');
  assert.deepEqual(rav(), r0, 'payée : elle ne compte plus en plus de l\'opération');
});

test('enveloppe « Échéance » : mise de côté, paiement qui en sort, échéance supprimée', async () => {
  const S = await etatFictif(), c = commun(S);
  const id = ech(S, { type: 'fonciere', an: 2027 });
  const v = op(S, c, '2026-10-20', 30000, 'VIR PERSONNE A MISE DE COTE');
  KC.affecter(v, { k: 'echeance', ech: id });
  let B = ctx(S);
  const env = KC.enveloppes(B).liste.find(e => e.cle === 'echeance|' + id);
  assert.equal(env.reste, 30000);
  assert.match(env.nom, /Échéance Taxe foncière 2027/i);
  assert.equal(KP.deCote(B).get(id), 30000);
  assert.equal(KP.provision(B, id).cote, 30000);
  assert.ok(KC.decomposition(B));
  assert.ok(KC.equilibre(B));
  KP.supprimer(S, id);
  B = ctx(S);
  assert.equal(KC.enveloppes(B).liste.find(e => e.cle === 'echeance|' + id).nom, 'Échéance');
  assert.ok(KC.statuts(B).size);
});

test('export et import : les échéances survivent ; résumé Grafit sans libellé libre', async () => {
  const S = await etatFictif();
  const libre = 'Ravalement fictif Zébulon';
  ech(S, { type: 'appel', label: libre, dates: [{ date: '2026-11-05', montant: 45600 }] });
  const copie = JSON.parse(JSON.stringify(S));
  assert.equal(KP.liste(copie).length, 1);
  KB.importer(copie, copie.carnet, { now: NOW });
  KC.importer(copie, copie.carnet);
  X.KladFisc.importer(copie, copie.carnet);
  assert.deepEqual(json(KP.liste(copie)), json(KP.liste(S)), 'la reprise n\'efface rien');
  const r = JSON.stringify(X.KladResume.construire(S, NOW));
  assert.ok(!r.includes(libre) && !r.includes('Zébulon') && !r.includes('Ravalement'));
  assert.match(r, /Appel exceptionnel/i);
});

test('avis de taxe foncière : remplace l\'estimation, annulable', async () => {
  const S = await etatFictif(), id = ech(S, { an: 2027 });
  const r = KP.avisFoncier(S, 2027, 81200);
  assert.deepEqual([KP.trouver(S, id).montant, KP.trouver(S, id).etat], [81200, 'avis']);
  assert.equal(KP.avisFoncier(S, 2027, 90000), null, 'un avis saisi sur la fiche n\'est pas écrasé');
  KP.annuler(S, r.avant);
  assert.equal(KP.trouver(S, id).etat, 'estimee');
});

// ------------------------------------------------------------ non-régression : sans échéance, mêmes objets qu'en 2.6.0
// Références figées (empreintes par objet), calculées avec les scripts de la 2.6.0 sur les mêmes jeux fictifs.
test('sans échéance : trésorerie, échéances, reste à vivre, enveloppes, statuts et résumé identiques à la 2.6.0', { timeout: 120000 }, async () => {
  assert.equal(REF.version, '2.6.0');
  assert.equal(REF.date, AUJ);
  for (const [nom, jeu] of [['mesures', repriseMesures], ['personnel', reprisePersonnelle]]) {
    const S = await etatDepuisReprise(X, jeu(AUJ), NOW);
    const texte = JSON.stringify(S);
    assert.deepEqual(empreintes(X, JSON.parse(texte), NOW), REF[nom], nom);
    const vide = JSON.parse(texte);
    vide.budget.ponctuelles = [];
    assert.deepEqual(empreintes(X, vide, NOW), REF[nom], nom + ', liste vide');
  }
});

// ------------------------------------------------------------ corrections après relecture
// Enregistre comme la fiche (contexte fourni : les paiements reconnus sont figés).
const enr = (S, o) => KP.enregistrer(S, Object.assign({ type: 'impot', an: 2026, etat: 'estimee', payeur: 'commun', partage: { mode: 'moitie' } }, o), ctx(S)).id;
const lire = (S, id) => json(KP.trouver(S, id));
const vue = (S, id) => KP.etat(ctx(S), id);
// Brouillon de fiche, comme l'ouvre ecranponctuelles.js.
function brouillon(S, id) {
  const e = json(KP.figer(ctx(S), KP.trouver(S, id)));
  return { id: e.id, type: e.type, label: e.label, an: e.an, etat: e.etat, montant: e.montant, texte: X.KladFormat.versSaisie(e.montant), dates: e.dates, payeur: e.payeur, mode: 'moitie', pg: 50, retouche: !!e.retouche };
}
const saisir = (b, texte) => {
  const v = X.KladFormat.saisie(texte);
  b.texte = texte;
  if (v != null) { b.montant = v; b.dates = json(KP.redistribuer(b.type, b.an, v, b.dates, b.retouche, AUJ)); }
  return b;
};
const IMPOT = 'PRLV DGFIP IMPOT REVENU';
async function deuxPayees() {
  const S = await etatFictif(), c = commun(S);
  const id = enr(S, { montant: 124000, dates: KP.datesDOffice('impot', 2026, 124000, AUJ) });
  op(S, c, '2026-09-25', -31000, IMPOT);
  op(S, c, '2026-10-26', -31000, IMPOT);
  return { S, c, id };
}

test('1. paiements reconnus figés à l\'enregistrement : avis, montant et année ne les perdent pas', async () => {
  const { S, id } = await deuxPayees();
  const b = saisir(brouillon(S, id), '1300');
  b.etat = 'avis';
  assert.deepEqual(b.dates.map(d => d.montant), [31000, 31000, 34000, 34000], 'seul le reste est réparti');
  assert.equal(KP.controler(b), null);
  KP.enregistrer(S, b, ctx(S));
  const e = lire(S, id);
  assert.equal(e.montant, 130000);
  assert.ok(e.dates[0].paye.includes('|') && e.dates[1].paye.includes('|'));
  assert.equal(vue(S, id).restant, 68000);
  assert.equal(KC.tresorerie(ctx(S)).ev.filter(x => x.ponct === id).length, 2);
  // changement d'état seul : le paiement à 15 % reste reconnu sur avis (tolérance 2 €)
  const S2 = await etatFictif(), i2 = enr(S2, { montant: 20000, dates: [{ date: '2026-09-25', montant: 20000 }] });
  op(S2, commun(S2), '2026-09-25', -21000, IMPOT);
  const b2 = brouillon(S2, i2);
  b2.etat = 'avis';
  KP.enregistrer(S2, b2, ctx(S2));
  assert.equal(vue(S2, i2).payee, true);
  assert.equal(lire(S2, i2).dates[0].montant, 21000, 'montant réellement prélevé');
  // avis foncier : même règle
  const S3 = await etatFictif(), i3 = enr(S3, { type: 'fonciere', dates: [{ date: '2026-10-15', montant: 76300 }] });
  op(S3, commun(S3), '2026-10-20', -80000, 'PRLV TAXE FONCIERE FICTIVE');
  assert.equal(KP.avisFoncier(S3, 2026, 76000, ctx(S3)), null, 'payée : inchangée');
  assert.equal(vue(S3, i3).payee, true);
});

test('2. le paiement suit la synchro, la réassociation et la reprise des doublons ; opération disparue', async () => {
  const S = await etatFictif(), c = commun(S);
  const id = enr(S, { type: 'appel', dates: [{ date: '2026-10-26', montant: 50000 }] });
  const tx = (statut, date) => ({ status: statut, booking_date: date, transaction_amount: { amount: '500.00', currency: 'EUR' }, credit_debit_indicator: 'DBIT', remittance_information: ['VIR SYNDIC FICTIF'], entry_reference: statut === 'BOOK' ? 'REF-FICTIVE-1' : null });
  M.integrer(S, c, [tx('PDNG', '2026-10-26')], NOW);
  const p = S.ops[c].find(o => o.statut === 'en_cours' && o.montant === -50000);
  KP.payer(S, id, 0, c + '|' + p.id, ctx(S));
  M.integrer(S, c, [tx('BOOK', '2026-10-27')], NOW);
  const bk = S.ops[c].find(o => o.montant === -50000);
  assert.equal(bk.statut, 'comptabilisee');
  assert.notEqual(bk.id, p.id);
  assert.equal(lire(S, id).dates[0].paye, c + '|' + bk.id);
  assert.equal(vue(S, id).dates[0].ligne.id, bk.id);
  // doublon repris puis annulé
  const neuf = Object.assign({}, bk, { id: c + ':r:AUTRE' });
  S.ops[c] = S.ops[c].filter(o => o !== bk).concat(neuf);
  const ch = M.reprendreEtat(S, bk, neuf);
  assert.equal(lire(S, id).dates[0].paye, c + '|' + neuf.id);
  M.annulerRenvois(S, bk.id, neuf.id, ch);
  assert.equal(lire(S, id).dates[0].paye, c + '|' + bk.id);
  // réassociation d'un compte
  const R = await etatFictif(), anc = M.compte(R, commun(R));
  delete anc.frontiere;                                  // sinon l'opération, antérieure à la reprise, est un doublon
  const nv = M.nouveauCompte(R, { libelle: 'NOUVEAU FICTIF', role: 'commun', source: { type: 'eb', connexion: 'x', uid: 'u' } });
  R.ops[nv.id] = [{ id: nv.id + ':r:9', compte: nv.id, date: '2026-10-20', montant: -76300, libelle: 'PRLV TAXE FONCIERE FICTIVE', statut: 'comptabilisee', source: 'eb' }];
  const i2 = ech(R, {});
  KP.payer(R, i2, 0, nv.id + '|' + nv.id + ':r:9');
  M.reassocier(R, anc.id, nv.id);
  assert.equal(lire(R, i2).dates[0].paye, anc.id + '|' + anc.id + ':r:9');
  assert.equal(vue(R, i2).payee, true);
  // référence introuvable : impôt et taxe recherchés de nouveau, autres types gardés payés (détachables)
  const T = await etatFictif(), a = ech(T, { type: 'appel', dates: [{ date: '2026-10-05', montant: 30000 }] }), f = ech(T, {});
  KP.payer(T, a, 0, 'x|x:perdue');
  KP.payer(T, f, 0, 'x|x:perdue2');
  assert.deepEqual([vue(T, a).payee, vue(T, a).dates[0].introuvable, vue(T, f).payee], [true, true, false]);
  assert.match(VP.fiche(ctx(T), brouillon(T, a), {}), /Opération rattachée introuvable[\s\S]*data-eha="detacher"/);
  op(T, commun(T), '2026-10-20', -76300, 'PRLV TAXE FONCIERE FICTIVE');
  assert.equal(vue(T, f).payee, true);
  KP.payer(T, a, 0, 'non', ctx(T));
  assert.equal(vue(T, a).payee, false);
});

test('3. reconnaissance : montant toujours proche, libellés exclus', async () => {
  const cas = async (type, etat, montant, libelle) => {
    const S = await etatFictif(), e = ech(S, { type, etat, dates: [{ date: '2026-10-15', montant: 76300 }] });
    op(S, commun(S), '2026-10-16', -montant, libelle);
    return vue(S, e).payee;
  };
  assert.equal(await cas('fonciere', 'estimee', 6400, 'PRLV TAXE FONCIERE MENSUEL'), false);
  assert.equal(await cas('fonciere', 'estimee', 95000, 'PRLV TAXE FONCIERE'), true, '30 % : libellé explicite');
  assert.equal(await cas('fonciere', 'estimee', 101000, 'PRLV TAXE FONCIERE'), false);
  assert.equal(await cas('fonciere', 'avis', 76600, 'PRLV TAXE FONCIERE'), false);
  assert.equal(await cas('fonciere', 'estimee', 95000, 'PRLV DGFIP FICTIF'), false, '15 % sans libellé explicite');
  for (const l of ['PRLV DGFIP REVENUS FONCIERS', 'PRLV DGFIP REVENU FONCIER', 'PRLV DGFIP ACOMPTE', 'PRLV FONCIA', 'PRLV CRÉDIT FONCIER', 'PRLV DGFIP TAXE FONCIERE A LA SOURCE'])
    assert.equal(await cas('fonciere', 'estimee', 76300, l), false, l);
  for (const l of ['PRLV DGFIP TAXE FONCIERE', 'PRLV DGFIP TAXE D HABITATION', 'PRLV DGFIP ACOMPTE', 'PRLV DGFIP IMPOT À LA SOURCE'])
    assert.equal(await cas('impot', 'estimee', 76300, l), false, l);
  assert.equal(await cas('impot', 'estimee', 95000, 'PRLV DGFIP SOLDE IMPOT'), true);
  assert.equal(await cas('impot', 'estimee', 5000, 'PRLV DGFIP SOLDE IMPOT'), false);
});

test('4. poste « Impôts » : reste à vivre sans double, ligne périodique remplacée, mensuelle gardée et signalée', async () => {
  const S = await etatFictif();
  S.budget.plan.perso['f|Impôts'] = { on: true, amt: 31000, per: 1 };
  const rav = () => json(KB.suivi(ctx(S), 'perso', null).rav);
  const r0 = rav();
  ech(S, { type: 'impot', payeur: 'perso', dates: [{ date: '2026-11-10', montant: 31000 }] });
  assert.deepEqual(rav(), r0, 'déjà attendu par le poste');
  const ev = T => json(KC.tresorerie(ctx(T)).ev).filter(e => e.key === 'f|Impôts').map(e => e.m);
  const A = await etatFictif();
  A.budget.plan.commun['f|Impôts'] = { on: true, amt: 10333, per: 12, ech: 124000 };
  const avant = ev(A);
  const an = avant[0].slice(0, 4);
  enr(A, { an: +an, montant: 124000, dates: [{ date: an + '-12-15', montant: 124000 }] });
  assert.deepEqual(ev(A), avant.filter(m => m.slice(0, 4) !== an));
  const B = await etatFictif();
  B.budget.plan.commun['f|Impôts'] = { on: true, amt: 10000, per: 1 };
  const m0 = ev(B), i = enr(B, { an: 2027, montant: 124000, dates: KP.datesDOffice('impot', 2027, 124000, AUJ) });
  assert.deepEqual(ev(B), m0);
  assert.match(VP.fiche(ctx(B), brouillon(B, i), {}), /Ton budget prévoit déjà 100\s€ par mois pour les impôts : vérifie que ce n'est pas la même dépense\./);
});

test('5. ligne « Taxe foncière » : périodique remplacée quel que soit le payeur, mensuelle gardée', async () => {
  const ev = T => json(KC.tresorerie(ctx(T)).ev).filter(e => e.key === 'f|Taxe foncière').map(e => e.m);
  const S = await etatFictif();
  S.budget.plan.commun['f|Taxe foncière'] = { on: true, amt: 6358, per: 12, ech: 76300 };
  const avant = ev(S), an = avant[0].slice(0, 4);
  ech(S, { an: +an, payeur: 'perso' });
  assert.deepEqual(ev(S), avant.filter(m => m.slice(0, 4) !== an));
  const T = await etatFictif();
  T.budget.plan.commun['f|Taxe foncière'] = { on: true, amt: 6400, per: 1 };
  T.budget.contrats = (T.budget.contrats || []).concat({ id: 'ctfm', sc: 'commun', label: 'Taxe foncière mensualisée', montant: 6400, per: 1, motif: 'FONCIERE', poste: 'f|Taxe foncière' });
  op(T, commun(T), '2026-10-05', -6400, 'PRLV TAXE FONCIERE MENSUALISEE');
  const m0 = ev(T), liste = () => json(KB.echeances(ctx(T), 60)).filter(e => e.sorte === 'contrat' && /mensualisée/.test(e.label));
  const e0 = liste();
  assert.equal(e0.length, 1);
  const i = ech(T, { an: 2026, dates: [{ date: '2026-11-15', montant: 76800 }] });
  assert.deepEqual(ev(T), m0);
  assert.deepEqual(liste(), e0, 'contrat mensuel gardé dans les prochains jours');
  assert.match(VP.fiche(ctx(T), brouillon(T, i), {}), /par mois pour la taxe foncière/);
  T.budget.contrats[T.budget.contrats.length - 1].per = 12;
  assert.equal(liste().length, 0, 'contrat annuel remplacé');
});

test('6. entrée mal formée : ignorée, jamais effacée, rien ne casse', async () => {
  const mauvaises = [null, 'x', { id: 'a', type: 'fonciere', montant: 1, dates: [null] }, { id: 'b', type: 'fonciere', montant: 100, dates: [{ montant: 100 }] },
    { id: 'c', type: 'fonciere', montant: 100, dates: [{ date: 'zzz', montant: 100 }] }, { id: 'd', type: 'autre', montant: 100, dates: [{ date: 20261010, montant: 100 }] },
    { id: 'e', type: 'impot', montant: 0, dates: [{ date: '2026-11-10' }], payeur: 'perso' }, { id: 'f', type: 'autre', montant: 1, dates: [{ date: '2026-11-10', montant: -500 }] },
    { id: 'g', type: 'constructor', montant: 5, dates: [{ date: '2026-11-10', montant: 5 }] }];
  for (const v of [mauvaises, { a: 1 }, 'chaine']) {
    const S = await etatFictif();
    S.budget.ponctuelles = JSON.parse(JSON.stringify(v));
    assert.deepEqual(empreintes(X, S, NOW), REF.mesures);
    assert.doesNotMatch(VP.carte(ctx(S)), /NaN|undefined/);
    assert.equal(KP.avisFoncier(S, 2026, 500, ctx(S)), null);
    assert.deepEqual(S.budget.ponctuelles, v);
  }
  const S = await etatFictif();
  S.budget.ponctuelles = mauvaises.slice();
  const id = enr(S, { montant: 100, dates: [{ date: '2026-11-10', montant: 100 }] });
  KP.supprimer(S, id);
  assert.deepEqual(json(S.budget.ponctuelles), mauvaises);
});

test('7. fin de mois, marge, trésorerie, découvert et Grafit comptent les échéances du mois', async () => {
  const S = await etatFictif();
  const calc = () => { const B = ctx(S), f = KC.finDeMois(B), m = KC.margeReelle(B), C = KC.tresorerie(B); return { due: f.due, end: f.end, res: f.reserve, marge: m.affichee, t: C.months[0].end, dec: f.decouvert, g: KC.resume(B), risque: KC.risqueDecouvert(B) }; };
  const a = calc();
  ech(S, { type: 'appel', dates: [{ date: '2026-10-30', montant: 300000 }] });
  ech(S, { type: 'autre', dates: [{ date: '2026-09-30', montant: 1000 }] });
  ech(S, { type: 'autre', dates: [{ date: '2026-12-30', montant: 7000 }] });
  const b = calc();
  assert.deepEqual([b.due - a.due, a.end - b.end, a.marge - b.marge, a.t - b.t], [301000, 301000, 301000, 301000]);
  assert.equal(b.dec, true);
  assert.ok(b.risque && b.risque.date <= '2026-10-31');
  assert.equal(b.g.debits_due, b.due / 100);
  assert.equal(b.g.end_of_month, b.end / 100);
  // ligne périodique remplacée : sa provision ne compte plus en plus de l'échéance du mois
  const T = await etatFictif();
  T.budget.plan.commun['f|Taxe foncière'] = { on: true, amt: 6358, per: 12, ech: 76300 };
  op(T, commun(T), '2025-10-20', -76300, 'PRLV TAXE FONCIERE FICTIVE');
  const f0 = KC.finDeMois(ctx(T)), res = () => json(KC.finDeMois(ctx(T)).reserveDet).filter(x => x.label === 'Taxe foncière');
  assert.equal(res().length, 1);
  const prov = res()[0].montant, de = () => KC.decomposition(ctx(T)).provisions, p0 = de();
  ech(T, { dates: [{ date: '2026-10-30', montant: 76300 }] });
  assert.equal(de(), p0, 'd\'où vient le solde : de côté tant que ce n\'est pas payé');
  const f1 = KC.finDeMois(ctx(T));
  assert.equal(res().length, 0);
  assert.equal(f0.end - f1.end, 76300 - prov);
  KP.payer(T, KP.liste(T)[0].id, 0, 'main');
  assert.equal(de(), p0 - prov, 'payée : plus de provision');
  // échéance plus tard : la provision reste de côté tant que rien n'est compté ailleurs
  KP.supprimer(T, KP.liste(T)[0].id);
  ech(T, { dates: [{ date: '2026-12-15', montant: 76300 }] });
  assert.equal(res()[0].montant, prov);
});

test('8. l\'équilibre ne change pas après suppression ou changement de type', async () => {
  const S = await etatFictif();
  const id = ech(S, { type: 'impot', an: 2027, dates: [{ date: '2027-09-27', montant: 62000 }] });
  const v = op(S, commun(S), '2026-10-20', 62000, 'VIR PERSONNE A');
  const eq = () => { const E = KC.equilibre(ctx(S)); return [E.invMoi, E.invAutre]; };
  const a = json(eq());
  KC.affecter(v, { k: 'echeance', ech: id, type: 'impot' });
  const b = json(eq());
  assert.notDeepEqual(b, a, 'mis de côté pour l\'impôt : hors équilibre');
  S.budget.ponctuelles[0].type = 'autre';
  assert.deepEqual(json(eq()), b);
  KP.supprimer(S, id);
  assert.deepEqual(json(eq()), b);
});

test('9. paiement d\'impôt : enveloppe de l\'échéance, puis « Impôts » de l\'année d\'avant', async () => {
  const S = await etatFictif(), c = commun(S);
  const id = ech(S, { type: 'impot', dates: [{ date: '2026-09-25', montant: 20000 }] });
  KC.affecter(op(S, c, '2026-09-01', 5000, 'VIR PERSONNE A'), { k: 'echeance', ech: id, type: 'impot' });
  KC.affecter(op(S, c, '2026-09-02', 30000, 'VIR PERSONNE A'), { k: 'impots', an: 2025 });
  const d = op(S, c, '2026-09-25', -20000, IMPOT);
  const B = ctx(S), E = KC.enveloppes(B).liste;
  assert.deepEqual(json(E.map(e => [e.utilise, e.reste])), [[5000, 0], [15000, 15000]]);
  assert.equal(KC.statuts(B).get(d.id).ecart, null);
  assert.equal(KC.statuts(B).get(d.id).statut, 'prevu');
});

test('10. saisie invalide ou contradictoire : refusée avec un message', async () => {
  const { S, id } = await deuxPayees();
  const essai = t => KP.controler(saisir(brouillon(S, id), t));
  assert.match(essai('1300,555'), /illisible/);
  assert.match(essai('abc'), /illisible/);
  assert.match(essai(''), /Indiquez le montant/);
  assert.match(essai('310'), /inférieur à ce qui est déjà payé/);
  assert.equal(essai('1240'), null);
  const b = brouillon(S, id);
  b.dateIllisible = true;
  assert.match(KP.controler(b), /date illisible/);
  const T = await etatFictif(), i2 = ech(T, { type: 'autre', dates: [{ date: '2026-11-10', montant: 50000 }] });
  KP.payer(T, i2, 0, 'main');
  assert.match(KP.controler(saisir(brouillon(T, i2), '700')), /Tout est déjà payé/);
  assert.equal(KP.controler(brouillon(T, i2)), null, 'le reste de la fiche se modifie');
});

test('11. une date payée : type et année non modifiables', async () => {
  const { S, id } = await deuxPayees();
  const h = VP.fiche(ctx(S), brouillon(S, id), { sel: 0 });
  assert.equal((h.match(/data-ehtype="\w+" aria-checked="\w+" disabled/g) || []).length, 5);
  assert.match(h, /id="ehAn" disabled/);
  assert.match(h, /id="ehDm"[^>]* disabled/);
  assert.match(h, /le type et l'année ne changent plus/);
  const T = await etatFictif(), i2 = ech(T, {});
  assert.doesNotMatch(VP.fiche(ctx(T), brouillon(T, i2), {}), / disabled/);
});

test('12. provision : l\'argent de côté couvre d\'abord les retards', () => {
  const d = [{ date: '2026-09-25', montant: 31000 }, { date: '2026-10-25', montant: 31000 }, { date: '2026-11-25', montant: 62000 }];
  assert.deepEqual(json(KP.calculProvision(AUJ, d, 62000)), { restant: 62000, cote: 0, mois: 1, parMois: 62000 });
  assert.deepEqual(json(KP.calculProvision(AUJ, d, 72000)), { restant: 62000, cote: 10000, mois: 1, parMois: 52000 });
  assert.equal(KP.calculProvision(AUJ, d, 0).parMois, 62000);
});

test('15. rattachement : ni mouvements internes, ni épargne, ni virements vers le commun', async () => {
  const S = await etatFictif(), k = courant(S);
  op(S, k, '2026-10-20', -50000, 'VIR VERS COMMUN');
  op(S, k, '2026-10-21', -50100, 'VIR PERSONNE A FICTIF');
  op(S, commun(S), '2026-10-22', 50100, 'VIR PERSONNE A FICTIF');
  const bon = op(S, k, '2026-10-19', -49000, 'PRLV SYNDIC FICTIF');
  const id = ech(S, { type: 'autre', dates: [{ date: '2026-10-20', montant: 50000 }] });
  const L = KP.candidats(ctx(S), id, 0, 50);
  assert.ok(L.some(r => r.id === bon.id));
  assert.ok(!L.some(r => /VERS COMMUN|VIR PERSONNE A FICTIF/.test(r.label)));
  assert.ok(!L.some(r => r.type === 'interne' || r.type === 'epargne'));
});

test('16. échéance en retard : à la date du jour, « en retard », une fois dans la liste Grafit', async () => {
  const S = await etatFictif();
  ech(S, { type: 'appel', label: 'Zébulon fictif', dates: [{ date: '2026-10-01', montant: 900000 }] });
  const L = json(KB.echeances(ctx(S), 31)).filter(e => e.sorte === 'ponctuelle');
  assert.deepEqual(L.map(e => [e.date, e.retard, e.montant]), [[AUJ, true, 900000]]);
  const G = X.KladResume.construire(S, NOW), r = JSON.stringify(G);
  assert.equal(G.upcoming.filter(u => u.amount === -9000).length, 1);
  assert.ok(!r.includes('Zébulon'));
  const V = outils(['ponctuelles.js', 'ui.js', 'vues.js', 'vaccueil.js', 'vapercu.js']);
  assert.match(V.KladVuesApercu.filJours(L, AUJ, 'commun', ''), /en retard/);
});

test('17. avis foncier : une échéance entièrement payée n\'est pas touchée', async () => {
  const S = await etatFictif(), id = ech(S, {});
  KP.payer(S, id, 0, 'main');
  const avant = lire(S, id);
  assert.equal(KP.avisFoncier(S, 2026, 79000, ctx(S)), null);
  assert.deepEqual(lire(S, id), avant);
});

test('18. taxe foncière : pas de proposition dont la date est passée', async () => {
  const S = await etatFictif();
  const a = d => json(KP.propositions(ctx(S, Date.parse(d + 'T10:00:00Z')))).filter(p => p.type === 'fonciere');
  assert.deepEqual(a(AUJ), []);
  assert.equal(a('2027-01-02').length, 1);
  assert.equal(a('2027-10-20').length, 0);
});

test('détacher un paiement figé rend les montants prévus', async () => {
  const S = await etatFictif(), c = commun(S);
  const id = enr(S, { montant: 124000, dates: KP.datesDOffice('impot', 2026, 124000, AUJ) });
  const d0 = lire(S, id).dates.map(d => d.montant);
  // un seul prélèvement de tout, rattaché à la première date : rien n'est compté deux fois
  const o = op(S, c, '2026-09-25', -124000, IMPOT);
  KP.payer(S, id, 0, c + '|' + o.id, ctx(S));
  assert.deepEqual([lire(S, id).montant, vue(S, id).payee, vue(S, id).restant], [124000, true, 0]);
  KP.payer(S, id, 0, 'non', ctx(S));
  assert.deepEqual(lire(S, id).dates.map(d => d.montant), d0);
  assert.equal(vue(S, id).restant, 124000);
  // montant reconnu différent du prévu, puis détaché
  const T = await etatFictif();
  op(T, commun(T), '2026-10-16', -80000, 'PRLV TAXE FONCIERE FICTIVE');
  const f = enr(T, { type: 'fonciere', dates: [{ date: '2026-10-15', montant: 76300 }] });
  assert.equal(lire(T, f).montant, 80000);
  KP.payer(T, f, 0, 'non', ctx(T));
  assert.deepEqual([lire(T, f).montant, lire(T, f).dates[0].montant], [76300, 76300]);
});

test('rattachement partiel : le reste demeure à payer ; détacher rend le montant prévu', async () => {
  const S = await etatFictif(), c = commun(S);
  const creux = () => KC.tresorerie(ctx(S)).ev.filter(x => x.ponct).reduce((t, x) => t - x.v, 0);
  const id = enr(S, { type: 'appel', etat: 'avis', montant: 50000, dates: [{ date: '2026-10-20', montant: 50000 }] });
  const o = op(S, c, '2026-10-21', -20000, 'VIR SYNDIC FICTIF'), k = c + '|' + o.id;
  assert.equal(creux(), 50000);
  KP.payer(S, id, 0, k, ctx(S));
  assert.deepEqual([lire(S, id).montant, vue(S, id).payee, vue(S, id).restant, KP.resteDe(S, id, k), creux()], [50000, false, 30000, 30000, 30000]);
  KP.enregistrer(S, brouillon(S, id), ctx(S));
  assert.equal(vue(S, id).restant, 30000, 'le reste survit à un enregistrement');
  const avant = JSON.stringify(lire(S, id));
  KP.payer(S, id, 0, 'non', ctx(S));
  assert.deepEqual([lire(S, id).montant, lire(S, id).dates.length, vue(S, id).restant], [50000, 1, 50000]);
  KP.payer(S, id, 0, k, ctx(S));
  assert.equal(JSON.stringify(lire(S, id)), avant);
  // le reste marqué payé : tout est réglé, total inchangé
  KP.payer(S, id, 1, 'main', ctx(S));
  assert.deepEqual([lire(S, id).montant, vue(S, id).payee, creux()], [50000, true, 0]);
  // estimée, écart ordinaire : pas de reste, le montant réel remplace l'estimation
  const i2 = enr(S, { type: 'charges', montant: 10000, dates: [{ date: '2026-10-20', montant: 10000 }] }), o2 = op(S, c, '2026-10-22', -9000, 'VIR SYNDIC FICTIF');
  KP.payer(S, i2, 0, c + '|' + o2.id, ctx(S));
  assert.deepEqual([lire(S, i2).montant, vue(S, i2).payee], [9000, true]);
});

test('impôt estimé : un enregistrement entre deux prélèvements n\'empêche pas de reconnaître les suivants', async () => {
  for (const reel of [35600, 27000]) {
    const S = await etatFictif(), c = commun(S), dates = KP.datesDOffice('impot', 2026, 124000, AUJ);
    const id = enr(S, { montant: 124000, dates });
    for (const d of dates) {
      op(S, c, d.date, -reel, IMPOT);
      const B = ctx(S, Date.parse(d.date + 'T10:00:00Z') + 3 * 864e5);
      KP.enregistrer(S, { type: 'autre', label: 'Sans rapport', an: 2027, etat: 'estimee', payeur: 'commun', partage: { mode: 'moitie' }, dates: [{ date: '2027-06-01', montant: 1000 }] }, B);
    }
    const B = ctx(S, Date.parse('2026-12-31T10:00:00Z')), s = KP.etat(B, id);
    assert.deepEqual([s.payee, s.restant, lire(S, id).montant], [true, 0, 4 * reel]);
  }
});

test('reste à vivre : le retard d\'un cycle passé n\'est plus déduit ; poste « Impôts » trimestriel gardé', async () => {
  const S = await etatFictif(), rav = () => json(KB.suivi(ctx(S), 'perso', null).rav), r0 = rav();
  enr(S, { type: 'appel', payeur: 'perso', montant: 30000, dates: [{ date: '2026-03-10', montant: 30000 }] });
  assert.deepEqual(rav(), r0);
  enr(S, { an: 2027, montant: 20000, dates: [{ date: '2027-09-27', montant: 20000 }] });
  const B = ctx(S);
  assert.equal(KP.ligneRemplacee(B, { key: 'f|Impôts', label: 'Impôts', per: 3 }, '2027-04'), false);
  assert.equal(KP.ligneRemplacee(B, { key: 'f|Impôts', label: 'Impôts', per: 12 }, '2027-04'), true);
});

test('le module est chargé par la page', () => {
  const h = fs.readFileSync(RACINE + 'www/index.html', 'utf8');
  for (const f of ['ponctuelles.js', 'vponctuelles.js', 'ecranponctuelles.js']) assert.ok(h.includes('src="' + f + '"'), f);
});

// ------------------------------------------------------------ Chromium
test('parcours : proposition, saisie, avis, paiement reconnu, non retrouvé, payée et annuler, suppression, démo, 320 px à 200 %', { skip: SAUT, timeout: 600000 }, async () => {
  const B = await ouvrir({ mobile: true, largeur: 390, reprise: reprisePersonnelle });
  try {
    const { page } = B;
    const carte = () => page.locator('.eh-carte:visible').first();
    const nous = async () => { await B.onglet('nous'); await carte().scrollIntoViewIfNeeded(); };
    const liste = () => page.evaluate(() => window.KladPonctuelles.liste(window.KladApp.etat()));
    const fiche = page.locator('#ehCorps');
    const bouton = async s => { await fiche.locator(s).click(); await page.waitForTimeout(350); };
    await nous();
    assert.equal(await page.locator('.eh-carte:visible [data-eh]:not(.eh-add)').count(), 0, 'rien de créé sans action');
    assert.deepEqual(await liste(), []);
    // taxe 2026 déjà passée : pas proposée ; saisie à la main
    assert.doesNotMatch(await carte().innerText(), /Klad estime : Taxe foncière/);
    await carte().locator('button.eh-add').click();
    await bouton('[data-ehtype="fonciere"]');
    await page.selectOption('#ehAn', '2026');
    await page.fill('#ehMontant', '763');
    assert.equal(await page.textContent('#voletTitre'), 'Taxe foncière');
    assert.deepEqual(await liste(), []);
    await bouton('[data-eha="ok"]');
    assert.equal((await liste()).length, 1);
    await nous();
    assert.match(await carte().innerText(), /Paiement non retrouvé/i);
    // « Marquer payée » puis « Annuler »
    await carte().locator('button.eh-l').first().click();
    await bouton('[data-eha="main"]');
    assert.equal((await liste())[0].dates[0].paye, 'main');
    assert.equal(await fiche.locator('#ehAn').isDisabled(), true);
    // le focus reste dans la fiche après le nouveau dessin
    assert.equal(await page.evaluate(() => document.getElementById('ehCorps').contains(document.activeElement)), true);
    await page.locator('#toast button').click();
    await page.waitForTimeout(250);
    assert.equal((await liste())[0].dates[0].paye, undefined);
    // passage en « avis reçu » ; montant illisible refusé ; un champ en cours de saisie n'est pas redessiné
    await page.fill('#ehMontant', '763,555');
    await bouton('[data-eha="ok"]');
    assert.match(await page.textContent('#toast'), /illisible/);
    assert.equal((await liste())[0].montant, 76300);
    await page.fill('#ehMontant', '763');
    await page.locator('#ehMontant').focus();
    await page.evaluate(() => { window.champ = document.getElementById('ehMontant'); window.KladApp.changed('synchro'); });
    assert.equal(await page.evaluate(() => window.champ === document.activeElement && window.champ.isConnected), true);
    await bouton('[data-ehetat="avis"]');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-ehetat')), 'avis');
    await bouton('[data-eha="ok"]');
    assert.equal((await liste())[0].etat, 'avis');
    // paiement reconnu
    await page.evaluate(() => {
      const A = window.KladApp, S = A.etat(), c = S.modele.comptes.find(c => c.role === 'commun').id;
      const m = window.KladPonctuelles.liste(S)[0].montant;
      S.ops[c].push({ id: c + ':m:tf', compte: c, date: '2026-10-20', montant: -m, libelle: 'PRLV DGFIP TAXE FONCIERE FICTIVE', statut: 'comptabilisee', source: 'manuel', vue: true });
      A.changed('ops');
    });
    await nous();
    assert.match(await carte().innerText(), /Payées \(1\)/);
    // saisie libre : solde d'impôt en quatre fois
    await carte().locator('button.eh-add').click();
    await page.fill('#ehMontant', '1240');
    assert.equal(await fiche.locator('[data-ehdate]').count(), 4);
    await bouton('[data-ehpay="perso"]');
    assert.equal(await fiche.locator('[data-ehmode]').count(), 0, 'pas de partage si payée depuis mon compte');
    await bouton('[data-ehpay="commun"]');
    assert.ok(!montantSigne(await fiche.innerHTML()));
    await bouton('[data-eha="ok"]');
    await nous();
    assert.match(await carte().innerText(), /\/ mois/);
    // trésorerie
    await page.locator('[data-aller="tresorerie"]:visible').first().click();
    await page.waitForTimeout(400);
    assert.match(await page.locator('.eh-tres:visible').innerText(), /Solde d'impôt, 1er sur 4/);
    assert.ok(await page.locator('.eh-graph').count() > 0);
    // suppression et « Annuler »
    await nous();
    await carte().locator('button.eh-l').first().click();
    await bouton('[data-eha="suppr"]');
    assert.equal((await liste()).length, 1);
    await page.locator('#toast button').click();
    await page.waitForTimeout(250);
    assert.equal((await liste()).length, 2);
    // verrouillage puis déverrouillage : les échéances sont gardées, la fiche est vidée
    await B.verrouiller();
    await page.waitForSelector('.pad');
    assert.equal(await page.evaluate(() => document.getElementById('ehCorps').textContent + document.getElementById('voletTitre').textContent), '');
    await B.code();
    await page.waitForSelector('#appli:not([hidden])');
    await page.waitForTimeout(1200);
    assert.equal((await liste()).length, 2);
    // libellé libre masqué en mode démo ; journal sans libellé ni montant
    await nous();
    await carte().locator('button.eh-add').click();
    await bouton('[data-ehtype="appel"]');
    await page.fill('#ehLabel', 'Ravalement Résidence Les Mimosas');
    await page.fill('#ehMontant', '987,65');
    await bouton('[data-eha="ok"]');
    const journal = await page.evaluate(() => window.KladApp.etat().journal.log.filter(l => /chéance/.test(l)).join('\n'));
    assert.match(journal, /Grosse échéance ajoutée \(appel exceptionnel\)/);
    assert.doesNotMatch(journal, /Ravalement|Mimosas|987|€/);
    await page.evaluate(() => window.KladAffichage.demarrerDemo(window.KladApp.etat()));
    await page.waitForTimeout(1500);
    await nous();
    const demo = await carte().innerText();
    assert.doesNotMatch(demo, /Ravalement|Mimosas|988/);
    assert.ok(!montantSigne(await carte().innerHTML()));
    // 320 px, texte à 200 % : rien ne dépasse, boutons d'au moins 48 px et nommés
    await page.setViewportSize({ width: 320, height: 700 });
    await B.texte(200);
    await nous();
    const mesure = sel => page.evaluate(sel => {
      const z = [...document.querySelectorAll(sel)].find(x => x.getClientRects().length), l = z.getBoundingClientRect();
      const boutons = [...z.querySelectorAll('button, summary')].filter(b => b.getClientRects().length && !b.classList.contains('inf-b'));
      return {
        deborde: [...z.querySelectorAll('*')].filter(e => e.getClientRects().length && e.getBoundingClientRect().right > l.right + 1).map(e => e.className || e.tagName),
        petits: boutons.filter(b => b.getBoundingClientRect().height < 47.5).map(b => b.className || b.textContent),
        muets: boutons.filter(b => !(b.getAttribute('aria-label') || b.textContent).trim()).length,
        page: document.documentElement.scrollWidth
      };
    }, sel);
    let m = await mesure('.eh-carte');
    assert.deepEqual([m.deborde, m.petits, m.muets], [[], [], 0], 'carte');
    assert.ok(m.page <= 320, 'pas de défilement horizontal');
    await carte().locator('button.eh-l').first().click();
    await page.waitForTimeout(300);
    m = await mesure('#ehCorps');
    assert.deepEqual([m.deborde, m.petits, m.muets], [[], [], 0], 'fiche');
    assert.deepEqual(B.erreurs, []);
  } finally { await B.fin(); }
});
