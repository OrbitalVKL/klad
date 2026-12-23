// Jeux fictifs « mesures » et « personnel » (tools/mesures/donnees.mjs) chargés dans node comme au premier
// déverrouillage (reprise, classement, budget, commun, impôts), et leur relevé de contrôle. Sert à vérifier qu'un
// correctif ne change aucun chiffre sur des données sans le cas corrigé (références figées dans test/references/,
// produites par la version indiquée). Données fictives uniquement.
import { createHash } from 'node:crypto';
import { charge, json } from './charge.mjs';

export const FICHIERS = ['anon.js', 'eb.js', 'format.js', 'modele.js', 'reprise.js', 'classement.js', 'carnet.js', 'budget.js', 'commun.js', 'fisc.js',
  'observations.js', 'resume.js', 'controle.js', 'migrations.js'];

export function outils(extra) { return charge(FICHIERS.concat(extra || [])); }

// reprise : objet « klad-reprise » ; now : ms. → état Klad.
export async function etatDepuisReprise(X, reprise, now) {
  const { KladModele: M, KladReprise: RP, KladCarnet: CN, KladBudget: KB, KladCommun: KC, KladFisc: KF, KladMigrations: MG } = X;
  const rep = RP.valider(reprise);
  const S = M.vide();
  const choix = {}; for (const r of rep.comptes) choix[r.ref] = 'creer';
  RP.appliquer(S, rep, choix, { now });
  await CN.convertir(S, S.carnet, { now });
  KB.importer(S, S.carnet, { now, renommer: CN.renommeur(S.carnet) });
  KC.importer(S, S.carnet);
  KF.importer(S, S.carnet);
  await MG.payload(S, now);
  return S;
}

// Relevé de contrôle sans la date de fabrication ni la version.
export function releve(X, S, now) {
  const { KladClasse: K, KladBudget: KB, KladControle: KT } = X;
  const cx = K.contexte(S, now);
  const r = json(KT.construire(S, KB.contexte(S, now, cx), cx, now, { version: 'test' }));
  delete r.meta.genere;
  // identifiants de compte tirés au hasard à chaque chargement : remplacés par la référence de la reprise
  let t = JSON.stringify(r);
  const map = (S.modele.reprise && S.modele.reprise.map) || {};
  for (const ref of Object.keys(map)) t = t.split(map[ref]).join('@' + ref);
  return JSON.parse(t);
}

// Tout ce que l'appli calcule pour un état (2.7.0 : non-régression sans grosse échéance) : une empreinte par objet,
// identifiants de compte tirés au hasard remplacés par la référence de la reprise. Références : test/references/.
export function empreintes(Y, S, now) {
  const B = Y.KladBudget.contexte(S, now, Y.KladClasse.contexte(S, now)), C = Y.KladCommun, K = Y.KladBudget, F = Y.KladFisc;
  const calculs = {
    tresorerie: () => C.tresorerie(B), echeances: () => K.echeances(B, 31), echeancesAn: () => K.echeances(B, 400),
    perso: () => K.suivi(B, 'perso', null), commun: () => K.suivi(B, 'commun', null), enveloppes: () => C.enveloppes(B), statuts: () => C.statuts(B),
    finDeMois: () => C.finDeMois(B), marge: () => C.margeReelle(B), plan: () => C.plan(B), equilibre: () => C.equilibre(B), decomposition: () => C.decomposition(B),
    avances: () => C.avances(B), detournees: () => C.enveloppesDetournees(B), resumeCommun: () => C.resume(B), risque: () => C.risqueDecouvert(B),
    grafit: () => Y.KladResume.construire(S, now), alertesFoncier: () => F.alertesTF(F.contexte(B)), fonciere: () => F.taxeFonciere(F.contexte(B))
  };
  const map = (S.modele.reprise && S.modele.reprise.map) || {}, out = {};
  for (const [nom, f] of Object.entries(calculs)) {
    const v = f();
    let t = JSON.stringify(v === undefined ? null : v, (k, x) => (x && typeof x.entries === 'function' && typeof x.get === 'function' ? [...x] : x));
    for (const ref of Object.keys(map)) t = t.split(map[ref]).join('@' + ref);
    out[nom] = createHash('sha256').update(t).digest('hex').slice(0, 24);
  }
  return out;
}
