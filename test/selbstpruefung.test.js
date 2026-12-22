#!/usr/bin/env node
/*
 * Tests für src/selbstpruefung.js: jede Seite aus test/fixtures/ mit intaktem und mit verändertem
 * Aufbau. Braucht Playwright wie test/browser.test.js:
 *
 *   node test/selbstpruefung.test.js
 *
 * Die Änderungen sind ausgedacht. Wie Kleinanzeigen seine Seiten wirklich umbaut, weiß vorher niemand.
 * Die Wartezeiten laufen mit der gestellten Uhr von Playwright (page.clock).
 */

'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

// --- Ohne Browser: Selektoren der Selbstprüfung stimmen mit denen der Module überein
{
    const expect = read('src/selbstpruefung.js').match(/expect: \{([\s\S]*?)\n {8}\}/)[1];
    const selectors = Object.fromEntries([...expect.matchAll(/^\s+(\w+): '(.+)',$/gm)].map(m => [m[1], m[2]]));
    const users = {
        list: ['anzeigen', 'verkaufsbuch'], card: ['anzeigen', 'verkaufsbuch', 'interessenten'], image: ['anzeigen', 'verkaufsbuch', 'interessenten'],
        featureSection: ['anzeigen', 'verkaufsbuch', 'interessenten'], conversation: ['bausteine', 'warnung', 'interessenten'],
        inbound: ['warnung'], listItem: ['interessenten'], listItemName: ['interessenten'], activeItemName: ['interessenten'],
        titleInput: ['bausteine'], priceInput: ['bausteine'],
    };
    assert.deepStrictEqual(Object.keys(selectors).sort(), Object.keys(users).sort());
    for (const [name, files] of Object.entries(users)) {
        for (const f of files) assert.ok(read(`src/${f}.js`).includes(`'${selectors[name]}'`), `Selektor „${name}“ (${selectors[name]}) steht nicht mehr in src/${f}.js`);
    }
    console.log('· Selektoren stimmen mit den Modulen überein');
}

let chromium;
try {
    ({ chromium } = require('playwright'));
} catch (e) {
    console.log('selbstpruefung: Browser-Teil übersprungen, Playwright ist nicht installiert.');
    process.exit(0);
}

const SCRIPT = read('powerseller.user.js');
const PAGES = {
    anzeigen: ['/m-meine-anzeigen.html', read('test/fixtures/meine-anzeigen.html')],
    nachrichten: ['/m-nachrichten.html', read('test/fixtures/nachrichten.html')],
    aufgeben: ['/p-anzeige-aufgeben-schritt2.html', read('test/fixtures/anzeige-aufgeben.html')],
    bearbeiten: ['/p-anzeige-bearbeiten.html', read('test/fixtures/anzeige-aufgeben.html')],
};
const LANGE = 20000;    // deutlich länger als die Bestätigung eines Befunds

