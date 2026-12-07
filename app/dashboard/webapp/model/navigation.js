sap.ui.define([], function () {
    "use strict";

    const LOCAL_DASHBOARD = "/dashboard/webapp/";
    const LOCAL_REQUISITIONS = "/requisitions/webapp/";
    const DEPLOYED_DASHBOARD = "procurementdashboard";
    const DEPLOYED_REQUISITIONS = "procurementrequisitions";
    const FILTERS = ["status_code", "department_ID"];

    const query = (filters) => FILTERS
        .filter((name) => filters && filters[name])
        .map((name) => `${name}=${encodeURIComponent(filters[name])}`)
        .join("&");

    const requisitionsUrl = (pathname, filters) => {
        let target = null;
        if (pathname.includes(LOCAL_DASHBOARD)) target = pathname.replace(LOCAL_DASHBOARD, LOCAL_REQUISITIONS);
        else if (pathname.includes(DEPLOYED_DASHBOARD)) target = pathname.replace(DEPLOYED_DASHBOARD, DEPLOYED_REQUISITIONS);
        if (target === null) return null;
        const parameters = query(filters);
        return parameters ? `${target}?${parameters}` : target;
    };

    const semanticHash = (filters) => {
        const parameters = query(filters);
        return parameters ? `#Requisition-manage?${parameters}` : "#Requisition-manage";
    };

    const logoutUrl = (pathname) => {
        const deployed = [DEPLOYED_DASHBOARD, DEPLOYED_REQUISITIONS].map((name) => pathname.indexOf(name)).filter((index) => index >= 0);
        if (deployed.length) return `${pathname.slice(0, Math.min(...deployed))}logout`;
        if (pathname.includes(LOCAL_DASHBOARD) || pathname.includes(LOCAL_REQUISITIONS)) return "/logout";
        return null;
    };

    return { requisitionsUrl, semanticHash, logoutUrl, userUrl: "/odata/v4/procurement/me()" };
});
