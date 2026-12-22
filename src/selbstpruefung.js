/*
 * Modul: Selbstprüfung
 * --------------------
 * Erkennt, wenn Kleinanzeigen den Aufbau einer Seite geändert hat und darum eine Funktion
 * des PowerSellers nicht mehr richtig arbeitet. Dann steht unten links ein kleiner Hinweis,
 * welche Funktion betroffen ist.
 *
 * - Gemeldet wird nur mit Beleg: Etwas ist auf der Seite zu sehen (z. B. „128 Besucher“),
 *   aber das Element, das die Module dafür erwarten, fehlt. Eine leere Liste, eine noch
 *   ladende Seite oder die Anmeldung liefern keinen Beleg und damit keinen Hinweis.
 *   Im Zweifel bleibt die Selbstprüfung still.
 * - Ein Befund muss mehrere Prüfungen nacheinander bestehen, bevor er gezeigt wird. Ist er
 *   weg, verschwindet auch der Hinweis.
 * - Genannt werden nur Funktionen eingeschalteter Module.
 *
 * Die Selektoren stehen auch im CONFIG-Block der Module. test/selbstpruefung.test.js prüft,
 * dass beide übereinstimmen.
 *
 * Nur Lesen: Es wird nichts nachgeladen und nichts weggeschickt.
 */

