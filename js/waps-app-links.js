// WAPS Study App Store links: adds App Store Connect campaign tags and logs
// clicks in Google Analytics. Links opt in with data-app-link; data-ct names
// the placement (40 characters max, shown in App Store Connect > Analytics).
(function () {
    // App Store Connect provider ID ("pt"). Campaign data is only recorded
    // once this is filled in; links work either way.
    var PROVIDER_ID = '128202524';
    var APP_URL = 'https://apps.apple.com/app/apple-store/id6762496327';

    function placement(a) {
        var ct = a.getAttribute('data-ct');
        if (!ct) {
            ct = 'web' + location.pathname.replace(/[^a-z0-9]+/gi, '-');
        }
        return ct.slice(0, 40);
    }

    function tag(a) {
        var query = 'ct=' + encodeURIComponent(placement(a)) + '&mt=8';
        if (PROVIDER_ID) {
            query = 'pt=' + PROVIDER_ID + '&' + query;
        }
        a.href = APP_URL + '?' + query;
    }

    document.addEventListener('DOMContentLoaded', function () {
        var links = document.querySelectorAll('a[data-app-link]');
        for (var i = 0; i < links.length; i++) {
            tag(links[i]);
        }
    });

    document.addEventListener('click', function (e) {
        var a = e.target.closest && e.target.closest('a[data-app-link]');
        if (a && typeof window.gtag === 'function') {
            window.gtag('event', 'app_store_click', {
                app: 'waps_study',
                link_location: placement(a)
            });
        }
    });
})();
