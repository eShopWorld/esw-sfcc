const Logger = require('dw/system/Logger');
const CustomObjectMgr = require('dw/object/CustomObjectMgr');
let eswHelper = require('*/cartridge/scripts/helper/eswCoreHelper').getEswHelper;
/**
 * Returns the currency from a PA country entry.
 * @param {Object} countryData - PA country entry
 * @param {boolean} isV4 - whether PA v4 is enabled
 * @return {string|null} currency ISO code
 */
function getPaCountryCurrency(countryData, isV4) {
    if (isV4) {
        const display = countryData.currencyDisplay;
        return display ? display.currencyIso : null;
    }
    const roundingModels = countryData.roundingModels;
    return roundingModels && roundingModels.length && roundingModels[0] ? roundingModels[0].currencyIso : null;
}
/**
 * Indexes the first PA currency for each country.
 * @param {*} paJson - stored PA JSON custom attribute
 * @param {boolean} isV4 - whether PA v4 is enabled
 * @return {Object} currencies indexed by country ISO code
 */
function buildCurrencyByCountry(paJson, isV4) {
    const currencyByCountry = {};
    if (empty(paJson)) {
        return currencyByCountry;
    }
    const paData = JSON.parse(paJson);
    if (!isV4 && !paData) {
        return currencyByCountry;
    }
    for (let countryIndex = 0; countryIndex < paData.length; countryIndex++) {
        let countryData = paData[countryIndex];
        let countryIso = countryData.deliveryCountryIso;
        if (!Object.prototype.hasOwnProperty.call(currencyByCountry, countryIso)) {
            currencyByCountry[countryIso] = getPaCountryCurrency(countryData, isV4);
        }
    }
    return currencyByCountry;
}
/**
 * Returns Country Data
 * @param {string} country - country for data
 * @return {Object} data object
 */
function getCountryData(country) {
    const allCountries = require('*/cartridge/scripts/util/countries');
    const Constants = require('*/cartridge/scripts/util/Constants');
    let countryName;
    let staticCurrency;
    for (let i = 0; i < allCountries.length; i++) {
        if (allCountries[i].countryCode === country) {
            countryName = allCountries[i].name;
            staticCurrency = allCountries[i].defaultCurrency;
            break;
        }
    }
    if (countryName === undefined) {
        return {};
    }

    if (getCountryData.paVersion === undefined) {
        getCountryData.paVersion = eswHelper.getPaVersion();
    }
    const isV4 = getCountryData.paVersion === Constants.PA_V4;
    const paObject = CustomObjectMgr.getCustomObject('ESW_PA_DATA', 'ESW_PA_DATA');
    const paJson = paObject ? (isV4 ? paObject.custom.countryAdjustmentJson : paObject.custom.eswRoundingJson) : null;
    const cacheKey = getCountryData.paVersion + '|' + paJson;

    // PA JSON is indexed once and reused until the stored JSON changes
    if (!getCountryData.currencyByCountry || getCountryData.cachedJson !== cacheKey) {
        getCountryData.currencyByCountry = buildCurrencyByCountry(paJson, isV4);
        getCountryData.cachedJson = cacheKey;
    }

    let defaultCurrency = getCountryData.currencyByCountry[country];
    if (empty(defaultCurrency)) {
        Logger.warn('ESW Settings Job: No PA currency found for country {0}; using static country currency', country);
        defaultCurrency = staticCurrency;
    }
    if (empty(defaultCurrency)) {
        throw new Error('Missing PA and static currency for country ' + country);
    }
    return {
        countryCode: country,
        countryName: countryName,
        defaultCurrency: defaultCurrency
    };
}
/**
 * Returns Country Data
 * @param {Object} countryAdjustmentJson - ESW_PA_DATA JSON
 * @return {boolean} status
 */
function setCountriesData(countryAdjustmentJson) {
    let Transaction = require('dw/system/Transaction');
    try {
        Transaction.wrap(function () {
            for (let i = 0; i < countryAdjustmentJson.length; i++) {
                let countryData = getCountryData(countryAdjustmentJson[i].deliveryCountryIso);
                if (!empty(countryData)) {
                    let countryObj = CustomObjectMgr.getCustomObject('ESW_COUNTRIES', countryAdjustmentJson[i].deliveryCountryIso);
                    if (empty(countryObj)) {
                        countryObj = CustomObjectMgr.createCustomObject('ESW_COUNTRIES', countryAdjustmentJson[i].deliveryCountryIso);
                        countryObj.custom.defaultCurrencyCode = countryData.defaultCurrency;
                        countryObj.custom.isSupportedByESW = true;
                        countryObj.custom.name = countryData.countryName;
                        countryObj.custom.countryCode = countryData.countryCode;
                    } else {
                        countryObj.custom.defaultCurrencyCode = countryData.defaultCurrency;
                        countryObj.custom.name = countryData.countryName;
                    }
                }
            }
        });
        return true;
    } catch (e) {
        Logger.error('ESW Settings Job Error Countries: {0} {1}', e.message, e.stack);
        return false;
    }
}
/**
 * Returns Currencies Data
 * @param {Object} currenciesJSON - ESW_PA_DATA JSON
 * @return {boolean} - status
 */
