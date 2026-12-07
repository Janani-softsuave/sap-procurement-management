const fs = require('fs');
const path = require('path');
const YAML = require('yaml');

const AUDIT_RESOURCE = 'procurement-auditlog';
const SERVICE_MODULE = 'procurement-srv';
const CONSOLE_AUDIT = { requires: { 'audit-log': { kind: 'audit-log-to-console' } } };

const derive = (descriptor) => {
    const trial = structuredClone(descriptor);
    trial.resources = trial.resources.filter((resource) => resource.name !== AUDIT_RESOURCE);
    for (const module of trial.modules) {
        module.requires = (module.requires || []).filter((required) => required.name !== AUDIT_RESOURCE);
        if (module.requires.length === 0) delete module.requires;
        if (module.name === SERVICE_MODULE) {
            module.properties = { ...module.properties, CDS_CONFIG: JSON.stringify(CONSOLE_AUDIT) };
        }
    }
    return trial;
};

const render = (descriptor) => YAML.stringify(descriptor, { lineWidth: 0 });

const SOURCE = path.join(__dirname, '..', 'mta.yaml');
const TARGET = path.join(__dirname, '..', 'mta-trial.yaml');

if (require.main === module) {
    fs.writeFileSync(TARGET, render(derive(YAML.parse(fs.readFileSync(SOURCE, 'utf8')))));
    process.stdout.write(`Written ${path.basename(TARGET)}\n`);
}

module.exports = { derive, render, SOURCE, TARGET };