// [Name, Seite, Änderung am Aufbau (läuft im Browser vor dem Script), erwartete Module im Hinweis]
const CASES = [
    // Meine Anzeigen
    ['Anzeigen: intakt', 'anzeigen', null, []],
    ['Anzeigen: Karten umbenannt', 'anzeigen', () => {
        document.querySelectorAll('[data-testid="ad-card"]').forEach(n => { n.removeAttribute('data-testid'); n.removeAttribute('data-adid'); });
    }, ['Meine Anzeigen', 'Verkaufsbuch', 'Interessenten']],
    ['Anzeigen: Karten und Liste umbenannt', 'anzeigen', () => {
        document.querySelector('#my-manageitems-adlist').id = 'neu';
        document.querySelectorAll('[data-testid="ad-card"]').forEach(n => n.removeAttribute('data-testid'));
    }, ['Meine Anzeigen', 'Verkaufsbuch', 'Interessenten']],
    ['Anzeigen: Liste umbenannt', 'anzeigen', () => { document.querySelector('#my-manageitems-adlist').id = 'neu'; }, ['Meine Anzeigen', 'Verkaufsbuch']],
    ['Anzeigen: „Besucher“ heißt „Aufrufe“', 'anzeigen', () => {
        document.querySelectorAll('section li').forEach(n => { n.innerHTML = n.innerHTML.replace('Besucher', 'Aufrufe'); });
    }, ['Meine Anzeigen']],
    ['Anzeigen: „gemerkt“ ohne „mal“', 'anzeigen', () => {
        document.querySelectorAll('section li').forEach(n => { n.innerHTML = n.innerHTML.replace('mal gemerkt', 'gemerkt'); });
    }, ['Meine Anzeigen']],
    ['Anzeigen: Preis nicht mehr in der Liste', 'anzeigen', () => {
        document.querySelectorAll('ul.list').forEach(n => { const d = document.createElement('div'); d.textContent = n.textContent; n.replaceWith(d); });
    }, ['Meine Anzeigen', 'Verkaufsbuch']],
    ['Anzeigen: Titel nicht lesbar', 'anzeigen', () => {
        document.querySelectorAll('[data-testid="ad-image"]').forEach(n => n.removeAttribute('data-testid'));
        document.querySelectorAll('h3').forEach(n => { const d = document.createElement('div'); d.textContent = n.textContent; n.replaceWith(d); });
    }, ['Meine Anzeigen', 'Verkaufsbuch', 'Interessenten']],
    ['Anzeigen: Bild umbenannt', 'anzeigen', () => {
        document.querySelectorAll('[data-testid="ad-image"]').forEach(n => n.removeAttribute('data-testid'));
    }, ['Interessenten']],
    // Kein Fehlalarm
    ['Anzeigen: leere Liste', 'anzeigen', () => { document.querySelector('#my-manageitems-adlist').replaceChildren(); }, []],
    ['Anzeigen: gar keine Liste, nur Vorschläge fremder Anzeigen', 'anzeigen', () => {
        document.querySelector('#tab-panel-all').innerHTML = '<p>Du hast noch keine Anzeigen.</p><article data-adid="1000000009"><a href="/s-anzeige/rad/1000000009-1-1">Rad</a> 20 €</article>';
    }, []],
    ['Anzeigen: abgemeldet', 'anzeigen', () => {
        document.querySelector('main').innerHTML = '<h1>Einloggen</h1><form><label>E-Mail <input type="email"></label><label>Passwort <input type="password"></label></form>';
    }, []],
    ['Anzeigen: Karten ohne Bild, Preis und Zahlen', 'anzeigen', () => {
        document.querySelectorAll('[data-testid="ad-card"]').forEach(n => n.querySelectorAll('img, ul').forEach(x => x.remove()));
    }, []],

    // Nachrichten
    ['Nachrichten: intakt', 'nachrichten', null, []],
    ['Nachrichten: Unterhaltung umbenannt', 'nachrichten', () => {
        document.querySelector('[data-testid="conversation-wrapper"]').removeAttribute('data-testid');
    }, ['Bausteine', 'Betrugswarnung', 'Interessenten']],
    ['Nachrichten: Nachrichten des Gegenübers umbenannt', 'nachrichten', () => {
        document.querySelectorAll('[data-testid="INBOUND"]').forEach(n => { n.dataset.testid = 'received'; });
    }, ['Betrugswarnung']],
    ['Nachrichten: Link zur Anzeige geändert', 'nachrichten', () => {
        document.querySelectorAll('a[href*="/zur-anzeige/"]').forEach(n => { n.href = 'https://www.kleinanzeigen.de/angebot/haecksler-1000000001'; });
    }, ['Bausteine', 'Interessenten']],
    ['Nachrichten: Kopf umgebaut', 'nachrichten', () => {
        const h = document.querySelector('[data-testid="conversation-wrapper"] header');
        const d = document.createElement('div');
        d.append(...h.childNodes);
        h.replaceWith(d);
    }, ['Interessenten']],
    ['Nachrichten: Name nicht auffindbar', 'nachrichten', () => {
        document.querySelector('[data-testid="conversation-wrapper"] article').remove();
        document.querySelector('.is-highlighted').classList.remove('is-highlighted');
    }, ['Bausteine', 'Interessenten']],
    ['Nachrichten: Liste der Unterhaltungen umbenannt', 'nachrichten', () => {
        document.querySelectorAll('.ConversationListItem').forEach(n => { n.className = 'neu'; });
    }, ['Interessenten']],
    ['Nachrichten: Eingabefeld ist kein Textfeld mehr', 'nachrichten', () => {
        const i = document.createElement('input');
        document.querySelector('#nachricht').replaceWith(i);
    }, ['Bausteine']],
    // Kein Fehlalarm
    ['Nachrichten: leeres Postfach', 'nachrichten', () => {
        document.querySelector('.ConversationByDateList').replaceChildren();
        document.querySelector('[data-testid="conversation-wrapper"]').remove();
    }, []],
    ['Nachrichten: keine Unterhaltung geöffnet', 'nachrichten', () => { document.querySelector('[data-testid="conversation-wrapper"]').remove(); }, []],
    ['Nachrichten: Unterhaltung noch leer', 'nachrichten', () => { document.querySelector('[data-testid="conversation-wrapper"]').replaceChildren(); }, []],
    ['Nachrichten: nur eigene Nachrichten', 'nachrichten', () => {
        document.querySelectorAll('[data-testid="INBOUND"]').forEach(n => { const li = n.closest('li'); if (li) li.remove(); });
    }, []],
    ['Nachrichten: gelöschte Anzeige ohne Link', 'nachrichten', () => {
        document.querySelectorAll('a[href*="/zur-anzeige/"]').forEach(n => n.removeAttribute('href'));
    }, []],
    ['Nachrichten: gesperrte Unterhaltung ohne Eingabefeld', 'nachrichten', () => {
        document.querySelector('#nachricht').closest('.z-base').remove();
    }, []],
    ['Nachrichten: abgemeldet', 'nachrichten', () => {
        document.querySelector('main').innerHTML = '<h1>Einloggen</h1><form><input type="email"><input type="password"></form>';
    }, []],

    // Anzeige aufgeben und bearbeiten
    ['Aufgeben: intakt', 'aufgeben', null, []],
    ['Bearbeiten: intakt', 'bearbeiten', null, []],
    ['Aufgeben: Beschreibung ist kein Textfeld mehr', 'aufgeben', () => {
        document.querySelector('#ad-description').replaceWith(document.createElement('div'));
    }, ['Bausteine']],
    ['Aufgeben: Titel umbenannt', 'aufgeben', () => { document.querySelector('#ad-title').name = 'adTitle'; }, ['Bausteine']],
    ['Bearbeiten: Preis umbenannt', 'bearbeiten', () => { document.querySelector('#ad-price-amount').name = 'amount'; }, ['Bausteine']],
    // Kein Fehlalarm
    ['Aufgeben: Kategorie ohne Preis', 'aufgeben', () => {
        document.querySelector('label[for="ad-price-amount"]').remove();
        document.querySelector('#ad-price-amount').remove();
    }, []],
    ['Aufgeben: erster Schritt, nur Titel', 'aufgeben', () => {
        document.querySelectorAll('form > :not([for="ad-title"], #ad-title)').forEach(n => n.remove());
    }, []],
    ['Aufgeben: abgemeldet', 'aufgeben', () => {
        document.querySelector('main').innerHTML = '<h1>Einloggen</h1><form><input type="email"><input type="password"></form>';
    }, []],
];