function setCurrenicesData(currenciesJSON) {
    let Transaction = require('dw/system/Transaction');
    let Currency = require('dw/util/Currency');
    try {
        Transaction.wrap(function () {
            for (let i = 0; i < currenciesJSON.length; i++) {
                let currencyObj = CustomObjectMgr.getCustomObject('ESW_CURRENCIES', currenciesJSON[i].toShopperCurrencyIso);
                if (empty(currencyObj)) {
                    currencyObj = CustomObjectMgr.createCustomObject('ESW_CURRENCIES', currenciesJSON[i].toShopperCurrencyIso);
                    currencyObj.custom.currencyCode = currenciesJSON[i].toShopperCurrencyIso;
                    let currency = Currency.getCurrency(currenciesJSON[i].toShopperCurrencyIso);
                    currencyObj.custom.name = currency.getName();
                    currencyObj.custom.isSupportedByESW = true;
                }
            }
        });
        return true;
    } catch (e) {
        Logger.error('ESW Settings Job Error Currencies: {0} {1}', e.message, e.stack);
        return false;
    }
}
/**
 * Sets Global Setting for custom preferences
 */
function setGlobalSettings() {
    let Site = require('dw/system/Site').getCurrent();
    if (empty(Site.getCustomPreferenceValue('eswCheckoutServiceName'))) {
        Site.setCustomPreferenceValue('eswCheckoutServiceName', 'EswCheckoutV3Service.SFRA');
    }
    if (Site.getCustomPreferenceValue('eswUrlExpansionPairs').length === 0) {
        let expPairs = ['BaseUrl|Home-Show', 'ContinueShoppingUrl|Home-Show', 'BackToCartUrl|EShopWorld-GetCart', 'InventoryCheckFailurePageUrl|EShopWorld-GetCart'];
        Site.setCustomPreferenceValue('eswUrlExpansionPairs', expPairs);
    }
    if (!Site.getCustomPreferenceValue('eswRedirect').value) {
        Site.setCustomPreferenceValue('eswRedirect', 'Login');
    }
    if (Site.getCustomPreferenceValue('eswMetadataItems').length === 0) {
        let metaItems = ['OrderConfirmationUri_TestOnly|EShopWorld-Notify', 'OrderConfirmationBase64EncodedAuth_TestOnly|1 parameters', 'InventoryCheckUri_TestOnly|EShopWorld-ValidateInventory', 'InventoryCheckBase64EncodedAuth_TestOnly|1 parameters'];
        Site.setCustomPreferenceValue('eswMetadataItems', metaItems);
    }
    if (empty(Site.getCustomPreferenceValue('eswCatalogFeedSFTPService'))) {
        Site.setCustomPreferenceValue('eswCatalogFeedSFTPService', 'ESWSFTP');
    }
}
/**
 * Script file for calling price feed service api and update site preferences from response.
 * @param {Object} args The argument object
 * @return {boolean} - returns execute result
 */
function execute(args) {
    let Status = require('dw/system/Status');
    try {
        let customObj = CustomObjectMgr.getCustomObject('ESW_PA_DATA', 'ESW_PA_DATA');
        if (args.settingType === 'countries') {
            if (!setCountriesData(JSON.parse(customObj.custom.countryAdjustmentJson))) {
                eswHelper.eswInfoLogger('Error', '', 'ESW Settings Job error', 'setCountriesData Error');
                return new Status(Status.ERROR);
            }
        } else if (args.settingType === 'currencies') {
            if (!setCurrenicesData(JSON.parse(customObj.custom.fxRatesJson))) {
                eswHelper.eswInfoLogger('Error', '', 'ESW Settings Job error', 'setcurrenciesData Error');
                return new Status(Status.ERROR);
            }
        } else if (args.settingType === 'global') {
            let Transaction = require('dw/system/Transaction');
            Transaction.wrap(function () {
                setGlobalSettings();
            });
        }
    } catch (e) {
        Logger.error('ESW Settings Job Error: {0} {1}', e.message, e.stack);
        eswHelper.eswInfoLogger('ESW Settings Job error:', e, e.message, e.stack);
        return new Status(Status.ERROR);
    }
    return new Status(Status.OK);
}
exports.execute = execute;