(function () {
    'use strict';

    const CONFIG = {
        key: 'kpw-selbstpruefung',      // { <Befund>: { v: Version, bis: Zeitstempel } } = ausgeblendet
        hideDays: 30,
        checkMs: 2000,                  // Abstand der Prüfungen
        confirm: 4,                     // so viele Prüfungen nacheinander, bis ein Befund gezeigt wird
        // Was die Module erwarten (Stand 10/2026)
        expect: {
            list: '#my-manageitems-adlist',
            card: 'li[data-testid="ad-card"][data-adid]',
            image: 'img[data-testid="ad-image"]',
            featureSection: '#feature-offer-section',
            conversation: '[data-testid="conversation-wrapper"]',
            inbound: '[data-testid="INBOUND"]',
            listItem: '.ConversationListItem',
            listItemName: 'header > span > span',
            activeItemName: '.ConversationListItem.is-highlighted header span span',
            titleInput: 'input[name="title"]',
            priceInput: 'input[name="priceAmount"]',
        },
        adLinkRe: /\/(?:zur-anzeige\/|s-anzeige\/(?:[^/?#]+\/)?)(\d{6,})/,
        visitorsRe: /^[\d.]+\s+Besucher$/,
        favoritesRe: /^[\d.]+\s+mal\s+gemerkt$/,
        // Belege: So sähen Besucher und Merker auch nach einer Umbenennung aus
        visitorsLikeRe: /^(?:Besucher|Besuche|Aufrufe|Ansichten|Angesehen|Gesehen)\D*\d[\d.]*$|^\d[\d.]*\D*(?:Besucher|Besuche|Aufrufe?|Ansichten|angesehen|gesehen)$/i,
        favoritesLikeRe: /^(?:Gemerkt|Merker|Favoriten)\D*\d[\d.]*$|^\d[\d.]*\D*(?:gemerkt|Merker|Favoriten)$/i,
    };

    const PAGES = [
        { path: /^\/m-meine-anzeigen/, check: checkAnzeigen },
        { path: /^\/m-nachrichten/, check: checkNachrichten },
        { path: /^\/p-anzeige-(?:aufgeben|bearbeiten)/, check: checkFormular },
    ];
    const currentPage = () => PAGES.find(p => p.path.test(window.location.pathname));
    if (!currentPage()) return;

    const { el, load, save, isObj } = KS;
    const X = CONFIG.expect;

    // ------------------------------------------------------------------
    // Helfer
    // ------------------------------------------------------------------

    const isOurs = (node) => !!node.closest('[data-kpw-ui], .ks-overlay');
    const isVisible = (node) => node.getClientRects().length > 0;
    const text = (node) => (node ? node.textContent.replace(/\s+/g, ' ').trim() : '');
    const all = (sel, root = document) => [...root.querySelectorAll(sel)].filter(n => !isOurs(n));
    const visible = (sel, root) => all(sel, root).filter(isVisible);

    // Sichtbares kurzes Element, dessen ganzer Text auf re passt
    const showsText = (root, re, skip) => all('*', root).some(n => n.childElementCount <= 2
        && !(skip && n.closest(skip)) && n.textContent.length < 60 && re.test(text(n)) && isVisible(n));

    // Feld, in das man mehrzeilig schreibt (wie isField im Modul Bausteine)
    const hasTextField = (root) => all('textarea, [contenteditable]:not([contenteditable="false"])', root).length > 0;

    // ------------------------------------------------------------------
    // Prüfungen. Ergebnis: [{ id, parts: { <Modul-ID>: betroffene Funktion } }]
    // ------------------------------------------------------------------

    function checkAnzeigen() {
        const out = [];
        const list = document.querySelector(X.list);
        const cards = all(X.card).filter(c => /^\d+$/.test(c.getAttribute('data-adid')));

        if (!cards.length) {
            // Links auf Anzeigen allein sind kein Beleg: Auch eine leere Seite kann Vorschläge zeigen
            const inList = !!list && [...list.children].some(n => isVisible(n) && n.querySelector('a[href*="/s-anzeige/"]'));
            if (inList || showsText(document.body, CONFIG.visitorsRe) || showsText(document.body, CONFIG.favoritesRe)) {
                out.push({ id: 'karten', parts: {
                    anzeigen: 'Verlauf, Notizen und Summen',
                    verkaufsbuch: '„Verkauft …“ an den Anzeigen',
                    interessenten: 'Warteliste an den Anzeigen',
                } });
            }
            return out;
        }

        if (!list && cards.some(isVisible)) {
            out.push({ id: 'liste', parts: { anzeigen: 'Summen über der Liste', verkaufsbuch: 'Button „Verkaufsbuch“ über der Liste' } });
        }

        // Ab hier gilt: nur melden, wenn es bei keiner einzigen Anzeige klappt
        const alt = (c) => { const img = c.querySelector(X.image); return (img && img.getAttribute('alt')) || ''; };
        const heading = (c) => text(c.querySelector('h3'));
        if (!cards.some(c => alt(c) || heading(c))) {
            out.push({ id: 'titel', parts: {
                anzeigen: 'Titel im CSV-Export',
                verkaufsbuch: 'vorgeschlagener Artikelname',
                interessenten: 'Status in der Liste der Unterhaltungen',
            } });
        } else if (!cards.some(alt) && cards.some(c => all('img[alt]', c).some(img => img.alt && heading(c).includes(img.alt)))) {
            // Anzeigen ohne Bild haben kein solches <img>; Beleg ist ein Bild mit dem Titel als Beschreibung
            out.push({ id: 'bildtitel', parts: { interessenten: 'Status in der Liste der Unterhaltungen' } });
        }

        const items = (c) => all('li', c).map(text);
        const skip = `h3, ${X.featureSection}`;
        if (!cards.some(c => items(c).some(t => CONFIG.visitorsRe.test(t))) && cards.some(c => showsText(c, CONFIG.visitorsLikeRe, skip))) {
            out.push({ id: 'besucher', parts: { anzeigen: 'Verlauf der Besucher' } });
        }
        if (!cards.some(c => items(c).some(t => CONFIG.favoritesRe.test(t))) && cards.some(c => showsText(c, CONFIG.favoritesLikeRe, skip))) {
            out.push({ id: 'merker', parts: { anzeigen: 'Verlauf der Merker' } });
        }

        // Ohne Preis ist erlaubt (z. B. Tausch). Beleg ist ein Betrag außerhalb der Listenelemente
        const hasPrice = (c) => all('li', c).some(li => !li.closest(X.featureSection) && text(li).length < 40 && /€|VB|verschenken/i.test(text(li)));
        if (!cards.some(hasPrice) && cards.some(c => showsText(c, /^\d[\d.,]*\s*€(?:\s*VB)?$/, skip))) {
            out.push({ id: 'preis', parts: { anzeigen: 'Summe der Preise', verkaufsbuch: 'vorgeschlagener Preis' } });
        }
        return out;
    }

    function checkNachrichten() {
        const out = [];

        // Liste der Unterhaltungen
        const items = all(X.listItem);
        const listBroken = items.length
            ? items.some(isVisible) && !items.some(n => text(n.querySelector(X.listItemName)) && text(n.querySelector('h3')))
            : visible('[data-testid="conversation-list"] article').length > 0;
        if (listBroken) out.push({ id: 'unterhaltungen', parts: { interessenten: 'Status in der Liste der Unterhaltungen' } });

        // Geöffnete Unterhaltung
        const wrap = document.querySelector(X.conversation);
        if (!wrap) {
            const open = visible('[data-testid="INBOUND"], [data-testid="OUTBOUND"], .MessageList li, textarea[placeholder^="Nachricht"]').length > 0;
            if (open) {
                out.push({ id: 'unterhaltung', parts: {
                    warnung: 'prüft ersatzweise die ganze Seite, auch deine eigenen Nachrichten',
                    interessenten: 'Leiste mit Notiz und Warteliste',
                    bausteine: 'Platzhalter {Name}, {Titel} und {Preis}',
                } });
            }
            return out;
        }

        // Nur eigene Nachrichten sind erlaubt. Beleg ist das Profilbild des Gegenübers neben einer Nachricht
        const inbound = all(X.inbound, wrap);
        if (!inbound.length && visible('li a[href*="userId="]', wrap).some(a => !a.closest('[data-testid="OUTBOUND"]'))) {
            out.push({ id: 'eingang', parts: { warnung: 'prüft die Nachrichten deines Gegenübers nicht' } });
        }

        const messages = visible('[data-testid="INBOUND"], [data-testid="OUTBOUND"], .MessageList li', wrap).length > 0;
        const links = all('a[href]', wrap);
        const adLink = links.find(a => text(a) && CONFIG.adLinkRe.test(a.getAttribute('href')));
        // Zu einer gelöschten Anzeige gibt es vielleicht keinen Link. Beleg ist ein anderer Link mit Anzeigennummer
        const adLike = links.some(a => !a.closest('li, article') && isVisible(a)
            && /\/(?:[^?#]*[^\d?#])?\d{8,12}(?:\D|$)/.test(a.getAttribute('href').replace(/^https?:\/\/[^/]+/, '')));
        if (messages && (!wrap.querySelector('header') || !adLink && adLike)) {
            out.push({ id: 'kopf', parts: {
                interessenten: 'Leiste mit Notiz und Warteliste',
                ...(adLink ? {} : { bausteine: 'Platzhalter {Titel} und {Preis}' }),
            } });
        }

        // Name des Gegenübers: „Über Kai“, für die Warteliste ersatzweise der markierte Eintrag der Liste
        if (inbound.length && items.length) {
            const about = all('div, span', wrap).some(n => !n.children.length && !n.closest('a, .sr-only') && /^Über .{1,40}$/.test(text(n)));
            if (!about && !text(document.querySelector(X.activeItemName))) {
                out.push({ id: 'name', parts: { interessenten: 'Gegenüber auf die Warteliste setzen', bausteine: 'Platzhalter {Name}' } });
            }
        }

        // Gesperrte Unterhaltungen haben kein Feld. Beleg ist der Senden-Button
        if (visible('[data-testid="submit-button"]', wrap).length && !hasTextField(wrap)) {
            out.push({ id: 'nachrichtenfeld', parts: { bausteine: 'Button „Bausteine“ am Nachrichtenfeld' } });
        }
        return out;
    }

    function checkFormular() {
        const out = [];
        // Beschriftungen, zu denen ein sichtbares Eingabefeld gehört bzw. gehören müsste
        const labels = visible('label');
        const label = (re) => labels.find(l => re.test(text(l)));
        const isTextInput = (n) => n instanceof HTMLInputElement && /^(?:text|number|tel)$/.test(n.type) && isVisible(n);
        const labelled = (re) => labels.some(l => re.test(text(l)) && l.control && isTextInput(l.control));
        const title = document.querySelector(X.titleInput);
        const price = document.querySelector(X.priceInput);

        // Der erste Schritt (Kategorie) hat noch keine Beschreibung, Kategorien ohne Preis kein Preisfeld
        if (!hasTextField(document) && (label(/^Beschreibung\b/i) || title && price)) {
            out.push({ id: 'beschreibung', parts: { bausteine: 'Button „Bausteine“ an der Beschreibung' } });
        }
        if (!title && labelled(/^(?:Anzeigen)?titel\b/i)) {
            out.push({ id: 'formulartitel', parts: { bausteine: 'Platzhalter {Titel}' } });
        }
        if (!price && labelled(/^Preis(?:\s*\(?(?:€|EUR|in Euro)\)?)?\s*\*?$/i)) {
            out.push({ id: 'formularpreis', parts: { bausteine: 'Platzhalter {Preis}' } });
        }
        return out;
    }

    // ------------------------------------------------------------------
    // Hinweis
    // ------------------------------------------------------------------

    const style = el('style', { 'data-kpw-ui': '' }, `
        .kpw-sp { font-size: 12px; color: #3d3d3d; }
        .kpw-sp > div { flex: 1 1 100%; }
        .kpw-sp ul { margin: 4px 0 0; padding-left: 18px; list-style: disc; }
        .kpw-sp, .kpw-sp * { font-family: system-ui, sans-serif !important; font-size: 12px !important; line-height: 1.4 !important; }
    `);

    const hiddenMap = () => { const v = load(CONFIG.key, {}); return isObj(v) ? v : {}; };
    // Ausgeblendet gilt 30 Tage, höchstens bis zur nächsten Version des PowerSellers
    const isHidden = (map, id) => isObj(map[id]) && map[id].v === KS.VERSION && map[id].bis > Date.now();

    let notice = null;
    let noticeSig = '';
    let confirmed = [];             // bestätigte Befunde dieser Seite, auch ausgeblendete

    function removeNotice() {
        if (notice) notice.remove();
        notice = null;
        noticeSig = '';
    }

    // Betroffene Funktionen nach Modul: [[Bezeichnung, [Funktion, …]]]
    const byModule = (findings) => KS.activeModules()
        .map(m => [m.label, [...new Set(findings.map(f => f.parts[m.id]).filter(Boolean))]])
        .filter(([, parts]) => parts.length);
    const affectedList = (findings) => el('ul', {}, byModule(findings).map(([name, parts]) => el('li', {}, el('b', {}, name), `: ${parts.join(', ')}`)));

    function hide(findings) {
        const map = hiddenMap();
        for (const id of Object.keys(map)) if (!isHidden(map, id)) delete map[id];
        const bis = Date.now() + CONFIG.hideDays * 24 * 60 * 60 * 1000;
        findings.forEach(f => { map[f.id] = { v: KS.VERSION, bis }; });
        save(CONFIG.key, map);
        removeNotice();
    }

    function renderNotice() {
        const map = hiddenMap();
        const findings = confirmed.filter(f => !isHidden(map, f.id));
        if (!findings.length) return removeNotice();
        const sig = JSON.stringify(findings);
        if (notice && notice.isConnected && noticeSig === sig) return;
        removeNotice();
        noticeSig = sig;
        if (!style.isConnected) (document.head || document.documentElement).appendChild(style);
        notice = el('div', { className: 'kpw-remind kpw-sp', 'data-kpw-ui': '', role: 'status' },
            el('div', {}, 'PowerSeller: Kleinanzeigen hat diese Seite vermutlich geändert. Das klappt hier gerade nicht richtig:', affectedList(findings)),
            el('button', { type: 'button', title: `${CONFIG.hideDays} Tage oder bis zum nächsten Update nicht mehr zeigen`, onclick: () => hide(findings) }, 'Ausblenden'),
            el('button', { type: 'button', onclick: () => KS.openSettings() }, 'Einstellungen'));
        KS.corner().append(notice);
    }

    // ------------------------------------------------------------------
    // Ablauf
    // ------------------------------------------------------------------

    const streak = new Map();       // Befund -> Zahl der Prüfungen in Folge

    function check() {
        const page = currentPage();
        // Anmeldung statt Inhalt: nichts zu prüfen
        const login = visible('input[type="password"]').length > 0;
        const active = new Set(KS.activeModules().map(m => m.id));
        const findings = page && !login && document.readyState === 'complete'
            ? page.check().filter(f => Object.keys(f.parts).some(id => active.has(id))) : [];

        const ids = new Set(findings.map(f => f.id));
        for (const id of streak.keys()) if (!ids.has(id)) streak.delete(id);
        ids.forEach(id => streak.set(id, (streak.get(id) || 0) + 1));

        confirmed = findings.filter(f => streak.get(f.id) >= CONFIG.confirm);
        renderNotice();
        if (confirmed.length < findings.length || document.readyState !== 'complete') schedule();
    }

    // Kein Neustart der Wartezeit bei weiteren Änderungen, sonst käme eine unruhige Seite nie dran
    let timer = 0;
    function schedule() {
        if (!timer) timer = setTimeout(() => { timer = 0; check(); }, CONFIG.checkMs);
    }

    const onlyOurs = (r) => (r.target.nodeType === 1 && isOurs(r.target))
        || r.type === 'childList' && [...r.addedNodes, ...r.removedNodes].every(n => n.nodeType === 1 && n.hasAttribute('data-kpw-ui'));
    new MutationObserver((records) => { if (!records.every(onlyOurs)) schedule(); })
        .observe(document.body, { childList: true, subtree: true, characterData: true });
    KS.onRemoteChange(CONFIG.key, renderNotice);
    schedule();

    // ------------------------------------------------------------------
    // Einstellungen
    // ------------------------------------------------------------------

    KS.addSettings('selbstpruefung', () => {
        const hidden = Object.keys(hiddenMap()).length;
        return [
            el('h3', {}, 'Selbstprüfung'),
            confirmed.length
                ? el('div', { className: 'ks-note' }, 'Auf dieser Seite klappt gerade nicht richtig:', affectedList(confirmed))
                : el('p', { className: 'ks-note' }, 'Auf dieser Seite ist nichts aufgefallen.'),
            el('p', { className: 'ks-hint' }, 'Prüft nur in deinem Browser, ob die Seite noch so aufgebaut ist, wie der PowerSeller es erwartet. Es wird nichts verschickt. '
                + 'Nicht jede Änderung fällt auf. Ganz abschalten: oben unter „Module“. ',
                el('a', { href: `${KS.REPO}/issues`, target: '_blank', rel: 'noopener noreferrer' }, 'Problem melden')),
            hidden ? el('div', { className: 'ks-row' }, el('button', {
                type: 'button', className: 'ks-action',
                onclick: (e) => { save(CONFIG.key, {}); e.target.disabled = true; renderNotice(); },
            }, 'Ausgeblendete Hinweise wieder zeigen')) : null,
        ].filter(Boolean);
    });
})();
