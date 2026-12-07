const cds = require('@sap/cds');

const bump = (series) => {
    const { NumberRanges } = cds.entities('procurement');
    return UPDATE(NumberRanges).set({ current: { '+=': 1 } }).where({ series });
};

const highestUsed = async (entity, prefix) => {
    const rows = await SELECT.from(entity).columns('number').where({ number: { like: `${prefix}-%` } });
    return rows.reduce((max, row) => {
        const value = parseInt(row.number.slice(prefix.length + 1), 10);
        return Number.isNaN(value) ? max : Math.max(max, value);
    }, 0);
};

const initialise = async (entity, prefix) => {
    const { NumberRanges } = cds.entities('procurement');
    try {
        await INSERT.into(NumberRanges).entries({ series: prefix, current: await highestUsed(entity, prefix) });
    } catch (error) {
        return error;
    }
    return null;
};

const nextNumber = async (entity, prefix, width = 6) => {
    const { NumberRanges } = cds.entities('procurement');

    let updated = await bump(prefix);
    if (!updated) {
        const failure = await initialise(entity, prefix);
        updated = await bump(prefix);
        if (!updated) throw failure || new Error(`Number range ${prefix} could not be initialised`);
    }

    const { current } = await SELECT.one.from(NumberRanges).columns('current').where({ series: prefix });
    return `${prefix}-${String(current).padStart(width, '0')}`;
};

module.exports = { nextNumber };
