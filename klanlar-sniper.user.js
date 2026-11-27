// ==UserScript==
// @name         Klanlar Sniper (Tam MS Gönderici)
// @namespace    https://klanlar.org/
// @version      1.0.0
// @description  Tribal Wars / Klanlar saldırı onay sayfasında sunucu saatine göre tam ms'de "Gönder" butonuna basar.
// @match        *://*.klanlar.org/game.php*screen=place*
// @match        *://*.plemiona.pl/game.php*screen=place*
// @match        *://*.tribalwars.*/game.php*screen=place*
// @match        *://*.die-staemme.de/game.php*screen=place*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    // Yalnızca onay (confirm) adımında çalış
    const params = new URLSearchParams(location.search);
    if (params.get('try') !== 'confirm' && !document.querySelector('#command-data-form')) {
        // Birinci adımda da panel göster (hedef zaman önceden girilebilsin diye)
    }

    // ------- Sunucu saati -------
    function getServerTime() {
        // Klanlar/TW'de global Timing nesnesi vardır
        if (window.Timing && typeof Timing.getCurrentServerTime === 'function') {
            return Timing.getCurrentServerTime(); // ms
        }
        // Yedek: sayfadaki #serverTime / #serverDate + istemci saati offset
        if (window.Game && typeof Game.serverTime !== 'undefined') {
            return (Game.serverTime * 1000) + (Date.now() - window.__clientBoot);
        }
        return Date.now();
    }

    // ------- UI -------
    const box = document.createElement('div');
    box.id = 'tw-sniper';
    box.style.cssText = `
        position: fixed; top: 80px; right: 10px; z-index: 99999;
        background: #f4e4bc; border: 2px solid #7d510f; border-radius: 6px;
        padding: 10px; font: 12px Verdana, sans-serif; color: #000;
        box-shadow: 0 4px 12px rgba(0,0,0,.4); width: 230px;
    `;
    box.innerHTML = `
        <div style="font-weight:bold;margin-bottom:6px;text-align:center;">⚔️ Klanlar Sniper</div>
        <label>Hedef zaman (SS:DD:SS.mmm):<br>
            <input id="tw-target" type="text" placeholder="14:30:25.750"
                   style="width:100%;box-sizing:border-box;margin-top:2px;">
        </label>
        <div style="margin-top:4px;font-size:11px;">
            <label><input id="tw-today" type="checkbox" checked> Bugün</label>
            <label style="margin-left:8px;"><input id="tw-tomorrow" type="checkbox"> Yarın</label>
        </div>
        <label style="display:block;margin-top:6px;">Erken tetik (ms):
            <input id="tw-offset" type="number" value="15" style="width:60px;">
        </label>
        <button id="tw-arm" style="margin-top:8px;width:100%;padding:6px;cursor:pointer;">
            KURULUM
        </button>
        <button id="tw-cancel" style="margin-top:4px;width:100%;padding:4px;cursor:pointer;display:none;">
            İPTAL
        </button>
        <div id="tw-status" style="margin-top:6px;text-align:center;font-weight:bold;"></div>
        <div id="tw-clock" style="margin-top:4px;text-align:center;font-family:monospace;"></div>
    `;
    document.body.appendChild(box);

    const $ = (id) => document.getElementById(id);
    const status = $('tw-status');
    const clock = $('tw-clock');

    // Canlı sunucu saati
    setInterval(() => {
        const d = new Date(getServerTime());
        const pad = (n, l = 2) => String(n).padStart(l, '0');
        clock.textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
    }, 50);

    // ------- Zamanlama -------
    let scheduleTimer = null;
    let rafId = null;

    function parseTarget(str) {
        const m = str.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})(?:[.,](\d{1,3}))?$/);
        if (!m) return null;
        return {
            h: +m[1], m: +m[2], s: +m[3], ms: m[4] ? +m[4].padEnd(3, '0') : 0,
        };
    }

    function computeTargetTs(t, tomorrow) {
        const now = new Date(getServerTime());
        const target = new Date(now);
        target.setHours(t.h, t.m, t.s, t.ms);
        if (tomorrow) target.setDate(target.getDate() + 1);
        // Eğer geçmişte kaldıysa ve yarın işaretli değilse +1 gün
        if (!tomorrow && target.getTime() <= now.getTime()) {
            target.setDate(target.getDate() + 1);
        }
        return target.getTime();
    }

    function findSubmitButton() {
        // Onay adımı: #troop_confirm_submit veya form içinde submit butonu
        return document.querySelector('#troop_confirm_submit')
            || document.querySelector('#command-data-form input[type=submit]')
            || document.querySelector('form#command-data-form button[type=submit]')
            || document.querySelector('.btn-confirm-yes');
    }

    function fire() {
        const btn = findSubmitButton();
        if (!btn) {
            status.textContent = '❌ Gönder butonu bulunamadı!';
            status.style.color = 'red';
            return;
        }
        btn.click();
        status.textContent = '✅ GÖNDERİLDİ!';
        status.style.color = 'green';
    }

    function arm() {
        const t = parseTarget($('tw-target').value);
        if (!t) {
            status.textContent = 'Geçersiz zaman formatı';
            status.style.color = 'red';
            return;
        }
        const tomorrow = $('tw-tomorrow').checked;
        const offset = parseInt($('tw-offset').value, 10) || 0;
        const targetTs = computeTargetTs(t, tomorrow) - offset;

        const btn = findSubmitButton();
        if (!btn) {
            status.textContent = '⚠️ Önce "Saldırı/Destek" yapıp onay adımına gel!';
            status.style.color = 'orange';
            return;
        }

        $('tw-arm').disabled = true;
        $('tw-cancel').style.display = 'block';
        status.style.color = '#7d510f';

        // 1) Kaba setTimeout ile ~50ms öncesine kadar bekle
        const coarseDelay = targetTs - getServerTime() - 50;
        if (coarseDelay < 0) {
            status.textContent = '❌ Hedef zaman geçmiş';
            status.style.color = 'red';
            resetUi();
            return;
        }

        scheduleTimer = setTimeout(() => {
            // 2) rAF/busy-wait ile ms'i yakala
            const spin = () => {
                const remaining = targetTs - getServerTime();
                if (remaining <= 0) {
                    fire();
                    resetUi();
                    return;
                }
                if (remaining > 4) {
                    rafId = requestAnimationFrame(spin);
                } else {
                    // Son ms'lerde sıkı döngü
                    const t0 = performance.now();
                    while (performance.now() - t0 < remaining) { /* spin */ }
                    fire();
                    resetUi();
                }
            };
            spin();
        }, coarseDelay);

        const countdown = setInterval(() => {
            const rem = targetTs - getServerTime();
            if (rem <= 0 || !scheduleTimer) { clearInterval(countdown); return; }
            status.textContent = `⏳ ${(rem / 1000).toFixed(2)} sn`;
        }, 100);
    }

    function resetUi() {
        $('tw-arm').disabled = false;
        $('tw-cancel').style.display = 'none';
    }

    function cancel() {
        if (scheduleTimer) clearTimeout(scheduleTimer);
        if (rafId) cancelAnimationFrame(rafId);
        scheduleTimer = null;
        rafId = null;
        status.textContent = 'İptal edildi';
        status.style.color = 'gray';
        resetUi();
    }

    $('tw-arm').addEventListener('click', arm);
    $('tw-cancel').addEventListener('click', cancel);

    // "Bugün/Yarın" karşılıklı
    $('tw-today').addEventListener('change', () => $('tw-tomorrow').checked = !$('tw-today').checked);
    $('tw-tomorrow').addEventListener('change', () => $('tw-today').checked = !$('tw-tomorrow').checked);

    // Formun double-submit korumasını devre dışı bırakma (isteğe bağlı)
    const form = document.querySelector('#command-data-form');
    if (form) form.setAttribute('data-sniper-ready', '1');
})();
