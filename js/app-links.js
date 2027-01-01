// App Store link clicks: logs every click on an apps.apple.com link as a
// Google Analytics "app_store_click" event. The links themselves carry the
// App Store Connect campaign tags (pt=provider ID, ct=placement) in their
// href, so installs show up in App Store Connect > Analytics > Campaigns
// whether or not this script runs. Pages that load waps-app-links.js
// already log these clicks and should not load this file as well.
(function () {
    var APPS = {
        '6760608451': 'rant',
        '6771660719': 'cb_radio',
        '6758882035': 'confidence_daily',
        '6762159519': 'cpat_prep',
        '6761807368': 'dbt_daily',
        '6835032478': 'epb_builder',
        '6801628061': 'hazmat_pro',
        '6802948675': 'hunting_tags',
        '6772648377': 'hydrate',
        '6766424867': 'just_walk',
        '6762496327': 'waps_study',
        '6761141936': 'af_pt_calculator',
        '6838958997': 'mile_marker',
        '6850386042': 'ncoer_builder',
        '6761638851': 'army_aft_calculator',
        '6761248887': 'marine_pft_calculator',
        '6761449605': 'navy_prt_calculator'
    };

    function param(url, name) {
        var m = url.match(new RegExp('[?&]' + name + '=([^&#]*)'));
        return m ? decodeURIComponent(m[1]) : '';
    }

    document.addEventListener('click', function (e) {
        var a = e.target.closest && e.target.closest('a[href*="apps.apple.com"]');
        if (!a || typeof window.gtag !== 'function') {
            return;
        }
        var id = (a.href.match(/id(\d+)/) || [])[1] || '';
        window.gtag('event', 'app_store_click', {
            app: APPS[id] || id,
            link_location: param(a.href, 'ct') || ('web' + location.pathname.replace(/[^a-z0-9]+/gi, '-')).slice(0, 40)
        });
    });
})();
