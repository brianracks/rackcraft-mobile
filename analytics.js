/* RackCraft Mobile instrumentation + PWA install UX.
 *
 * CONFIG: Brian fills these public client keys in (safe in a public repo,
 * same class as the Supabase publishable key). Empty = clean no-op:
 * no SDK is loaded and the app behaves identically.
 *   POSTHOG_KEY       - PostHog project API key (starts with phc_)
 *   POSTHOG_HOST      - https://us.i.posthog.com (US region, confirmed)
 *   SENTRY_LOADER_URL - Sentry project loader script (carries public key
 *                       + DSN config; error monitoring only)
 *
 * Privacy: manual events only. No autocapture, no session replay, no
 * heatmaps, no pageview capture. Never send email addresses, design
 * contents, project names, or free text. Identity, when signed in, is
 * the Supabase user UUID only.
 */
(function () {
    'use strict';

    var CONFIG = {
        POSTHOG_KEY: 'phc_ua8MpFv3saaPBDuSp5tnighM7ZS2oQRcciSZGTgEBdFK',
        POSTHOG_HOST: 'https://us.i.posthog.com', // US region, confirmed by Brian 2026-12-14
        SENTRY_LOADER_URL: 'https://js.sentry-cdn.com/58f82c164fba376692480335b1f8941c.min.js'
    };
    var APP_VERSION = 'rackcraft-18';

    function displayMode() {
        if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return 'installed';
        if (window.navigator.standalone) return 'installed'; // iOS home-screen
        return 'browser';
    }

    /* ---------- PostHog (manual events only) ---------- */
    var phReady = false;
    var phQueue = [];
    var pendingIdentify = null;

    function loadPostHog() {
        if (!CONFIG.POSTHOG_KEY) return;
        var host = (CONFIG.POSTHOG_HOST || 'https://us.i.posthog.com').replace(/\/$/, '');
        var assetHost = host.replace('.i.posthog.com', '-assets.i.posthog.com');
        var s = document.createElement('script');
        s.src = assetHost + '/static/array.js';
        s.async = true;
        s.onload = function () {
            if (!window.posthog || !window.posthog.init) return;
            window.posthog.init(CONFIG.POSTHOG_KEY, {
                api_host: host,
                autocapture: false,
                capture_pageview: false,
                capture_pageleave: false,
                disable_session_recording: true,
                enable_heatmaps: false,
                person_profiles: 'identified_only'
            });
            phReady = true;
            if (pendingIdentify) window.posthog.identify(pendingIdentify);
            phQueue.splice(0).forEach(function (item) {
                window.posthog.capture(item[0], item[1]);
            });
        };
        document.head.appendChild(s);
    }

    /* ---------- Sentry (errors only) ---------- */
    function loadSentry() {
        if (!CONFIG.SENTRY_LOADER_URL) return;
        // Official Sentry loader for project rackcraft-mobile (vanilla JS,
        // error monitoring only). It carries the project public key + DSN
        // config and self-initializes; no replay/tracing enabled here.
        var s = document.createElement('script');
        s.src = CONFIG.SENTRY_LOADER_URL;
        s.crossOrigin = 'anonymous';
        s.async = true;
        document.head.appendChild(s);
    }

    /* ---------- Tracking API used by index.html ---------- */
    var lastSent = {};
    var THROTTLE_MS = { bay_or_level_edited: 5000, bom_viewed: 10000 };

    function track(event, props) {
        try {
            var now = Date.now();
            var wait = THROTTLE_MS[event] || 0;
            if (wait && lastSent[event] && now - lastSent[event] < wait) return;
            lastSent[event] = now;
            if (!CONFIG.POSTHOG_KEY) return;
            var payload = Object.assign(
                { app_version: APP_VERSION, display_mode: displayMode() },
                props || {}
            );
            if (phReady && window.posthog) window.posthog.capture(event, payload);
            else phQueue.push([event, payload]);
        } catch (e) { /* analytics must never break the app */ }
    }

    function identify(userId) {
        try {
            if (!CONFIG.POSTHOG_KEY || !userId) return;
            if (phReady && window.posthog) window.posthog.identify(String(userId));
            else pendingIdentify = String(userId);
        } catch (e) { /* no-op */ }
    }

    window.RackAnalytics = { track: track, identify: identify, version: APP_VERSION };

    /* ---------- PWA install UX (Save/Log tab) ---------- */
    var deferredPrompt = null;

    function isIOS() {
        return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
            (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    }

    function refreshInstallPanel() {
        var panel = document.getElementById('installPanel');
        var btn = document.getElementById('btnInstallApp');
        var hint = document.getElementById('installHint');
        var done = document.getElementById('installDone');
        if (!panel) return;
        if (displayMode() === 'installed') {
            if (btn) btn.classList.add('hidden');
            if (hint) hint.classList.add('hidden');
            if (done) done.classList.remove('hidden');
            return;
        }
        if (done) done.classList.add('hidden');
        if (deferredPrompt) {
            if (btn) btn.classList.remove('hidden');
            if (hint) hint.classList.add('hidden');
        } else if (isIOS()) {
            if (btn) btn.classList.add('hidden');
            if (hint) {
                hint.textContent = 'On iPhone/iPad: tap Share, then "Add to Home Screen" to install RackCraft.';
                hint.classList.remove('hidden');
            }
        } else {
            if (btn) btn.classList.add('hidden');
            if (hint) {
                hint.textContent = 'Install from your browser menu ("Install app" / "Add to Home Screen") for offline field use.';
                hint.classList.remove('hidden');
            }
        }
    }

    function setupInstall() {
        window.addEventListener('beforeinstallprompt', function (e) {
            e.preventDefault();
            deferredPrompt = e;
            track('install_prompt_shown');
            refreshInstallPanel();
        });
        window.addEventListener('appinstalled', function () {
            deferredPrompt = null;
            track('install_prompt_accepted');
            refreshInstallPanel();
        });
        var btn = document.getElementById('btnInstallApp');
        if (btn) {
            btn.addEventListener('click', function () {
                if (!deferredPrompt) return;
                deferredPrompt.prompt();
                deferredPrompt.userChoice.then(function (choice) {
                    track(choice && choice.outcome === 'accepted'
                        ? 'install_prompt_accepted'
                        : 'install_prompt_dismissed');
                    deferredPrompt = null;
                    refreshInstallPanel();
                }).catch(function () {});
            });
        }
        refreshInstallPanel();
    }

    /* ---------- Feedback mailto ---------- */
    function setupFeedback() {
        var link = document.getElementById('btnFeedback');
        if (!link) return;
        var subject = 'RackCraft Mobile feedback';
        var body = 'What happened / what would help:\n\n\n' +
            '---\nApp version: ' + APP_VERSION +
            '\nDisplay mode: ' + displayMode() +
            '\nDevice/browser: ' + navigator.userAgent;
        link.href = 'mailto:brian@brianracks.com?subject=' +
            encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
        link.addEventListener('click', function () { track('feedback_tapped'); });
    }

    function boot() {
        loadPostHog();
        loadSentry();
        setupInstall();
        setupFeedback();
        track('app_opened');
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();
