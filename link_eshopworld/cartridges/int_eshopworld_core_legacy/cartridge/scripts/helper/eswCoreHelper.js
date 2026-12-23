const Site = require('dw/system/Site').getCurrent();
const getEswHelper = {
    getBasicAuthUser: function () {
        return Site.getCustomPreferenceValue('eswBasicAuthUser') || '';
    },
    getBasicAuthPassword: function () {
        return Site.getCustomPreferenceValue('eswBasicAuthPassword') || '';
    },
    getClientID: function () {
        return Site.getCustomPreferenceValue('eswClientID');
    },
    getClientSecret: function () {
        return Site.getCustomPreferenceValue('eswClientSecret');
    },
    getProductionClientSecret: function () {
        return Site.getCustomPreferenceValue('eswProductionClientSecret');
    }
};

const base = module.superModule;
base.getEswHelper.getBasicAuthUser = getEswHelper.getBasicAuthUser;
base.getEswHelper.getBasicAuthPassword = getEswHelper.getBasicAuthPassword;
base.getEswHelper.getProductionClientSecret = getEswHelper.getProductionClientSecret;
module.exports = base;