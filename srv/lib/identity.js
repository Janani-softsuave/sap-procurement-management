const normalise = (value) => (value === null || value === undefined ? '' : String(value).trim().toLowerCase());

const sameUser = (left, right) => {
    const normalised = normalise(left);
    return normalised !== '' && normalised === normalise(right);
};

module.exports = { sameUser };
