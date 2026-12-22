// Tests du lot 2.5.1 : Plus › Journal. « Copier le journal » prend les 60 dernières lignes, « Tout copier » tout le
// journal ; la version reste en tête. Parcours Chromium, journal fictif.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playwright, ouvrir } from '../tools/mesures/banc.mjs';

const PW = playwright();
const SAUT = !PW && !process.env.KLAD_PARCOURS && 'Playwright absent';
const ligne = i => '10:00:00 · ligne fictive ' + i;
const suite = (de, a) => Array.from({ length: a - de + 1 }, (x, i) => ligne(de + i));

test('journal : copie des 60 dernières lignes, copie complète, journal court, messages de plusieurs lignes', { skip: SAUT, timeout: 120000 }, async () => {
  const B = await ouvrir({ mobile: true });
  try {
    const { page } = B;
    // presse-papiers remplacé : le texte copié est gardé dans la page
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { window.__copie = t; } } }));
    await page.evaluate(() => window.KladApp.ouvrirVolet('secLog'));
    const copier = async (journal, bouton) => {
      await page.evaluate(L => { window.__copie = null; window.KladApp.etat().journal.log = L; }, journal);
      await page.locator(bouton).click();
      await page.waitForFunction(() => window.__copie !== null);
      const L = (await page.evaluate(() => window.__copie)).split('\n');
      assert.match(L[0], /^Klad .*\(.+\)$/, 'version en tête');
      return { corps: L.slice(1), message: await page.locator('#toast').textContent() };
    };

    let r = await copier(suite(1, 240), '#btnCopyLog');
    assert.equal(r.corps[0], '60 dernières lignes sur 240');
    assert.deepEqual(r.corps.slice(1), suite(181, 240));
    assert.equal(r.message, '60 dernières lignes copiées.');

    r = await copier(suite(1, 240), '#btnCopyLogTout');
    assert.deepEqual(r.corps, suite(1, 240));
    assert.equal(r.message, 'Journal copié en entier.');

    // journal court (jusqu'à 60 lignes) : tout, sans mention de coupure
    for (const n of [3, 60]) {
      r = await copier(suite(1, n), '#btnCopyLog');
      assert.deepEqual(r.corps, suite(1, n));
      assert.equal(r.message, 'Journal copié en entier.');
    }

    // un message de plusieurs lignes compte pour autant de lignes
    r = await copier(suite(1, 59).concat(ligne(60) + '\nsuite fictive'), '#btnCopyLog');
    assert.equal(r.corps[0], '60 dernières lignes sur 61');
    assert.deepEqual(r.corps.slice(1), suite(2, 60).concat('suite fictive'));
    assert.deepEqual(B.erreurs, []);
  } finally { await B.fin(); }
});