(async () => {
    const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
    const errors = [];
    const requests = [];

    // Frischer Speicher je Fall
    async function newPage() {
        const context = await browser.newContext({ viewport: { width: 1100, height: 900 } });
        const page = await context.newPage();
        page.on('pageerror', e => errors.push(e.message));
        await page.clock.install();
        await page.route('**/*', r => {
            const url = new URL(r.request().url());
            const hit = Object.values(PAGES).find(([p]) => p === url.pathname);
            if (!hit) requests.push(url.href);
            return hit ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: hit[1] }) : r.fulfill({ status: 404, body: '' });
        });
        return page;
    }
    async function open(page, name, change) {
        await page.goto('https://www.kleinanzeigen.de' + PAGES[name][0]);
        if (change) await page.evaluate(change);
        await page.addScriptTag({ content: SCRIPT });
    }
    // Uhr in Schritten vorstellen, damit auch Beobachter (MutationObserver) dazwischen drankommen
    async function pass(page, ms) {
        for (let t = 0; t < ms; t += 1000) await page.clock.runFor(1000);
    }
    const modules = (page) => page.$$eval('.kpw-sp li b', ns => ns.map(n => n.textContent));
    const step = (name) => console.log('·', name);

    for (const [name, where, change, expected] of CASES) {
        step(name);
        const page = await newPage();
        await open(page, where, change);
        await pass(page, LANGE);
        assert.deepStrictEqual(await modules(page), expected, name);
        assert.strictEqual(await page.$$eval('.kpw-sp', ns => ns.length), expected.length ? 1 : 0, name);
        await page.context().close();
    }

    step('Langsam ladende Seite: Inhalt kommt nach 30 Sekunden, kein Hinweis');
    for (const where of ['anzeigen', 'nachrichten', 'aufgeben']) {
        const page = await newPage();
        await open(page, where, () => {
            window.inhalt = [...document.querySelector('main').childNodes];
            document.querySelector('main').replaceChildren();
        });
        await pass(page, 30000);
        assert.deepStrictEqual(await modules(page), [], `${where}: leer`);
        await page.evaluate(() => document.querySelector('main').append(...window.inhalt));
        await pass(page, LANGE);
        assert.deepStrictEqual(await modules(page), [], `${where}: geladen`);
        await page.context().close();
    }

    step('Kurzer Zwischenstand beim Laden löst nichts aus, ein behobener Befund verschwindet');
    {
        const page = await newPage();
        const breakIt = () => document.querySelectorAll('[data-testid="ad-card"]').forEach(n => { n.dataset.testid = 'x'; });
        // Attribute allein meldet der Beobachter nicht, darum wie beim Nachladen auch ein neues Element
        const fixIt = () => {
            document.querySelectorAll('[data-testid="x"]').forEach(n => { n.dataset.testid = 'ad-card'; });
            document.querySelector('main').append(document.createElement('p'));
        };
        await open(page, 'anzeigen', breakIt);
        await pass(page, 5000);
        assert.deepStrictEqual(await modules(page), [], 'noch nicht bestätigt');
        await page.evaluate(fixIt);
        await pass(page, LANGE);
        assert.deepStrictEqual(await modules(page), []);
        await page.evaluate(() => { document.querySelectorAll('[data-testid="ad-card"]').forEach(n => { n.dataset.testid = 'x'; }); document.querySelector('main').append(document.createElement('p')); });
        await pass(page, LANGE);
        assert.strictEqual((await modules(page)).length, 3);
        await page.evaluate(fixIt);
        await pass(page, LANGE);
        assert.deepStrictEqual(await modules(page), [], 'Hinweis verschwindet wieder');
        await page.context().close();
    }

    const renameList = () => { document.querySelector('#my-manageitems-adlist').id = 'neu'; };

    step('Nur eingeschaltete Module werden genannt');
    {
        const page = await newPage();
        await open(page, 'anzeigen');
        await page.evaluate(() => localStorage.setItem('kpw-modules', JSON.stringify({ anzeigen: false })));
        await open(page, 'anzeigen', renameList);
        await pass(page, LANGE);
        assert.deepStrictEqual(await modules(page), ['Verkaufsbuch']);
        await page.evaluate(() => localStorage.setItem('kpw-modules', JSON.stringify({ anzeigen: false, verkaufsbuch: false })));
        await open(page, 'anzeigen', renameList);
        await pass(page, LANGE);
        assert.deepStrictEqual(await modules(page), []);
        await page.context().close();
    }

    step('Ausblenden, wieder zeigen, abschalten');
    {
        const page = await newPage();
        await open(page, 'anzeigen', renameList);
        await pass(page, LANGE);
        if (process.env.SHOT_SP) await page.screenshot({ path: process.env.SHOT_SP });
        await page.click('.kpw-sp button >> text=Ausblenden');
        assert.ok(!(await page.$('.kpw-sp')));
        await open(page, 'anzeigen', renameList);
        await pass(page, LANGE);
        assert.ok(!(await page.$('.kpw-sp')), 'bleibt nach dem Neuladen ausgeblendet');
        // Ein anderer Befund erscheint trotzdem
        await open(page, 'anzeigen', () => document.querySelectorAll('[data-testid="ad-card"]').forEach(n => { n.dataset.testid = 'x'; }));
        await pass(page, LANGE);
        assert.strictEqual((await modules(page)).length, 3);
        await page.click('.kpw-sp button >> text=Einstellungen');
        assert.match(await page.$eval('.ks-panel', n => n.textContent), /klappt gerade nicht richtig:Meine Anzeigen: Verlauf/);
        await page.click('.ks-panel .ks-action >> text=Ausgeblendete Hinweise wieder zeigen');
        await page.click('.ks-module .ks-check >> text=Selbstprüfung');
        await open(page, 'anzeigen', renameList);
        await pass(page, LANGE);
        assert.ok(!(await page.$('.kpw-sp')), 'abgeschaltet');
        await page.evaluate(() => localStorage.removeItem('kpw-modules'));
        await open(page, 'anzeigen', renameList);
        await pass(page, LANGE);
        assert.strictEqual((await modules(page)).length, 2, 'wieder eingeschaltet und nicht mehr ausgeblendet');
        // Nach 30 Tagen meldet sich ein ausgeblendeter Befund wieder
        await page.click('.kpw-sp button >> text=Ausblenden');
        await page.evaluate(() => {
            const m = JSON.parse(localStorage.getItem('kpw-selbstpruefung'));
            for (const x of Object.values(m)) x.bis = Date.now() - 1;
            localStorage.setItem('kpw-selbstpruefung', JSON.stringify(m));
        });
        await open(page, 'anzeigen', renameList);
        await pass(page, LANGE);
        assert.strictEqual((await modules(page)).length, 2);
        await page.context().close();
    }

    step('Neben der Erinnerung an die Datensicherung: beide sichtbar, ohne Überlappung');
    {
        const page = await newPage();
        await open(page, 'anzeigen');
        await page.evaluate(() => localStorage.setItem('kpw-backup', JSON.stringify({ since: Date.now() - 40 * 864e5 })));
        await open(page, 'anzeigen', renameList);
        await pass(page, LANGE);
        const boxes = await page.$$eval('.kpw-remind', ns => ns.map(n => n.getBoundingClientRect()).map(r => [r.top, r.bottom]));
        assert.strictEqual(boxes.length, 2);
        assert.ok(boxes[0][1] <= boxes[1][0], `überlappt: ${JSON.stringify(boxes)}`);
        assert.ok(boxes[1][1] <= 900 && boxes[0][0] >= 0, 'im Fenster');
        await page.context().close();
    }

    assert.deepStrictEqual(errors, [], 'Fehler auf der Seite');
    assert.deepStrictEqual(requests, [], 'Das Script hat etwas abgerufen');
    await browser.close();
    console.log(`selbstpruefung: alle ${CASES.length} Seiten und weiteren Schritte bestanden.`);
})().catch(e => {
    console.error('✗', e.message);
    process.exit(1);
});
