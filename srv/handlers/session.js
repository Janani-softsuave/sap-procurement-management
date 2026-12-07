const ROLES = ['Requester', 'Manager', 'Procurement', 'Admin'];

module.exports = (service) => {
    service.on('me', (req) => ({
        id: req.user.id,
        roles: ROLES.filter((role) => req.user.is(role))
    }));
};
