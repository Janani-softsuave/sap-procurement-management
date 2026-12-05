const nextNumber = async (entity, prefix, width = 6) => {
    const rows = await SELECT.from(entity).columns('number').where({ number: { like: `${prefix}-%` } });
    const highest = rows.reduce((max, row) => {
        const value = parseInt(row.number.slice(prefix.length + 1), 10);
        return Number.isNaN(value) ? max : Math.max(max, value);
    }, 0);
    return `${prefix}-${String(highest + 1).padStart(width, '0')}`;
};

module.exports = { nextNumber };
