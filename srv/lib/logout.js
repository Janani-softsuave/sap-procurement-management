const LOCAL_AUTH = ['mocked', 'basic'];
const LOGIN_TARGET = '/dashboard/webapp/index.html';
const REALM = 'Users';

const page = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Logged out</title>
<style>
:root { color-scheme: light dark; --bg: #f5f6f7; --card: #ffffff; --text: #1d2d3e; --muted: #556b82; --accent: #0064d9; --on-accent: #ffffff; }
@media (prefers-color-scheme: dark) { :root { --bg: #1b2026; --card: #29313a; --text: #eaecee; --muted: #a9b4be; --accent: #4db1ff; --on-accent: #0b1620; } }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: var(--bg); color: var(--text); font-family: "72", Arial, sans-serif; }
main { background: var(--card); border-radius: 1rem; padding: 2.5rem 3rem; max-width: 26rem; margin: 1rem; text-align: center; box-shadow: 0 0.25rem 1.5rem rgba(0, 0, 0, 0.12); }
h1 { margin: 0 0 0.5rem; font-size: 1.5rem; }
p { margin: 0 0 1.5rem; color: var(--muted); }
a { display: inline-block; background: var(--accent); color: var(--on-accent); padding: 0.65rem 1.5rem; border-radius: 0.5rem; text-decoration: none; font-weight: 600; }
</style>
</head>
<body>
<main>
<h1>You have been logged out</h1>
<p>Your session has ended. Log in again to continue with Procurement.</p>
<a href="${LOGIN_TARGET}">Log in again</a>
</main>
</body>
</html>`;

const isLocalAuthentication = (kind) => LOCAL_AUTH.includes(kind);

const install = (app, kind) => {
    if (!isLocalAuthentication(kind)) return false;

    app.get('/logout', (req, res) => {
        res.status(401).set({
            'WWW-Authenticate': `Basic realm="${REALM}"`,
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store'
        }).send(page);
    });

    return true;
};

module.exports = { install, isLocalAuthentication, page };
