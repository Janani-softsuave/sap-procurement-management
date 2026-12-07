sap.ui.define([], function () {
    "use strict";

    const LOCAL_REQUISITIONS = "/requisitions/webapp/";
    const DEPLOYED = ["procurementdashboard", "procurementrequisitions"];

    const logoutUrl = (pathname) => {
        const deployed = DEPLOYED.map((name) => pathname.indexOf(name)).filter((index) => index >= 0);
        if (deployed.length) return `${pathname.slice(0, Math.min(...deployed))}logout`;
        if (pathname.includes(LOCAL_REQUISITIONS)) return "/logout";
        return null;
    };

    return {
        logoutUrl,

        logout: function () {
            const target = logoutUrl(window.location.pathname);
            if (target) window.location.assign(target);
        }
    };
});
