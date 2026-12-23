/* eslint-disable no-undef */
/* eslint-disable no-mixed-operators */

/**
 * Helper script to get all ESW site preferences
 **/
const Site = require('dw/system/Site').getCurrent();

const Cookie = require('dw/web/Cookie');
const Transaction = require('dw/system/Transaction');
const logger = require('dw/system/Logger');
const ArrayList = require('dw/util/ArrayList');
const URLUtils = require('dw/web/URLUtils');
const ContentMgr = require('dw/content/ContentMgr');

const eswPricingHelper = require('*/cartridge/scripts/helper/eswPricingHelper').eswPricingHelper;
const eswCoreService = require('*/cartridge/scripts/services/EswCoreService').getEswServices();
const Constants = require('*/cartridge/scripts/util/Constants');
const Currency = require('dw/util/Currency');
/**
 * Returns a random integer from 0 (inclusive) to max (exclusive)
 * @param {number} max - upper bound
 * @returns {number} - random index
 */
function randomIndex(max) {
    const SecureRandom = require('dw/crypto/SecureRandom');
    return new SecureRandom().nextInt(max);
}

function isSfNextArchitecture() {
    const responseMapping = Site.getCustomPreferenceValue('eswHeadlessResponseMapping');
    if (responseMapping === null || typeof responseMapping === 'undefined') {
        return false;
    }
    return responseMapping.getValue().toLowerCase() === Constants.SFNEXT_MAPPING_MODE;
}

const getEswHelper = {
    isEnableLandingPageRedirect: function () {
        return Site.getCustomPreferenceValue('eswEnableLandingPageRedirect');
    },
    isEswSplitShipmentEnabled: function () {
        return Site.getCustomPreferenceValue('eswEnableSplitShipment');
    },
    isEswCatalogFeatureEnabled: function () {
        return Site.getCustomPreferenceValue('isEswCatalogFeatureEnabled');
    },
    isEswCatalogInternalValidationEnabled: function () {
        return this.isEswCatalogFeatureEnabled() && Site.getCustomPreferenceValue('isEswCatalogInternalValidationEnabled');
    },
    isEswCatalogApiMethod: function () {
        return this.isEswCatalogFeatureEnabled() && this.getCatalogUploadMethod() === Constants.API;
    },
    isEswMultiAddressEnabled: function () {
        return Site.getCustomPreferenceValue('isEswMultiAddressEnabled');
    },
    getEswCatalogFeedLastExec: function () {
        return Site.getCustomPreferenceValue('eswCatalogFeedTimeStamp');
    },
    isEnabledMultiOrigin: function () {
        return this.getEShopWorldModuleEnabled()
            && Site.getCustomPreferenceValue('eswMultiOriginEnabled')
            && !isSfNextArchitecture();
    },
    isEswSelfHostedOcEnabled: function () {
        return this.getEShopWorldModuleEnabled()
            && Site.getCustomPreferenceValue('isEswSelfHostedOcEnabled') === true
            && !isSfNextArchitecture();
    },
    getEswSelfhostedOcPageUrlPref: function () {
        return Site.getCustomPreferenceValue('eswSelfhostedOcPageUrl');
    },
    /**
     * Checks if the ESW Embedded Checkout feature is enabled.
     *
     * @returns {boolean} True if the ESW Embedded Checkout feature is enabled, false otherwise.
     */
    isEswEnabledEmbeddedCheckout: function () {
        let result = false;
        try {
            const embCheckoutHelper = require('*/cartridge/scripts/helper/eckoutHelper').eswEmbCheckoutHelper;
            result = Site.getCustomPreferenceValue('eswIsIframeCheckoutEnabled') && !empty(embCheckoutHelper.getEswEmbCheckoutScriptPath());
        } catch (e) {
            // if cartridge is not inculded then gracefully return false from the function
            result = false;
        }
        return this.getEShopWorldModuleEnabled() && result && !isSfNextArchitecture();
    },
    isEswEnabledSparkPricingConversion: function () {
        try{
            const embCheckoutHelper = require('*/cartridge/scripts/helper/eckoutHelper').eswEmbCheckoutHelper;
            let countryCode = this.getAvailableCountry();
            let selectedCountryDetail = this.getSelectedCountryDetail(countryCode);
            let isFixedPriceCountry = selectedCountryDetail ? selectedCountryDetail.isFixedPriceModel : false;
            return !empty(embCheckoutHelper.getEswEmbCheckoutScriptPath())
                    && this.getEShopWorldModuleEnabled()
                    && Site.getCustomPreferenceValue('eswIsSparkDynamicPricingEnabled')
                    && !isFixedPriceCountry;
        }catch(e){
            return false;
        }
    },
    getEswHeadlessSiteUrl: function () {
        return Site.getCustomPreferenceValue('eswHeadlessSiteUrl');
    },
    /**
     * Gets the path to the ESW Embedded Checkout script if feature is enabled, return null otherwise.
     *
     * @returns {string|null} The path to the ESW Embedded Checkout script.
     */
    getEswEmbCheckoutScriptPath: function () {
        let embScriptPath = null;
        try {
            const embCheckoutHelper = require('*/cartridge/scripts/helper/eckoutHelper').eswEmbCheckoutHelper;
            if (this.isEswEnabledEmbeddedCheckout() || this.isEswEnabledSparkPricingConversion()) {
                embScriptPath = embCheckoutHelper.getEswEmbCheckoutScriptPath();
            }
        } catch (e) {
            // if cartridge is not inculded then gracefully return false from the function
            embScriptPath = null;
        }
        return embScriptPath;
    },
    /**
     * Determine pa version used by the service URL
     * @returns {string} pa version
     */
    getPaVersion: function () {
        let LocalServiceRegistry = require('dw/svc/LocalServiceRegistry');
        let paVersion = Constants.UNKNOWN;
        let serviceUrl = '';
        try {
            let serviceCreds = LocalServiceRegistry.createService('EswPriceFeedService', {
                parseResponse: function (service) {
                    return service;
                }
            });
            serviceUrl = serviceCreds.getURL();
            if (!empty(serviceUrl)) {
                if (serviceUrl.indexOf('api/4.0') !== -1) {
                    paVersion = Constants.PA_V4;
                } else if (serviceUrl.indexOf('api/v3') !== -1) {
                    paVersion = Constants.PA_V3;
                }
            } else {
                let version = Site.getCustomPreferenceValue('eswPricingAdvisorVersion');
                paVersion = (version && version.value === 'v4') ? Constants.PA_V4 : Constants.PA_V3;
            }
        } catch (e) {
            paVersion = Constants.PA_V3;
        }
        return paVersion;
    },
    /**
     * Determine catalog upload Mehod used by the service URL
     * @returns {string} uploadMethod
     */
    getCatalogUploadMethod: function () {
        let LocalServiceRegistry = require('dw/svc/LocalServiceRegistry');
        let uploadMethod = this.isEswCatalogFeatureEnabled() ? Constants.API : Constants.SFTP;

        try {
            if (this.isEswCatalogFeatureEnabled()) {
                // Check API service first
                try {
                    let apiServiceCreds = LocalServiceRegistry.createService('ESWCatalogService', {
                        parseResponse: function (service) {
                            return service;
                        }
                    });
                    let apiServiceUrl = apiServiceCreds.getURL();
                    if (!empty(apiServiceUrl) && apiServiceUrl.endsWith('/RetailerCatalog')) {
                        uploadMethod = Constants.API;
                        return uploadMethod;
                    }
                } catch (apiErr) {
                    logger.error('getCatalogUploadMethod: Failed to load ESWCatalogService → ' + apiErr);
                }
            }

            // Always check SFTP if API wasn't selected
            try {
                let sftpServiceCreds = LocalServiceRegistry.createService('ESWSFTP', {
                    parseResponse: function (service) {
                        return service;
                    }
                });
                let sftpServiceUrl = sftpServiceCreds.getURL();
                if (!empty(sftpServiceUrl) && sftpServiceUrl.indexOf('sftp2') === 0) {
                    uploadMethod = Constants.SFTP;
                }
            } catch (sftpErr) {
                logger.error('getCatalogUploadMethod: Failed to load ESWSFTP → ' + sftpErr);
            }
        } catch (e) {
            logger.error('getCatalogUploadMethod: Unexpected error → ' + e);
        }
        return uploadMethod;
    },
    getEShopWorldModuleEnabled: function () {
        return Site.getCustomPreferenceValue('eswModuleEnabled');
    },
    getEswCatalogFeedProductCustomAttrFieldMapping: function () {
        return Site.getCustomPreferenceValue('eswCatalogFeedProductCustomAttrFieldMapping');
    },
    /**
     * Returns allowed SFCC locales that match the given country code,
     * derived from Site.getAllowedLocales() and dw.util.Locale.
     * Replaces the previous eswCountrylocale custom object lookup.
     * @param {string} countryCode - ISO country code (e.g. 'IE', 'US')
     * @returns {Array} - array of matching locale strings (e.g. ['en_IE', 'fr_IE'])
     */
    getCountryLocalesFromSite: function (countryCode) {
        let Locale = require('dw/util/Locale');
        let allowedLocales = Site.getCurrent().getAllowedLocales();
        let allowedLocalesArr = !empty(allowedLocales) ? allowedLocales.toArray() : [];
        return allowedLocalesArr.filter(function (localeId) {
            let localeObj = Locale.getLocale(localeId);
            return localeObj && localeObj.country === countryCode;
        });
    },
    getAllCountries: function () {
        let allCountriesCO = this.queryAllCustomObjects('ESW_COUNTRIES', '', 'custom.name asc'),
            countriesArr = [];
        if (allCountriesCO.count > 0) {
            while (allCountriesCO.hasNext()) {
                let countryDetail = allCountriesCO.next();
                let countryCode = countryDetail.getCustom().countryCode;
                if (!empty(countryCode)) {
                    let countryLocales = this.getCountryLocalesFromSite(countryCode);
                    countriesArr.push({
                        value: countryCode,
                        displayValue: countryDetail.getCustom().name,
                        defaultCurrencyCode: countryDetail.getCustom().defaultCurrencyCode,
                        isSupportedByESW: countryDetail.getCustom().isSupportedByESW || false,
                        isFixedPriceModel: countryDetail.getCustom().isFixedPriceModel || false,
                        locale: countryLocales.length > 0 ? countryLocales[0] : null,
                        locales: countryLocales.join(',')
                    });
                }
            }
        }
        return countriesArr;
    },
    getAllowedCurrencies: function () {
        let allowedCurrencies = [],
            allowedCurrenciesCO = this.queryAllCustomObjects('ESW_CURRENCIES', 'custom.isSupportedByESW = true', 'custom.name asc');
        if (allowedCurrenciesCO.count > 0) {
            while (allowedCurrenciesCO.hasNext()) {
                let EswAllowedCurrency = allowedCurrenciesCO.next();
                allowedCurrencies.push({
                    value: EswAllowedCurrency.getCustom().currencyCode,
                    displayValue: EswAllowedCurrency.getCustom().name
                });
            }
        }
        return allowedCurrencies;
    },
    getAllowedLanguages: function () {
        return Site.getCustomPreferenceValue('eswAllowedLanguages');
    },
    getBasicAuthEnabled: function () {
        return Site.getCustomPreferenceValue('eswBasicAuthEnabled');
    },
    getReturnProhibitionEnabled: function () {
        return Site.getCustomPreferenceValue('eswEnableReturnProhibition');
    },
    /**
     * Returns the credential configured on the given service
     * @param {string} serviceName - service ID as defined in Business Manager
     * @returns {dw.svc.ServiceCredential|null} - service credential or null
     */
    getServiceCredential: function (serviceName) {
        if (empty(serviceName)) {
            return null;
        }
        try {
            const LocalServiceRegistry = require('dw/svc/LocalServiceRegistry');
            return LocalServiceRegistry.createService(serviceName, {}).getConfiguration().getCredential();
        } catch (e) {
            logger.error('Unable to read credential for service {0}: {1}', serviceName, e.message);
            return null;
        }
    },
    getBasicAuthUser: function () {
        const credential = this.getServiceCredential('EswBasicAuthService');
        return (credential && credential.getUser()) || '';
    },
    getBasicAuthPassword: function () {
        const credential = this.getServiceCredential('EswBasicAuthService');
        return (credential && credential.getPassword()) || '';
    },
    getClientID: function () {
        const credential = this.getServiceCredential('EswOAuthService');
        return (credential && credential.getUser()) || '';
    },
    getClientSecret: function () {
        const credential = this.getServiceCredential('EswOAuthService');
        return (credential && credential.getPassword()) || '';
    },
    getOcapiClientID: function () {
        return Site.getCustomPreferenceValue('eswOcapiClientId');
    },
    getEnableHeaderBar: function () {
        return Site.getCustomPreferenceValue('eswEnableHeaderPagebar');
    },
    getEnableFooterBar: function () {
        return Site.getCustomPreferenceValue('eswEnableFooterBar');
    },
    getEnableLandingPage: function () {
        return Site.getCustomPreferenceValue('eswEnableLandingPage');
    },
    getEnableLandingPageBar: function () {
        return Site.getCustomPreferenceValue('eswEnableLandingpageBar');
    },
    getEnableCountryLandingBar: function () {
        return Site.getCustomPreferenceValue('eswEnableCountryLandingbar');
    },
    getEnableCurrencyLandingBar: function () {
        return Site.getCustomPreferenceValue('eswEnableCurrencyLandingbar');
    },
    getEnableLanguageLandingBar: function () {
        return Site.getCustomPreferenceValue('eswEnableLanguageLandingbar');
    },
    getEnableInventoryCheck: function () {
        return Site.getCustomPreferenceValue('eswEnableInventoryCheck');
    },
    getEShopWorldTaxInformationEnabled: function () {
        return Site.getCustomPreferenceValue('eswEnableTaxInformation');
    },
    getFixedPriceModelCountries: function () {
        let fixedCountriesCO = this.queryAllCustomObjects('ESW_COUNTRIES', 'custom.isFixedPriceModel = true', 'custom.name asc'),
            countriesArr = [];
        if (fixedCountriesCO.count > 0) {
            while (fixedCountriesCO.hasNext()) {
                let countryDetail = fixedCountriesCO.next();
                countriesArr.push({
                    value: countryDetail.getCustom().countryCode,
                    displayValue: countryDetail.getCustom().name
                });
            }
        }
        return countriesArr;
    },
    getMetadataItems: function () {
        return Site.getCustomPreferenceValue('eswMetadataItems');
    },
    getProductLineMetadataItemsPreference: function () {
        return Site.getCustomPreferenceValue('eswProductLineMetadataItems');
    },
    getCustomerMetadataPreference: function () {
        return Site.getCustomPreferenceValue('eswCustomerMetaData');
    },
    getBasketMetadataPreference: function () {
        return Site.getCustomPreferenceValue('eswBasketMetaData');
    },
    getOverridePriceBooks: function (countryCode) {
        let overridePriceBooksArr = [],
            listPriceBook = Site.getCustomPreferenceValue('eswFixedListPriceBookPattern'),
            salePriceBook = Site.getCustomPreferenceValue('eswFixedSalePriceBookPattern');
        if (!empty(countryCode) && typeof countryCode !== 'object' && !empty(listPriceBook)) {
            overridePriceBooksArr.push(listPriceBook.replace(/{countryCode}+/g, countryCode.toLowerCase()));
        }
        if (!empty(countryCode) && typeof countryCode !== 'object' && !empty(salePriceBook)) {
            overridePriceBooksArr.push(salePriceBook.replace(/{countryCode}+/g, countryCode.toLowerCase()));
        }
        return overridePriceBooksArr;
    },
    getPriceBookCurrency: function (priceBookId) {
        let PriceBookMgr = require('dw/catalog/PriceBookMgr'),
            priceBookObj = PriceBookMgr.getPriceBook(priceBookId);

        return (!empty(priceBookObj)) ? priceBookObj.getCurrencyCode() : null;
    },
    getOverrideShipping: function () {
        return !empty(Site.getCustomPreferenceValue('eswOverrideShipping')) ? Site.getCustomPreferenceValue('eswOverrideShipping') : [];
    },
    getDayOfLastAPICall: function () {
        return Site.getCustomPreferenceValue('eswDay');
    },
    getGeoLookup: function () {
        return Site.getCustomPreferenceValue('enableGeoLookup');
    },
    getGeoIpAlert: function () {
        return Site.getCustomPreferenceValue('eswEnableGeoIpAlert');
    },
    getUrlExpansionPairs: function () {
        return Site.getCustomPreferenceValue('eswUrlExpansionPairs');
    },
    getPwaUrlExpansionPairs: function () {
        return Site.getCustomPreferenceValue('eswPwaUrlExpansionPairs');
    },
    getAdditionalExpansionPairs: function () {
        return Site.getCustomPreferenceValue('additionalExpansionPairs');
    },
    getRedirect: function () {
        return Site.getCustomPreferenceValue('eswRedirect');
    },
    getPricingAdvisorData: function () {
        let paDataObj = {
            fxRates: '',
            countryAdjustment: '',
            roundingModels: '',
            eswPricingSynchronizationId: '',
            eswPriceFeedLastUpdated: ''
        };
        let paCustomObj = this.getCustomObjectDetails('ESW_PA_DATA', 'ESW_PA_DATA');
        if (paCustomObj) {
            paDataObj.fxRates = JSON.parse(paCustomObj.getCustom().fxRatesJson);
            paDataObj.countryAdjustment = JSON.parse(paCustomObj.getCustom().countryAdjustmentJson);
            paDataObj.roundingModels = JSON.parse(paCustomObj.getCustom().eswRoundingJson);
            paDataObj.eswPricingSynchronizationId = paCustomObj.getCustom().eswPricingSynchronizationId;
            paDataObj.eswPriceFeedLastUpdated = paCustomObj.getCustom().eswPriceFeedLastUpdated;
        }
        return paDataObj;
    },
    getSelectedInstance: function () {
        return Site.getCustomPreferenceValue('eswInstance').value.toString();
    },
    getSelectedPriceFeedInstance: function () {
        return Site.getCustomPreferenceValue('eswPriceFeedInstance').value.toString();
    },
    getProductionClientSecret: function () {
        const credential = this.getServiceCredential('EswPriceFeedService');
        return (credential && credential.getPassword()) || '';
    },
    getCheckoutServiceName: function () {
        return Site.getCustomPreferenceValue('eswCheckoutServiceName');
    },
    /**
     * Check whether the configured checkout service is V3
     * @param {string} checkoutServiceName - optional override value
     * @returns {boolean} - true when EswCheckoutV3Service is configured
     */
    isCheckoutServiceV3: function (checkoutServiceName) {
        let name = checkoutServiceName || this.getCheckoutServiceName();
        if (empty(name)) {
            return false;
        }
        return name.indexOf('EswCheckoutV3Service') !== -1;
    },
    isUpdateOrderPaymentStatusToPaidAllowed: function () {
        return Site.getCustomPreferenceValue('eswUpdateOrderPaymentStatusToPaid');
    },
    getEswSessionTimeout: function () {
        return Site.getCustomPreferenceValue('eswSessionTimeout');
    },
    isUseDeliveryContactDetailsForPaymentContactDetailsPrefEnabled: function () {
        return Site.getCustomPreferenceValue('eswUseDeliveryContactDetailsForPaymentContactDetails');
    },
    isMultipleFxRatesEnabled: function () {
        return Site.getCustomPreferenceValue('eswEnableMultipleFxRates');
    },
    isEswRoundingsEnabled: function () {
        return Site.getCustomPreferenceValue('eswEnableRoundings');
    },
    getHeadlessResponseMapping: function () {
        return Site.getCustomPreferenceValue('eswHeadlessResponseMapping').getValue().toLowerCase();
    },
    isCheckoutRegisterationEnabled: function () {
        return Site.getCustomPreferenceValue('eswEnablePostOcRegistration') && !isSfNextArchitecture();
    },
    getLocalizedPricingCountries: function () {
        return Site.getCustomPreferenceValue('eswLocalizedPricingCountries');
    },
    getLocalizedPromotionsConfig: function () {
        return Site.getCustomPreferenceValue('eswLocalizedPromotions');
    },
    isFrontendConversionEnabled: function () {
        return Site.getCustomPreferenceValue('eswEnableFrontendPricesConversion') && !this.isEswEnabledSparkPricingConversion();
    },
    isSkipFlaggedLocalPriceEnabled: function () {
        return Site.getCustomPreferenceValue('eswSkipFlaggedLocalPrice');
    },
    getRussianStorageDataUrl: function () {
        return !empty(Site.getCustomPreferenceValue('eswRussianDataStorageUrl')) ? Site.getCustomPreferenceValue('eswRussianDataStorageUrl') : '';
    },
    geteswImageType: function () {
        return !empty(Site.getCustomPreferenceValue('eswImageType')) ? Site.getCustomPreferenceValue('eswImageType') : 'small';
    },
    getTopLevelDomain: function () {
        return Site.getCustomPreferenceValue('eswTopLevelDomain');
    },
    getReturnOrderType: function () {
        return Site.getCustomPreferenceValue('eswReturnOrderType').value;
    },
    getBaseCurrency: function () {
        return Site.getCustomPreferenceValue('eswBaseCurrency').value;
    },
    isOrderDetailEnabled: function () {
        return Site.getCustomPreferenceValue('eswEnableOrderDetail');
    },
    isEswNativeShippingHidden: function () {
        return Site.getCustomPreferenceValue('eswHideNativeShipping');
    },
    getSelectedCountryDetail: function (countryCode) {
        let baseCurrency = this.getBaseCurrencyPreference(countryCode),
            selectedCountry = {
                countryCode: countryCode,
                name: '',
                defaultCurrencyCode: baseCurrency,
                baseCurrencyCode: baseCurrency,
                isSupportedByESW: false,
                isFixedPriceModel: false
            },
            selectedCountryCO = this.getCustomObjectDetails('ESW_COUNTRIES', countryCode);
        if (selectedCountryCO) {
            selectedCountry.name = selectedCountryCO.getCustom().name;
            selectedCountry.defaultCurrencyCode = selectedCountryCO.getCustom().defaultCurrencyCode;
            selectedCountry.baseCurrencyCode = selectedCountryCO.getCustom().baseCurrencyCode;
            selectedCountry.isSupportedByESW = selectedCountryCO.getCustom().isSupportedByESW;
            selectedCountry.isFixedPriceModel = selectedCountryCO.getCustom().isFixedPriceModel;
        }
        return selectedCountry;
    },
    getDefaultCurrencyForCountry: function (countryCode) {
        let foundCountryCO = this.getCustomObjectDetails('ESW_COUNTRIES', countryCode);
        if (foundCountryCO) {
            let defaultCurrency = foundCountryCO.getCustom().defaultCurrencyCode;
            if (empty(defaultCurrency)) {
                return this.getBaseCurrencyPreference();
            }
            return defaultCurrency;
        }
        return this.getBaseCurrencyPreference();
    },
    getAllowedCountries: function () {
        let allowedCountries = [],
            allowedCountriesCO = this.queryAllCustomObjects('ESW_COUNTRIES', 'custom.isSupportedByESW = true', 'custom.name asc');
        if (allowedCountriesCO.count > 0) {
            while (allowedCountriesCO.hasNext()) {
                let EswAllowedCountry = allowedCountriesCO.next();
                allowedCountries.push(EswAllowedCountry.getCustom().countryCode);
            }
        }
        return allowedCountries;
    },
    getBaseCurrencyPreference: function (selectedCountryCode) {
        let defaultBaseCurrency = Site.getCustomPreferenceValue('eswBaseCurrency').value;
        if (this.isMultipleFxRatesEnabled()) {
            let countryCode = empty(selectedCountryCode) ? this.getAvailableCountry() : selectedCountryCode;
            let defaultCountryCurrencyMapping = this.getCustomObjectDetails('ESW_COUNTRIES', countryCode);
            if (defaultCountryCurrencyMapping) {
                let matchedCountryWithBaseCurrency = defaultCountryCurrencyMapping.custom.baseCurrencyCode;
                if (empty(matchedCountryWithBaseCurrency)) {
                    return defaultBaseCurrency;
                }
                return matchedCountryWithBaseCurrency;
            }
        }
        return defaultBaseCurrency;
    },
    /**
     * Check if product is return prohibited in current selected Country
     * @param {Object} product - Product object
     * @param {Object} shopperCountry - shopperCountry
     * @return {boolean} - true/ false
     */
    isReturnProhibited: function (product, shopperCountry) {
        if (this.getReturnProhibitionEnabled()) {
            let currCountry = shopperCountry || this.getAvailableCountry();
            let returnProhibitedCountries = (product && product.custom && 'eswProductReturnProhibitedCountries' in product.custom) ? product.custom.eswProductReturnProhibitedCountries : null;
            if (!empty(returnProhibitedCountries)) {
                // eslint-disable-next-line no-restricted-syntax
                for (let country in returnProhibitedCountries) {
                    // eslint-disable-next-line eqeqeq
                    if (returnProhibitedCountries[country].toLowerCase() == 'all' || returnProhibitedCountries[country].toLowerCase() == currCountry.toLowerCase()) {
                        return true;
                    }
                }
            }
        }
        return false;
    },
    /**
     * Function to set cookies when country, currency and language selectors are selected
     * @param {string} country - country
     * @param {string} currency - currency
     * @param {*} locale - locale of storefront
     * @param {string} paCategory - category for pricing advisor
     * @returns {Object} - fxRate, countryAdjustment and rounding rules
     */
    selectCountry: function (country, currency, locale, paCategory) {
        let eswPaV4Helper = require('*/cartridge/scripts/helper/eswHelperPav4');
        let selectedPaCategory = null;
        let paVersion = this.getPaVersion();
        let eswCurrency;
        if (request.httpCookies['esw.currency'] == null) {
            eswCurrency = this.createCookie('esw.currency', currency, '/');
        } else {
            eswCurrency = request.getHttpCookies()['esw.currency'];
            eswCurrency.maxAge = 0;
            eswCurrency = this.createCookie('esw.currency', currency, '/');
        }
        let eswLanguageIsoCode;
        if (request.httpCookies['esw.LanguageIsoCode'] == null) {
            eswLanguageIsoCode = this.createCookie('esw.LanguageIsoCode', locale, '/');
        } else {
            eswLanguageIsoCode = request.getHttpCookies()['esw.LanguageIsoCode'];
        }
        let baseCurrency = this.getBaseCurrencyPreference();
        let eswLocation;
        if (request.httpCookies['esw.location'] == null || request.httpCookies['esw.location'].value !== country) {
            if (request.httpCookies['esw.location'] == null) {
                eswLocation = this.createCookie('esw.location', country, '/');
            } else {
                eswLocation = request.getHttpCookies()['esw.location'];
                this.updateCookieValue(eswLocation, country);
            }
        }

        if (!this.getEnableCurrencyLandingBar() || empty(currency)) {
            // eslint-disable-next-line no-param-reassign
            currency = this.getDefaultCurrencyForCountry(country);
            this.updateCookieValue(eswCurrency, currency);
        }

        this.updateCookieValue(eswLanguageIsoCode, locale);
        delete session.privacy.fxRate;
        delete session.privacy.countryAdjustment;
        delete session.privacy.rounding;

        let paDataObj = this.getPricingAdvisorData(),
            fxRates = paDataObj.fxRates,
            countryAdjustment = paDataObj.countryAdjustment,
            roundingModels = paDataObj.roundingModels,
            selectedFxRate = [],
            selectedCountryAdjustment = [],
            selectedRoundingRule = [],
            paDataV4;

        if (!empty(fxRates)) {
            selectedFxRate = fxRates.filter(function (rates) {
                return rates.toShopperCurrencyIso === eswCurrency.value && rates.fromRetailerCurrencyIso === baseCurrency;
            });
        }

        switch (paVersion) {
            case Constants.PA_V4:
                selectedPaCategory = typeof paCategory === 'undefined' || empty(paCategory) ? Constants.DEFAULT_PA_CATEGORY : paCategory;
                paDataV4 = eswPaV4Helper.getPaDataByCategoryOrCountry(country, selectedPaCategory, eswCurrency);
                selectedCountryAdjustment = paDataV4.selectedCountryAdjustment;
                selectedRoundingRule = paDataV4.selectedRoundingRule;
                break;
            case Constants.PA_V3:
                if (!empty(countryAdjustment)) {
                    selectedCountryAdjustment = countryAdjustment.filter(function (adjustment) {
                        return adjustment.deliveryCountryIso === country;
                    });
                }

                if (!empty(roundingModels)) {
                    let selectedRoundingModel = roundingModels.filter(function (rule) {
                        return rule.deliveryCountryIso === country;
                    });

                    if (!empty(selectedRoundingModel)) {
                        selectedRoundingRule = selectedRoundingModel[0].roundingModels.filter(function (rule) {
                            return rule.currencyIso === eswCurrency.value;
                        });
                    }
                }
                break;
            default:
                logger.error('Error while select country: Unknown PA version {0} ', paVersion);
                throw new Error('Unknown PA version ' + paVersion);
        }

        if (empty(selectedFxRate) && eswCurrency.value === baseCurrency) {
            let baseCurrencyFxRate = {
                fromRetailerCurrencyIso: baseCurrency,
                rate: '1',
                toShopperCurrencyIso: baseCurrency
            };
            selectedFxRate.push(baseCurrencyFxRate);
        }

        if (empty(selectedFxRate)) {
            let currencyFxRate = {
                fromRetailerCurrencyIso: currency,
                rate: '1',
                toShopperCurrencyIso: currency
            };
            selectedFxRate.push(currencyFxRate);
        }
        let fxRateFinal = selectedFxRate[0];
        let countryAdjustmentFinal = selectedCountryAdjustment[0];
        let roundingFinal = selectedRoundingRule[0];

        session.privacy.fxRate = JSON.stringify(fxRateFinal);
        session.privacy.countryAdjustment = !empty(countryAdjustmentFinal) ? JSON.stringify(countryAdjustmentFinal) : '';
        session.privacy.rounding = !empty(roundingFinal) ? JSON.stringify(roundingFinal) : '';
        this.setCustomerCookies();
        return {
            fxRates: fxRateFinal,
            countryAdjustments: countryAdjustmentFinal,
            roundingRules: roundingFinal
        };
    },
    getPwaUrl: function () {
        return Site.getCustomPreferenceValue('eswHeadlessSiteUrl');
    },
    /**
     * Get PWA shopper url
     * @param {string} countryCode - country code
     * @param {string} isMultiLocaleEnabled - bool
     * @returns {string} - PWA shopper url
     */
    getPwaShopperUrl: function (countryCode, isMultiLocaleEnabled) {
        let baseUrl = this.getPwaUrl();
        if (!empty(countryCode)) {
            // eslint-disable-next-line no-param-reassign
            countryCode = !empty(isMultiLocaleEnabled) ? countryCode : countryCode.toLowerCase();
            baseUrl += '/' + countryCode;
        }
        return baseUrl;
    },
    /*
     * Function to set initial selected country from cookie or geolocation or preferences or URL
     */
    getAvailableCountry: function () {
        let eswCountryUrlParam = Site.getCustomPreferenceValue('eswCountryUrlParam');
        let urlParameter = (!empty(request) && !empty(request.httpParameterMap) && !empty(eswCountryUrlParam)) ? request.httpParameterMap.get(eswCountryUrlParam) : null;
        if (urlParameter && !empty(urlParameter.value) && this.checkIsEswAllowedCountry(urlParameter.value)) {
            return urlParameter.value;
            // eslint-disable-next-line eqeqeq
        } else if (request.httpCookies['esw.location'] != null && request.httpCookies['esw.location'].value != '') {
            return request.getHttpCookies()['esw.location'].value;
        } else if (this.getGeoLookup()) {
            let geolocation = request.geolocation.countryCode;
            let matchCountryCO = this.getCustomObjectDetails('ESW_COUNTRIES', geolocation),
                matchCountry = (matchCountryCO) ? matchCountryCO.getCustom().countryCode : '';

            if (empty(matchCountry)) {
                let allowedCountries = this.getAllowedCountries();
                return !empty(allowedCountries) ? allowedCountries[0] : this.getAllCountries()[0];
            }
            return geolocation;
            // eslint-disable-next-line no-else-return
        } else {
            // eslint-disable-next-line no-redeclare
            let allowedCountries = this.getAllowedCountries();
            return !empty(allowedCountries) ? allowedCountries[0] : this.getAllCountries()[0];
        }
    },
    /**
     * Check if current geo location is equals to the location cookie
     * @param {string} shopperCountry - Shopper country ISO code e.g. IE, CA
     * @returns {Object} - isSameCountry, geoLocation, alertMsg
     */
    isSameGeoIpCountry: function (shopperCountry) {
        const Resource = require('dw/web/Resource');
        let geoLocation = (shopperCountry && !empty(shopperCountry) && typeof shopperCountry !== 'undefined') ? shopperCountry : request.geolocation.countryCode;
        let isAllowedCountry = this.checkIsEswAllowedCountry(geoLocation);
        let alertMsg = {
            title: Resource.msg('alert.geoip.title', 'esw', null),
            body: Resource.msg('alert.geoip.message', 'esw', null)
        };
        if (!this.getGeoIpAlert() || !isAllowedCountry) {
            // When feature not in use then we do not need to show alert
            return { isSameCountry: true, geoLocation: geoLocation, alertMsg: alertMsg, r: 1 };
        }
        let countryCookie = !empty(request.httpCookies['esw.location']) ? request.httpCookies['esw.location'].value : null;
        let alertMsgContent = ContentMgr.getContent('eswGeoIpChangeWarning');
        if (!empty(alertMsgContent)) {
            alertMsg.title = alertMsgContent.getName();
            alertMsg.body = alertMsgContent.getCustom().body.markup;
        }
        if (empty(countryCookie) || empty(geoLocation)) {
            return { isSameCountry: true, geoLocation: isAllowedCountry ? geoLocation : geoLocation, alertMsg: alertMsg, r: 2 };
        }
        if (!empty(geoLocation) && !empty(countryCookie)) {
            return { isSameCountry: geoLocation === countryCookie, geoLocation: geoLocation, alertMsg: alertMsg, r: 3 };
        }
        return { isSameCountry: false, geoLocation: geoLocation, alertMsg: alertMsg, r: 4 };
    },
    /*
     * Function to perform fxrate calculations, apply adjustments, duty and tax and returns money object
     */
    // eslint-disable-next-line consistent-return
    getMoneyObject: function (price, noAdjustment, formatted, noRounding, selectedCountryInfoObjParam, promotionPriceObj) {
        let eswCalculationHelper = require('*/cartridge/scripts/helper/eswCalculationHelper').getEswCalculationHelper;
        if (typeof promotionPriceObj === 'undefined' || promotionPriceObj === null) {
            // eslint-disable-next-line no-param-reassign
            promotionPriceObj = false;
        }
        return eswCalculationHelper.getMoneyObject(price, noAdjustment, formatted, (promotionPriceObj === false || empty(promotionPriceObj)) ? noRounding : true, selectedCountryInfoObjParam, promotionPriceObj);
    },
    /**
     * Get PWA shopper url
     * @param {obj} currentBasket - Basket
     * @param {obj} selectedCountryDetail - selected country detail
     * @param {obj} docBasket - basket object
     * @returns {number} grandTotal - grand order total
     */
    getGrandTotal: function (currentBasket, selectedCountryDetail) {
        let pricingHelper = require('*/cartridge/scripts/helper/eswPricingHelper').eswPricingHelper;
        const eswHelperHL = require('*/cartridge/scripts/helper/eswHelperHL');
        let localizeObj = {
            localizeCountryObj: {
                countryCode: selectedCountryDetail.countryCode,
                currencyCode: selectedCountryDetail.defaultCurrencyCode
            },
            applyCountryAdjustments: 'true',
            applyRoundingModel: 'true'
        };
        let conversionPrefs = pricingHelper.getConversionPreference(localizeObj);
        let grandTotal = eswHelperHL.getFinalOrderTotalsObject(currentBasket, localizeObj, conversionPrefs).value;
        grandTotal = !empty(grandTotal) ? grandTotal : null;
        return grandTotal;
    },
    /**
     * Get content asset
     * @param {*} contentAssetId - content asset id
     * @returns {string} - content body
     */
    getContentAsset: function (contentAssetId) {
        let contentBody = null;
        let Resource = require('dw/web/Resource');
        try {
            let content = ContentMgr.getContent(contentAssetId);
            if (content) {
                contentBody = content.custom ? content.custom.body.markup : '';
            }
        } catch (e) {
            contentBody = null;
        }
        if (empty(contentBody)) {
            if (contentAssetId === 'esw-display-return-prohibited-message') {
                contentBody = Resource.msg('warning.product.not.returnable', 'esw', null);
            }
        }
        return contentBody;
    },
    /**
     * Change product prices from basket line item, this function should be used whenever need to change product price
     * @param {*} basketLineItems - basket line items from basket
     * @param {*} selectedCountryLocalizeObj - selectedCountryLocalizeObj
     * @returns {Object} - modified line items
     */
    modifyLineItems: function (basketLineItems, selectedCountryLocalizeObj) {
        const eswHelperHL = require('*/cartridge/scripts/helper/eswHelperHL');
        let docModifiedLineItems = new ArrayList([]);
        let isOrderableBasket = true;
        for (let i = 0; i < basketLineItems.length; i++) {
            let productItem = basketLineItems[i];
            if (!selectedCountryLocalizeObj.isFixedPriceModel && !empty(productItem.price)) {
                productItem.price = this.getMoneyObject(productItem.price.toString(), false, false, false, selectedCountryLocalizeObj).value;
                productItem.basePrice = this.getMoneyObject(productItem.basePrice.toString(), false, false, false, selectedCountryLocalizeObj).value;
                productItem.priceAfterItemDiscount = this.getMoneyObject(productItem.priceAfterItemDiscount.toString(), false, false, false, selectedCountryLocalizeObj).value;
                productItem.priceAfterOrderDiscount = this.getMoneyObject(productItem.priceAfterOrderDiscount.toString(), false, false, false, selectedCountryLocalizeObj).value;
                for (let j = 0; j < productItem.priceAdjustments.length; j++) {
                    if (request.isSCAPI()) {
                        productItem.priceAdjustments[j].price = this.getMoneyObject(productItem.priceAdjustments[0].price.toString().replace(/-/g, ""), false, false, true, selectedCountryLocalizeObj).value;
                        if (productItem.priceAfterItemDiscount !== (productItem.price - productItem.priceAdjustments[j].price)) {
                            productItem.priceAfterItemDiscount = productItem.price - productItem.priceAdjustments[j].price;
                            productItem.priceAdjustments[j].price = -productItem.priceAdjustments[j].price;
                        }
                    } else {
                        productItem.priceAdjustments[j].price = this.getMoneyObject(productItem.priceAdjustments[0].price.toString(), false, false, false, selectedCountryLocalizeObj).value;
                    }
                }
            }
            // restricted product
            productItem.c_eswRestrictedProduct = eswHelperHL.isProductRestricted(productItem.productId, selectedCountryLocalizeObj.countryCode);
            if (isOrderableBasket === true && productItem.c_eswRestrictedProduct === true) {
                isOrderableBasket = false;
            }
            // Return restricted product
            productItem.c_eswReturnProhibited = !productItem.c_eswRestrictedProduct ? eswHelperHL.isReturnProhibited(productItem.productId, selectedCountryLocalizeObj.countryCode) : false;
            productItem.c_eswReturnProhibitedMsg = this.getContentAsset('esw-display-return-prohibited-message');
            docModifiedLineItems.add(productItem);
        }
        return { docModifiedLineItems: docModifiedLineItems, isOrderableBasket: isOrderableBasket };
    },
    /*
     * applies rounding method as per the rounding model.
     */
    applyRoundingMethod: function (price, model, roundingModel, isFractionalPart) {
        let roundingMethod = model.split(/(\d+)/)[0];
        let roundedPrice;
        if (roundingMethod.equalsIgnoreCase('none')) {
            if (isFractionalPart) {
                return (price / 100) % 1;
            }
            return price;
        }
        let roundingTarget = model.split(/(\d+)/)[1];
        let rTLength = roundingTarget.length;

        if (isFractionalPart) {
            // Truncate or make roundingTarget to only two digits for fractional part.
            roundingTarget = rTLength === 1 ? roundingTarget + '0' : roundingTarget.substring(0, 2);
            rTLength = roundingTarget.length;
        }

        if (roundingMethod.equalsIgnoreCase('fixed')) {
            let otherPart = price % Math.pow(10, rTLength);
            let priceWithoutOtherPart = price - otherPart;

            // Logic for fixed rounding method.
            if (roundingModel.direction.equalsIgnoreCase('up')) {
                roundedPrice = (roundingTarget < otherPart ? priceWithoutOtherPart + 1 * Math.pow(10, rTLength) : priceWithoutOtherPart) + Number(roundingTarget);
            } else if (roundingModel.direction.equalsIgnoreCase('down')) {
                roundedPrice = (roundingTarget > otherPart ? priceWithoutOtherPart - 1 * Math.pow(10, rTLength) : priceWithoutOtherPart) + Number(roundingTarget);
                roundedPrice = roundedPrice < 0 && !isFractionalPart ? price : roundedPrice;
            } else if (roundingModel.direction.equalsIgnoreCase('nearest')) {
                let roundedUp = (roundingTarget < otherPart ? priceWithoutOtherPart + 1 * Math.pow(10, rTLength) : priceWithoutOtherPart) + Number(roundingTarget);
                let roundedDown = (roundingTarget > otherPart ? priceWithoutOtherPart - 1 * Math.pow(10, rTLength) : priceWithoutOtherPart) + Number(roundingTarget);
                roundedDown = roundedDown < 0 && !isFractionalPart ? price : roundedDown;
                roundedPrice = Math.abs(roundedUp - price) >= Math.abs(price - roundedDown) ? roundedDown : roundedUp;
            }
        } else {
            // Logic for multiple rounding method.
            // eslint-disable-next-line no-lonely-if
            if (roundingModel.direction.equalsIgnoreCase('up')) {
                roundedPrice = Math.ceil(price / roundingTarget) * roundingTarget;
            } else if (roundingModel.direction.equalsIgnoreCase('down')) {
                roundedPrice = Math.floor(price / roundingTarget) * roundingTarget;
            } else if (roundingModel.direction.equalsIgnoreCase('nearest')) {
                // eslint-disable-next-line no-unused-expressions, no-sequences
                roundedUp = Math.ceil(price / roundingTarget) * roundingTarget,
                    roundedDown = Math.floor(price / roundingTarget) * roundingTarget,
                    roundedPrice = Math.abs(roundedUp - price) >= Math.abs(price - roundedDown) ? roundedDown : roundedUp;
            }
        }
        if (isFractionalPart) {
            return roundedPrice / Math.pow(10, rTLength);
        }
        return roundedPrice;
    },
    /*
     * return rounding price from modal
     */
    getRoundPrice: function (roundingModel) {
        try {
            return roundingModel && roundingModel.split(/(\d+)/)[0].equalsIgnoreCase('multiple') ? roundingModel.split(/(\d+)/)[1] : null;
        } catch (error) {
            return null;
        }
    },
    /*
     * applies rounding model received from price feed.
     */
    applyRoundingModel: function (price, roundingModel) {
        try {
            if (!roundingModel) {
                // eslint-disable-next-line no-param-reassign
                roundingModel = !empty(session.privacy.rounding) ? JSON.parse(session.privacy.rounding) : false;
            }
            if (!roundingModel || empty(roundingModel) || price === 0) {
                return price;
            }
            if (roundingModel && roundingModel.direction.equalsIgnoreCase('None')) {
                return price;
            }

            if (!empty(roundingModel)) {
                let roundedWholeNumber = 0,
                    // eslint-disable-next-line no-unused-vars
                    roundedfractionalPart = 0,
                    roundedPrice = 0,
                    roundingTarget;
                // eslint-disable-next-line no-param-reassign
                price = price.toFixed(2);

                let wholeNumber = parseInt(price, 10);
                let model = roundingModel.model.split('.')[0];

                let fractionalPart = Math.round((price % 1) * 100);
                let fractionalModel = roundingModel.model.split('.')[1];

                roundingTarget = this.getRoundPrice(fractionalModel);
                // Check if the roundingTarget is 0
                if (!empty(roundingTarget) && Number(roundingTarget) === 0) {
                    // If it is, the result is already 0, no rounding needed just setting the fractional part to 0.
                    roundedFractionalPart = 0;
                } else {
                    // For non-zero roundingTarget, use the original expression
                    // First, Apply rounding on the fractional part.
                    roundedFractionalPart = this.applyRoundingMethod(fractionalPart, fractionalModel, roundingModel, true);
                }

                // Update the whole number based on the fractional part rounding.
                wholeNumber = parseInt(wholeNumber + roundedFractionalPart, 10);
                roundedFractionalPart = (wholeNumber + roundedFractionalPart) % 1;
                roundingTarget = this.getRoundPrice(model);

                // Check if the roundingTarget is 0
                if (!empty(roundingTarget) && Number(roundingTarget) === 0) {
                    // If it is, the result is already 0, no rounding needed.
                    roundedWholeNumber = wholeNumber;
                } else {
                    // For non-zero roundingTarget, use the original expression
                    // then, Apply rounding on the whole number.
                    roundedWholeNumber = this.applyRoundingMethod(wholeNumber, model, roundingModel, false);
                }

                roundedPrice = roundedWholeNumber + roundedFractionalPart;

                return roundingModel.currencyExponent === 0 ? parseInt(roundedPrice, 10) : roundedPrice.toFixed(roundingModel.currencyExponent);
            }
        } catch (e) {
            logger.error('Error applying rounding {0} {1}', e.message, e.stack);
            return price;
        }
        return price;
    },
    /*
     * This function is used to get total of cart or productlineitems based on input
     */
    getSubtotalObject: function (cart, isCart, listPrice, unitPrice, localizeObj, conversionPrefs) {
        let eswCalculationHelper = require('*/cartridge/scripts/helper/eswCalculationHelper').getEswCalculationHelper;
        return eswCalculationHelper.getSubtotalObject(cart, isCart, listPrice, unitPrice, localizeObj, conversionPrefs);
    },

    /*
     * This function is used to get shipping discount if it exist
     */
    getShippingDiscount: function (cart) {
        let totalDiscount = 0;
        let that = this;
        let freeDiscountFlag = false;
        if (cart != null) {
            cart.defaultShipment.shippingPriceAdjustments.toArray().forEach(function (adjustment) {
                totalDiscount += (!that.isShippingCostConversionEnabled()) ? adjustment.price : that.getMoneyObject(adjustment.price, true, false, true).value;
                if (adjustment.appliedDiscount.type === 'FREE') {
                    freeDiscountFlag = true;
                }
            });
        }
        if (freeDiscountFlag) {
            totalDiscount = this.getMoneyObject(cart.defaultShipment.shippingTotalPrice, true, false, false).value;
        }
        if (totalDiscount < 0) {
            totalDiscount *= -1;
        }
        let shopperCurrency;
        if (empty(request.httpCookies['esw.currency'])) {
            shopperCurrency = this.applyDefaultCurrencyForCountry();
        }
        return new dw.value.Money(totalDiscount, (!empty(shopperCurrency) ? shopperCurrency : request.httpCookies['esw.currency'].value));
    },
    /**
     * This function is used to get order discount if it exist
     * @param {dw.order.Basket} cart - DW Basket object
     * @param {dw.order.Basket} localizeCountryObj - localizeCountryObj
     * @returns {dw.value.Money} - DW Money object
     */
    getOrderDiscount: function (cart, localizeCountryObj) {
        let orderLevelProratedDiscount = 0;
        let siteId = Site.getID();
        try {
            if (!empty(localizeCountryObj) && 'localizeCountryObj' in localizeCountryObj) {
                localizeCountryObj = localizeCountryObj.localizeCountryObj;
            }
            let Money = require('dw/value/Money');
            let that = this;
            if (siteId === Constants.SITE_GENESIS_SITE_ID) {
                that.removeThresholdPromo(cart);
            }
            orderLevelProratedDiscount = that.getOrderProratedDiscount(cart, true);
            let shopperCurrency;
            if (empty(request.httpCookies['esw.currency'])) {
                shopperCurrency = this.applyDefaultCurrencyForCountry();
            }
            // eslint-disable-next-line no-nested-ternary
            return new Money(orderLevelProratedDiscount, !empty(localizeCountryObj) && !empty(localizeCountryObj.currencyCode) ? localizeCountryObj.currencyCode : (!empty(shopperCurrency) ? shopperCurrency : request.httpCookies['esw.currency'].value));
        } catch (e) {
            logger.error('Error while calculating order discount: {0} {1}', e.message, e.stack);
            return null;
        }
    },
    /**
    * This function is used to get order discount if it exist
    * @param {Object} order - Order API object
    * @param {Object} localizeObj - local country currency preference
    * @param {Object} conversionPrefs - the conversion preferences which contains selected fxRate, countryAdjustments and roundingRule
    * @returns {Object} order discount
    */
    getOrderDiscountHL: function (order, localizeObj, conversionPrefs) {
        try {
            let eswHelper = this,
                discount;
            localizeObj.selectedFxRate = conversionPrefs.selectedFxRate[0];
            localizeObj.selectedCountryAdjustments = conversionPrefs.selectedCountryAdjustments[0];
            discount = eswHelper.getOrderDiscount(order, localizeObj);
            let convertedDiscount = eswHelper.getMoneyObject(discount, false, false, false,{
                selectedCountry: localizeObj.localizeCountryObj.countryCode,
                currencyCode: localizeObj.localizeCountryObj.currencyCode,
                selectedFxRate: conversionPrefs.selectedFxRate[0],
                selectedCountryAdjustments: conversionPrefs.selectedCountryAdjustments[0],
                selectedRoundingRule: !empty(conversionPrefs.selectedRoundingRule) ? conversionPrefs.selectedRoundingRule[0] : null
            }
            , null);
            return !empty(convertedDiscount) && convertedDiscount !== null ? convertedDiscount : 0;
        } catch (error) {
            return (typeof convertedDiscount !== 'undefined' && !empty(convertedDiscount) && convertedDiscount !== null)
                ? convertedDiscount
                : 0;
        }

    },
    /**
     * This function is used to get Order Prorated Discount
     * @param {dw.order.Basket} cart - DW Basket object
     * @param {string} applyRounding - boolean
     * @returns {number} - orderLevelProratedDiscount
     */
    getOrderProratedDiscount: function (cart, applyRounding) {
        let orderLevelProratedDiscount = 0;
        let discountValue = 0;
        let discount;
        let allPriceAdjustmentIter = cart.priceAdjustments.iterator();
        while (allPriceAdjustmentIter.hasNext()) {
            let eachPriceAdjustment = allPriceAdjustmentIter.next();
            if (eachPriceAdjustment.priceValue) {
                if (!empty(applyRounding) && applyRounding) {
                    discount = this.getMoneyObject((eachPriceAdjustment.priceValue), false, false, true, null, true);
                } else {
                    discount = this.getMoneyObject((eachPriceAdjustment.priceValue), false, false, true);
                }

                if ('custom' in eachPriceAdjustment && eachPriceAdjustment.custom.thresholdDiscountType === 'order' && eachPriceAdjustment.promotionID === 'orderthresholdPromo') {
                    // Used the original price instead of the converted price for threshold promotions
                    orderLevelProratedDiscount += eachPriceAdjustment.price.value;
                } else if ((eachPriceAdjustment.promotion && eachPriceAdjustment.promotion.promotionClass === dw.campaign.Promotion.PROMOTION_CLASS_ORDER) || eachPriceAdjustment.custom.thresholdDiscountType === 'order') {
                    discountValue = !empty(discount) ? discount.value : 0;
                    orderLevelProratedDiscount += discountValue;
                }
            }
        }
        if (orderLevelProratedDiscount < 0) {
            orderLevelProratedDiscount *= -1;
        }
        return orderLevelProratedDiscount;
    },
    /*
     * This function is used to get Order total excluding order level discount
     */
    getFinalOrderTotalsObject: function () {
        try {
            let BasketMgr = require('dw/order/BasketMgr');
            let Money = require('dw/value/Money');
            let shopperCurrency;
            if (empty(request.httpCookies['esw.currency'])) {
                shopperCurrency = this.applyDefaultCurrencyForCountry();
            }
            return new Money(this.getSubtotalObject(BasketMgr.currentBasket, true).value - (this.getOrderDiscount(BasketMgr.currentBasket).value), (!empty(shopperCurrency) ? shopperCurrency : request.httpCookies['esw.currency'].value));
        } catch (e) {
            logger.error('Error while calculating order total: {0} {1}', e.message, e.stack);
            return null;
        }
    },
    /*
     * Function to remove a leading dot from the cookie domain as per updated Salesforce policy
     * @param {string} str - Domain string to normalize
     * @returns {string} Normalized domain string without a leading dot
     */
    refactorDomainString: function (str) {
        if (typeof str !== 'string' || !str) {
            return str;
        }
        return str.replace(/^\./, "");
    },
    /*
     * Function that can be used to create cookies
     */
    createCookie: function (name, value, path, maxAge, domain) {
        let newCookie = new Cookie(name, value);
        newCookie.setPath(path);
        if (domain) {
            newCookie.setDomain(this.refactorDomainString(domain));
        }
        if (maxAge) {
            let maxAgeSeconds = (maxAge === 'expired') ? 0 : maxAge;
            newCookie.setMaxAge(maxAgeSeconds);
        }
        response.addHttpCookie(newCookie);
        // add cookie is header for SCAPI support as response.addHttpCookie does not work in SCAPI
        if (request.isSCAPI()) {
            response.setHttpHeader('c_' + name.replace('esw.', 'eswdot'), value);
        }
        return newCookie;
    },
    /**
     * Function to update cookie value
     * @param {*} changeCookie
     * @param {*} value
     */
    updateCookieValue: function (changeCookie, value) {
        changeCookie.setValue(value);
        changeCookie.setPath('/');
        response.addHttpCookie(changeCookie);
        // add cookie is header for SCAPI support as response.addHttpCookie does not work in SCAPI
        if (request.isSCAPI()) {
            response.setHttpHeader('c_' + changeCookie.name.replace('esw.', 'eswdot'), value);
        }
    },
    /*
     * Function to check whether selected country is ESW Allowed Country
     */
    checkIsEswAllowedCountry: function (selectedCountry) {
        let foundCountryCO = this.getCustomObjectDetails('ESW_COUNTRIES', selectedCountry),
            isAllowed = false;
        if (foundCountryCO) {
            isAllowed = foundCountryCO.getCustom().isSupportedByESW;
        }
        return isAllowed;
    },
    /*
     * Function that is used to set the pricebook and update session currency
     * Supports (currencyCode) and (req, currencyCode).
     */
    setBaseCurrencyPriceBook: function (currencyCode) {
        currencyCode = arguments.length === 2 ? arguments[1] : currencyCode;
        try {
            let Cart = require('*/cartridge/scripts/models/CartModel'),
                currency = Currency.getCurrency(currencyCode);
            Transaction.wrap(function () {
                session.setCurrency(currency);
                let currentCart = Cart.get();
                if (currentCart) {
                    currentCart.updateCurrency();
                    currentCart.calculate();
                }
            });
        } catch (e) {
            let BasketMgr = require('dw/order/BasketMgr');
            let HookMgr = require('dw/system/HookMgr');
            let currentBasket = BasketMgr.getCurrentOrNewBasket();
            let currency = Currency.getCurrency(currencyCode);
            Transaction.wrap(function () {
                if (!empty(currency)) {
                    session.setCurrency(currency);
                }
                // if (!empty(currentBasket.productLineItems)) {
                currentBasket.updateCurrency();
                HookMgr.callHook('dw.order.calculate', 'calculate', currentBasket);
                //  }
            });
        }
    },
    /*
     * Get Name of country according to locale in countries.json
     */
    shortenName: function (name) {
        if (name.length > 15) {
            return name.slice(0, 12) + '...';
        }
        return name;
    },
    /*
     * This function is used to get country name
     */
    getCountryName: function (countryCode) {
        let foundCountryCO = this.getCustomObjectDetails('ESW_COUNTRIES', countryCode),
            countryName = '';
        if (foundCountryCO) {
            countryName = foundCountryCO.getCustom().name;
        }
        return countryName;
    },
    /*
     * Function to calculate amount when country is override country
     */
    applyOverridePrice: function (billingAmount, selectedCountry, isFixedPriceCountry) {
        try {
            let overrridePricebooks = this.getOverridePriceBooks(selectedCountry);

            if (empty(overrridePricebooks)) {
                return billingAmount;
            }
            let baseCurrency = this.getBaseCurrencyPreference(),
                priceBookCurrency = this.getPriceBookCurrency(overrridePricebooks[0]);

            if (priceBookCurrency && priceBookCurrency !== baseCurrency && !isFixedPriceCountry) {
                let fxRates = this.getPricingAdvisorData().fxRates;
                let selectedFxRate = [];

                if (!empty(fxRates)) {
                    selectedFxRate = fxRates.filter(function (rates) {
                        return rates.toShopperCurrencyIso === priceBookCurrency && rates.fromRetailerCurrencyIso === baseCurrency;
                    });
                }
                if (empty(fxRates) || empty(selectedFxRate)) {
                    let currencyFxRate = {
                        fromRetailerCurrencyIso: baseCurrency,
                        rate: '1',
                        toShopperCurrencyIso: session.getCurrency().currencyCode
                    };
                    selectedFxRate.push(currencyFxRate);
                }
                // eslint-disable-next-line no-param-reassign
                billingAmount /= selectedFxRate[0].rate;
            }
            return Number(billingAmount);
        } catch (e) {
            logger.error('Error while applying override price Error: {0} {1}', e.message, e.stack);
        }
        return Number(billingAmount);
    },
    /*
     * Function to apply adjustments to price
     */
    applyAdjustment: function (billingAmount, country) {
        let countryAdjustment = JSON.parse(this.getCountryAdjustments()),
            selectedCountryAdjustment = countryAdjustment.filter(function (adjustment) {
                return adjustment.countryIso === country;
            });

        // eslint-disable-next-line no-param-reassign
        billingAmount += (selectedCountryAdjustment[0].retailerAdjustments.percentage * billingAmount);
        return Number(billingAmount);
    },
    /*
     * Function to set all applicable price books
     */
    setAllAvailablePriceBooks: function () {
        let PriceBookMgr = require('dw/catalog/PriceBookMgr'),
            allPriceBooks = PriceBookMgr.getSitePriceBooks();
        PriceBookMgr.setApplicablePriceBooks(allPriceBooks.toArray());
    },
    /*
     * Function to set cookies for customer data
     */
    setCustomerCookies: function () {
        let eswHelper = this;
        if (request.httpCookies['esw.sessionid'] == null) {
            eswHelper.createCookie('esw.sessionid', customer.ID, '/');
        } else {
            eswHelper.updateCookieValue(request.httpCookies['esw.sessionid'], customer.ID);
        }
        let isInternational = this.checkIsEswAllowedCountry(eswHelper.getAvailableCountry());
        if (request.httpCookies['esw.InternationalUser'] == null) {
            eswHelper.createCookie('esw.InternationalUser', isInternational, '/');
        } else {
            eswHelper.updateCookieValue(request.httpCookies['esw.InternationalUser'], isInternational);
        }
    },
    /*
     * Function to check shipping service type
     */
    getShippingServiceType: function (cart) {
        let ShippingMgr = require('dw/order/ShippingMgr');
        let countryFound,
            country = this.getAvailableCountry(),
            shippingOverrides = this.getOverrideShipping();
        if (shippingOverrides.length > 0) {
            countryFound = JSON.parse(shippingOverrides).filter(function (item) {
                let itemCountry;
                if (item.countryCode === country) {
                    itemCountry = item;
                }
                return itemCountry;
            });
        }
        if (!empty(countryFound) && countryFound[0] != null) {
            let shippingMethodIDsOfCountry = countryFound[0].shippingMethod.ID;
            if (shippingMethodIDsOfCountry.length > 0) {
                let applicableShippingMethodsOnCart = ShippingMgr.getShipmentShippingModel(cart.shipments[0]).applicableShippingMethods.toArray();
                let shippingservice = applicableShippingMethodsOnCart.filter(function (ship) {
                    let shippingMethod;
                    if (shippingMethodIDsOfCountry[0] === ship.ID) {
                        shippingMethod = ship;
                    }
                    return shippingMethod;
                });
                if (shippingservice[0] != null && shippingservice[0].displayName === 'POST') {
                    return 'POST';
                }
            }
        }
        return 'EXP2';
    },
    applyShippingOverrideMethod: function (currentBasket) {
        let basketCalculationHelpers = require('*/cartridge/scripts/helpers/basketCalculationHelpers'),
            eswServiceHelper = require('*/cartridge/scripts/helper/serviceHelper'),
            eswHelper = require('*/cartridge/scripts/helper/eswCoreHelper').getEswHelper;
        Transaction.wrap(function () {
            if (eswHelper.getShippingServiceType(currentBasket) === 'POST') {
                eswServiceHelper.applyShippingMethod(currentBasket, 'POST', eswHelper.getAvailableCountry(), true);
            } else {
                eswServiceHelper.applyShippingMethod(currentBasket, 'EXP2', eswHelper.getAvailableCountry(), true);
            }
            basketCalculationHelpers.calculateTotals(currentBasket);
        });
    },
    /*
     * Function to set url locale
     */
    getRedirectUrl: function (url, selectedLocale) {
        let locale = !empty(request.httpCookies['esw.LanguageIsoCode']) ? request.httpCookies['esw.LanguageIsoCode'].value : this.getAllowedLanguages()[0].value;
        if (selectedLocale && !empty(selectedLocale)) {
            locale = selectedLocale;
        }
        let pipeline = url.split('/');

        let node = pipeline[pipeline.length - 1].split('?');
        let redirect = URLUtils.url(new dw.web.URLAction(node[0], Site.getCurrent().ID, locale)).toString();
        return (node.length > 1) ? redirect + '?' + node[1] : redirect;
    },
    /*
     * Function to check whether a redirecturl is set
     */
    checkRedirect: function () {
        let locale = !empty(request.httpCookies['esw.LanguageIsoCode']) ? request.httpCookies['esw.LanguageIsoCode'].value : this.getAllowedLanguages()[0].value;

        if (request.getLocale() !== locale) {
            return this.getCurrent(locale);
        }
        return null;
    },
    /*
     * Function that returns the previous clickStream pipeline
     */
    getCurrent: function (locale) {
        let URLAction = require('dw/web/URLAction');
        let URLParameter = require('dw/web/URLParameter');

        let currentAction = session.clickStream.last.pipelineName;
        let siteId = Site.getID();
        if (!locale) {
            // eslint-disable-next-line no-param-reassign
            locale = 'default';
        }
        let urlAction = new URLAction(currentAction, siteId, locale);
        let args = [urlAction];
        let parameterMap = request.httpParameterMap;

        // eslint-disable-next-line no-restricted-syntax
        for (let p in parameterMap) {
            // eslint-disable-next-line no-prototype-builtins
            if (parameterMap.hasOwnProperty(p)) {
                if (p === 'lang') {
                    // eslint-disable-next-line no-continue
                    continue;
                }
                args.push(new URLParameter(p, parameterMap[p]));
            }
        }

        return request.httpProtocol + '://' +
            request.httpHost +
            URLUtils.url.apply(null, args);
    },
    /*
     * Function to log information
     */
    eswInfoLogger: function (type, params) {
        let log = dw.system.Logger.getLogger('EShopWorldInfo', 'EswInfoLog');
        log.info(type + ':' + params);
    },
    /*
     * Function to encode base authentication user and password
     */
    encodeBasicAuth: function () {
        let user;
        let password;
        try {
            user = this.getBasicAuthUser();
            password = this.getBasicAuthPassword();
        } catch (error) {
            return null;
        }
        if (empty(user) || empty(password) || !String(user).trim() || !String(password).trim()) {
            return null;
        }
        return require('dw/util/StringUtils').encodeBase64(user + ':' + password);
    },
    getUnitPriceCost: function (lineItem) {
        let shopperCurrency;
        if (empty(request.httpCookies['esw.currency'])) {
            shopperCurrency = this.applyDefaultCurrencyForCountry();
        }
        return new dw.value.Money((this.getSubtotalObject(lineItem, false).value / lineItem.quantity.value), (!empty(shopperCurrency) ? shopperCurrency : request.httpCookies['esw.currency'].value));
    },
    /**
     * Check if it is esw supported country or not,
     * @return {boolean} - true/ false
     */
    isESWSupportedCountry: function () {
        if (this.checkIsEswAllowedCountry(this.getAvailableCountry())) {
            return true;
        }
        return false;
    },
    /**
     * Returns current esw currency code,
     * stored in esw currency cookie
     * @return {string} - Currency code
     */
    getCurrentEswCurrencyCode: function () {
        let shopperCurrency;
        if (empty(request.httpCookies['esw.currency'])) {
            shopperCurrency = this.applyDefaultCurrencyForCountry();
        }
        return !empty(shopperCurrency) ? shopperCurrency : request.httpCookies['esw.currency'].value;
    },
    /**
     * Merges properties from source object to target object
     * @param {Object} target object
     * @param {Object} source object
     * @returns {Object} target object
     */
    extendObject: function (target, source) {
        Object.keys(source).forEach(function (prop) {
            // eslint-disable-next-line no-param-reassign
            target[prop] = source[prop];
        });
        return target;
    },
    /**
     * Check if selected country's override shipping cost conversion enable or not
     * @return {boolean} - true/ false
     */
    isShippingCostConversionEnabled: function () {
        let shippingOverrides = this.getOverrideShipping(),
            countryCode = this.getAvailableCountry(),
            isOverrideCountry;

        if (shippingOverrides.length > 0) {
            isOverrideCountry = JSON.parse(shippingOverrides).filter(function (item) {
                return (item.countryCode === countryCode && 'disableConversion' in item && item.disableConversion === 'true');
            });
            if (!empty(isOverrideCountry)) {
                return false;
            }
        }
        return true;
    },
    /**
     * Check if shipping discount based on coupons or not
     * @param {Object} cart object
     * @param {string} currentMethodID - current shipping method id
     * @return {boolean} - true/ false
     */
    isDeliveryDiscountBasedOnCoupon: function (cart, currentMethodID) {
        let PromotionMgr = require('dw/campaign/PromotionMgr');
        let collections = require('*/cartridge/scripts/util/collections');
        let shippingPriceAdjustmentIter = cart.defaultShipment.shippingPriceAdjustments.iterator(),
            isBasedOnCoupon = false,
            couponPriceAdjustmentIter = !empty(cart.couponLineItems) ? cart.couponLineItems.iterator() : null;
        while (shippingPriceAdjustmentIter.hasNext()) {
            let shippingPriceAdjustment = shippingPriceAdjustmentIter.next();
            if (shippingPriceAdjustment.basedOnCoupon && cart.shipments[0].shippingMethodID === currentMethodID) {
                isBasedOnCoupon = true;
            } else if (!shippingPriceAdjustment.basedOnCoupon && shippingPriceAdjustment.basedOnCampaign && shippingPriceAdjustment.campaign.customerGroups.length > 0) {
                isBasedOnCoupon = true;
            }
        }
        if (!isBasedOnCoupon) {
            collections.forEach(cart.getPriceAdjustments(), function (orderPriceAdjustment) {
                if (orderPriceAdjustment.basedOnCoupon && orderPriceAdjustment.basedOnCampaign && (orderPriceAdjustment.promotion.enabled === true || orderPriceAdjustment.campaign.enabled === true)) {
                    isBasedOnCoupon = true;
                } else if (!orderPriceAdjustment.basedOnCoupon && orderPriceAdjustment.basedOnCampaign && orderPriceAdjustment.campaign.customerGroups.length > 0) {
                    isBasedOnCoupon = true;
                }
            });
            if (!isBasedOnCoupon) {
                collections.forEach(cart.getAllProductLineItems(), function (productLineItem) {
                    collections.forEach(productLineItem.getPriceAdjustments(), function (priceAdjustment) {
                        if (priceAdjustment.basedOnCoupon && priceAdjustment.basedOnCampaign && (priceAdjustment.promotion.enabled === true || priceAdjustment.campaign.enabled === true)) {
                            isBasedOnCoupon = true;
                        } else if (!priceAdjustment.basedOnCoupon && priceAdjustment.basedOnCampaign && priceAdjustment.campaign.customerGroups.length > 0) {
                            isBasedOnCoupon = true;
                        }
                    });
                });
            }
        }
        if (!isBasedOnCoupon && !empty(couponPriceAdjustmentIter)) {
            PromotionMgr.applyDiscounts(cart);
            while (couponPriceAdjustmentIter.hasNext()) {
                let couponPriceAdjustment = couponPriceAdjustmentIter.next();
                if (!couponPriceAdjustment.priceAdjustments.empty && couponPriceAdjustment.priceAdjustments.length < 1) {
                    isBasedOnCoupon = true;
                }
            }
        }
        return isBasedOnCoupon;
    },
    /** Checks if a basket has no promotions applied, and if so, removes any coupons.
    * @param {dw.order.Basket} basket The basket to check and potentially remove coupons from
    */
    removeCouponsIfNoPromotions: function (basket) {
        let shippingPriceAdjustmens = basket.getAllShippingPriceAdjustments();
        if (shippingPriceAdjustmens.empty) {
            let couponLineItems = basket.getCouponLineItems();
            for (let i = 0; i < couponLineItems.length; i++) {
                let couponLineItem = couponLineItems[i];
                if (couponLineItem.priceAdjustments.length < 1 && couponLineItem.promotion && couponLineItem.promotion.promotionClass === dw.campaign.Promotion.PROMOTION_CLASS_SHIPPING) {
                    basket.removeCouponLineItem(couponLineItem);
                }
            }
        }
    },
    /**
     * Get custom object details using ID & Key
     * @param {string} customObjId - custom object id
     * @param {string} customObjKey - custom object Key
     * @return {Object} - matching object
     */
    getCustomObjectDetails: function (customObjId, customObjKey) {
        let CustomObjectMgr = require('dw/object/CustomObjectMgr'),
            co = CustomObjectMgr.getCustomObject(customObjId, customObjKey);
        return co;
    },
    /**
     * Query all custom objects using ID & Params
     * @param {string} customObjId - custom object id
     * @param {string} queryParams - Query Parameters
     * @param {string} sortingRule - Sorting Rule
     * @return {Object} - matching objects
     */
    queryAllCustomObjects: function (customObjId, queryParams, sortingRule) {
        let CustomObjectMgr = require('dw/object/CustomObjectMgr');
        let customObjects = CustomObjectMgr.queryCustomObjects(customObjId, queryParams, sortingRule);
        return customObjects;
    },
    /**
     * Remove Threshold Promotion
     * @param {Object} currentBasket - Basket
     */
    removeThresholdPromo: function (currentBasket) {
        try {
            let collections = require('*/cartridge/scripts/util/collections');
            let shippingLineItemIter = currentBasket.getDefaultShipment().getShippingLineItems().iterator();
            let shippingLineItem = !empty(shippingLineItemIter) ? shippingLineItemIter.next() : null;
            if (shippingLineItem && shippingLineItem.shippingPriceAdjustments) {
                collections.forEach(shippingLineItem.shippingPriceAdjustments, function (lineItemAdjustment) {
                    if (lineItemAdjustment.promotion && lineItemAdjustment.promotion.custom.eswLocalizedThresholdEnabled) {
                        shippingLineItem.removeShippingPriceAdjustment(lineItemAdjustment);
                    }
                });
            }
            let basketPriceAdjustments = currentBasket.getPriceAdjustments();
            if (!empty(basketPriceAdjustments)) {
                let adjustmentsIterator = basketPriceAdjustments.iterator();
                let eachPriceAdjustment;
                while (adjustmentsIterator.hasNext()) {
                    eachPriceAdjustment = adjustmentsIterator.next();
                    if (eachPriceAdjustment.promotion && eachPriceAdjustment.promotion.custom.eswLocalizedThresholdEnabled) {
                        currentBasket.removePriceAdjustment(eachPriceAdjustment);
                    }
                }
            }
            if (currentBasket.defaultShipment && currentBasket.defaultShipment.adjustedShippingTotalPrice.value === 0.1) {
                const PromotionMgr = require('dw/campaign/PromotionMgr');
                if (!empty(currentBasket.defaultShipment)) {
                    shippingLineItemIter = currentBasket.defaultShipment.getShippingLineItems().iterator();
                } else {
                    shippingLineItemIter = currentBasket.object.defaultShipment.getShippingLineItems().iterator();
                }
                shippingLineItem = !empty(shippingLineItemIter) ? shippingLineItemIter.next() : null;
                if (shippingLineItem) {
                    collections.forEach(shippingLineItem.shippingPriceAdjustments, function (lineItemAdjustment) {
                        if (lineItemAdjustment.promotionID === 'thresholdPromo') {
                            shippingLineItem.removeShippingPriceAdjustment(lineItemAdjustment);
                        }
                    });
                }
                let shippingPrice = !empty(currentBasket.defaultShipment) ? currentBasket.defaultShipment.adjustedShippingTotalPrice : currentBasket.object.defaultShipment.adjustedShippingTotalPrice;
                // eslint-disable-next-line new-cap
                let newPriceAdjustment = shippingLineItem.createShippingPriceAdjustment('thresholdPromo', dw.campaign.AmountDiscount(shippingPrice.value));
                newPriceAdjustment.custom.thresholdDiscountType = 'free';
                PromotionMgr.applyDiscounts(currentBasket);
                this.removeThresholdPromo(currentBasket);
            }
        } catch (error) {
            logger.error('Error while removing threshold promo {0} {1}', error.message, error.stack);
        }
    },
    /**
     * Check if promotion's threshold check is enabled
     * @param {Object} promotion - promotion
     * @return {boolean} - true/ false
     */
    isThresholdEnabled: function (promotion) {
        if (!empty(promotion) && promotion.custom.eswLocalizedThresholdEnabled) {
            return true;
        }
        return false;
    },
    /**
     * Get promotion's discount type
     * @param {Object} promotion - promotion
     * @return {string} - discount type
     */
    getDiscountType: function (promotion) {
        return promotion.custom.eswPromotionDiscountType;
    },
    /**
    * Get promotion's threshold amount
    * @param {string} orderTotal - orderTotal
    * @param {Object} promotion - promotion
    * @return {string} - discount type
    */
    getPromoThresholdAmount: function (orderTotal, promotion) {
        let discount = '0.1',
            maxTotalThreshold = 0;
        try {
            let thresholds = promotion.custom.eswMinThresholdAmount[0].split(',');
            for (let i = 0; i < thresholds.length; i++) {
                let thresholdAmount = thresholds[i].split(':');
                if (orderTotal >= Number(thresholdAmount[0]) && Number(thresholdAmount[0]) > Number(maxTotalThreshold)) {
                    maxTotalThreshold = Number(thresholdAmount[0]);
                    discount = thresholdAmount[1];
                }
            }
            return discount;
        } catch (e) {
            logger.error('Get promotions threshold amount: {0} {1}', e.message, e.stack);
            return null;
        }
    },
    /** Adjusts price of discounts based on threshold promotions
     * @param {Object} currentBasket - Basket
     */
    adjustThresholdDiscounts: function (currentBasket) {
        let discountType,
            Discount,
            percentangeDiscountValue,
            orderPriceAdjustment;
        let allLineItemIter;
        let shippingLineItem;
        let shippingLineItemIter;
        let countryCode = null;
        let allShippingPriceAdjustmentsIter = currentBasket.getAllShippingPriceAdjustments().iterator();
        let cartTotals = this.getSubtotalObject(currentBasket, true);
        let collections = require('*/cartridge/scripts/util/collections');
        let fxRate = 1;
        try {
            if (!empty(JSON.parse(session.privacy.fxRate))) {
                let country = this.getAvailableCountry();
                if (!this.getSelectedCountryDetail(country).isFixedPriceModel) {
                    fxRate = JSON.parse(session.privacy.fxRate).rate;
                }
            } else {
                // Fix for headless architect
                countryCode = request.httpParameters.get('country-code');
                if (!empty(countryCode)) {
                    let cDetail = this.getSelectedCountryDetail(countryCode[0]);
                    let countryFxDetail = this.getESWCurrencyFXRate(cDetail.defaultCurrencyCode, cDetail.countryCode);
                    if (countryFxDetail.length > 0) {
                        fxRate = countryFxDetail[0].rate;
                    }
                }
            }
            if (allShippingPriceAdjustmentsIter.hasNext()) {
                if (!empty(currentBasket.defaultShipment)) {
                    shippingLineItemIter = currentBasket.defaultShipment.getShippingLineItems().iterator();
                } else {
                    shippingLineItemIter = currentBasket.object.defaultShipment.getShippingLineItems().iterator();
                }
                shippingLineItem = !empty(shippingLineItemIter) ? shippingLineItemIter.next() : null;
                /* Check if threshold Promo Already exists */
                if (shippingLineItem) {
                    collections.forEach(shippingLineItem.shippingPriceAdjustments, function (lineItemAdjustment) {
                        if (lineItemAdjustment.promotionID === 'thresholdPromo') {
                            shippingLineItem.removeShippingPriceAdjustment(lineItemAdjustment);
                        }
                    });
                }
            }
            collections.forEach(currentBasket.priceAdjustments, function (eachPriceAdjustment) {
                if (eachPriceAdjustment.promotionID === 'orderthresholdPromo') {
                    currentBasket.removePriceAdjustment(eachPriceAdjustment);
                }
            });
            allLineItemIter = currentBasket.getAllLineItems().iterator();
            while (allLineItemIter.hasNext()) {
                let priceAdjustment = allLineItemIter.next();
                if (!(priceAdjustment instanceof dw.order.PriceAdjustment)) {
                    /* eslint-disable no-continue */
                    continue;
                }
                if (priceAdjustment.promotion && priceAdjustment.promotion.promotionClass === dw.campaign.Promotion.PROMOTION_CLASS_ORDER && this.isThresholdEnabled(priceAdjustment.promotion)) {
                    // skip FXrates for threshold order level discounts only
                    fxRate = 1;
                    discountType = this.getDiscountType(priceAdjustment.promotion);
                    Discount = this.getPromoThresholdAmount(cartTotals.value, priceAdjustment.promotion);
                    if (Discount === '0.1') {
                        /* eslint-disable no-continue */
                        continue;
                    }
                    /* eslint-disable eqeqeq */
                    if (discountType == 'amount_off') {
                        orderPriceAdjustment = currentBasket.createPriceAdjustment('orderthresholdPromo', new dw.campaign.AmountDiscount(Discount / fxRate));
                        orderPriceAdjustment.custom.thresholdDiscountType = 'order';
                    } else if (discountType == 'percentage_off') {
                        percentangeDiscountValue = (cartTotals / 100) * Discount;
                        orderPriceAdjustment = currentBasket.createPriceAdjustment('orderthresholdPromo', new dw.campaign.AmountDiscount(percentangeDiscountValue / fxRate));
                        orderPriceAdjustment.custom.thresholdDiscountType = 'order';
                    }
                } else if (priceAdjustment.promotion && priceAdjustment.promotion.promotionClass === dw.campaign.Promotion.PROMOTION_CLASS_SHIPPING) {
                    // skip FXrates for threshold shipping level discounts only
                    fxRate = 1;
                    if (this.isThresholdEnabled(priceAdjustment.promotion)) {
                        discountType = this.getDiscountType(priceAdjustment.promotion);
                        Discount = this.getPromoThresholdAmount(cartTotals.value, priceAdjustment.promotion);
                        if (Discount === '0.1') {
                            /* eslint-disable no-continue */
                            continue;
                        }
                        let shippingPrice = !empty(currentBasket.defaultShipment) ? currentBasket.defaultShipment.adjustedShippingTotalPrice : currentBasket.object.defaultShipment.adjustedShippingTotalPrice;
                        /* eslint-disable eqeqeq */
                        /* eslint-disable new-cap */
                        if (discountType == 'free' || Discount == '0') {
                            let newPriceAdjustment = shippingLineItem.createShippingPriceAdjustment('thresholdPromo', dw.campaign.AmountDiscount(shippingPrice.value));
                            newPriceAdjustment.custom.thresholdDiscountType = 'free';
                        } else if (discountType == 'amount_off') {
                            shippingLineItem.createShippingPriceAdjustment('thresholdPromo', dw.campaign.AmountDiscount((Discount / fxRate)));
                        } else if (discountType == 'percentage_off') {
                            let shippingRate = shippingPrice * fxRate;
                            percentangeDiscountValue = (shippingRate / 100) * Discount;
                            shippingLineItem.createShippingPriceAdjustment('thresholdPromo', dw.campaign.AmountDiscount(percentangeDiscountValue / fxRate));
                        }
                    }
                }
                currentBasket.updateTotals();
            }
        } catch (e) {
            this.eswInfoLogger('Error while adjusting threshold discounts', e.message + ' ' + e.stack);
        }
    },
    /**
    * Function used to set cookies for country, currency and local from URL.
    * @param {string} country - country code
    */
    setLocation: function (country) {
        let selectedCountry = country,
            currencyCode;
        let locale = null;
        if (selectedCountry == false && !empty(request.httpCookies['esw.location'])) {
            selectedCountry = request.httpCookies['esw.location'].value;
        }
        if (selectedCountry && this.checkIsEswAllowedCountry(selectedCountry)) {
            if (request.httpCookies['esw.currency'] == null) {
                currencyCode = this.getDefaultCurrencyForCountry(selectedCountry);
            } else {
                currencyCode = request.getHttpCookies()['esw.currency'].value;
            }
            if (empty(request.getHttpHeaders().get('x-glopal-language'))) {
                locale = !empty(request.httpCookies['esw.LanguageIsoCode']) ? request.httpCookies['esw.LanguageIsoCode'].value : this.getAllowedLanguages()[0].value;
            } else {
                // If request has glopal header then set esw.LanguageIsoCode to glopal header
                request.httpCookies['esw.LanguageIsoCode'] = request.getHttpHeaders().get('x-glopal-language');
                locale = request.httpCookies['esw.LanguageIsoCode'];
            }
            this.selectCountry(selectedCountry, currencyCode, locale, null);
        }
    },
    /**
    * Function used to set session variables for customer groups
    * @param {string} selectedCountry - country selected
    * @param {string} currency - default currency for selected country
    */
    setCustomSessionVariables: function (selectedCountry, currency) {
        let selectedCountryDetail = this.getSelectedCountryDetail(selectedCountry);
        session.custom.eswCountry = selectedCountry;
        session.custom.eswSupportsFixedPrices = selectedCountryDetail.isFixedPriceModel;
        session.custom.eswEnabled = this.getEShopWorldModuleEnabled();
        session.custom.eswOperatedCountry = selectedCountryDetail.isSupportedByESW;
        session.custom.eswCurrency = currency;
        return;
    },
    /**
     * Returns selected esw cuntry price,
     * @param {string} price - base price
     * @param {string} currency - country code
     * @return {Object} - price object
     */
    getSelectedCountryProductPrice: function (price, currency, isPromotionActive) {
        if (price) {
            return {
                value: price,
                currency: currency,
                decimalPrice: getEswHelper.getMoneyObject(price, false, null, isPromotionActive)
            };
        }
        return null;
    },
    /**
    * Function used to get request is ajax.
    * @return {boolean} - boolean
    */
    isAjaxCall: function () {
        return Object.hasOwnProperty.call(request.httpHeaders, 'x-requested-with');
    },
    isOrderPlaced: function (orderID) {
        let OrderMgr = require('dw/order/OrderMgr');
        let order = OrderMgr.getOrder(orderID);
        return !empty(order) && (order.status.value === 3 || order.status.value === 4);
    },
    isPromotionActive: function(){
        let PromotionMgr = require('dw/campaign/PromotionMgr');
        let isPromotionActive = PromotionMgr.getActiveCustomerPromotions().getPromotions().length > 0 ? true : false;
        return isPromotionActive;
    },
    /**
     * Function to rebuild basket from back to ESW checkout
     * @param {string|null} orderId - order id
     * @returns {boolean} - true/false
     */
    rebuildCartUponBackFromESW: function (orderId) {
        // eslint-disable-next-line no-param-reassign
        orderId = typeof orderId !== 'undefined' ? orderId : null;
        let eswServiceHelper = require('*/cartridge/scripts/helper/serviceHelper');
        let BasketMgr = require('dw/order/BasketMgr');
        let basketCalculationHelpers = require('*/cartridge/scripts/helpers/basketCalculationHelpers');
        let orderID = orderId || session.privacy.confirmedOrderID;
        try {
            let currentBasket = BasketMgr.getCurrentBasket();
            let eswHelper = this;
            if (eswHelper.getEShopWorldModuleEnabled() && eswHelper.isESWSupportedCountry()) {
                if (this.isOrderPlaced(orderID)) {
                    if (!empty(session.privacy.keepOrderIDForRegistration)) {
                        // Self-hosted OC with registration enabled: order is already confirmed,
                        // do not clear newly added basket items
                        return true;
                    }
                    if (!empty(currentBasket)) {
                        Transaction.wrap(function () {
                            let coupons = currentBasket.getCouponLineItems();
                            let products = currentBasket.getAllProductLineItems();
                            if (!empty(coupons)) {
                                couponsItr = coupons.iterator();
                                while (couponsItr.hasNext()) {
                                    let coupon = couponsItr.next();
                                    currentBasket.removeCouponLineItem(coupon);
                                }
                            }
                            if (!empty(products)) {
                                productsItr = products.iterator();
                                while (productsItr.hasNext()) {
                                    let product = productsItr.next();
                                    currentBasket.removeProductLineItem(product);
                                }
                            }
                        });
                    }
                    delete session.privacy.confirmedOrderID;
                    return true;
                }
                if (!currentBasket) {
                    eswHelper.rebuildCart(orderId);
                    currentBasket = BasketMgr.getCurrentBasket();
                }
                if (currentBasket) {
                    Transaction.wrap(function () {
                        if (eswHelper.getShippingServiceType(currentBasket) === 'POST') {
                            eswServiceHelper.applyShippingMethod(currentBasket, 'POST', eswHelper.getAvailableCountry(), true);
                        } else {
                            eswServiceHelper.applyShippingMethod(currentBasket, 'EXP2', eswHelper.getAvailableCountry(), true);
                        }
                        eswHelper.adjustThresholdDiscounts(currentBasket);
                        basketCalculationHelpers.calculateTotals(currentBasket);
                    });
                }
            }
            return true;
        } catch (e) {
            return false;
        }
    },
    /**
     * Map basket meta data from basket metadata preference
     * @param {dw.order.Basket} basket - dw basket object
     * @returns  {Object} - Object of basket meta data
     */
    getMappedBasketMetadata: function (basket) {
        let metadataItems = this.getBasketMetadataPreference(),
            arr = new ArrayList([]),
            registration = {},
            i = 0;
        let siteId = Site.getID();

        let eswCheckoutRegisterationEnabled = this.isCheckoutRegisterationEnabled();
        if (eswCheckoutRegisterationEnabled && !customer.authenticated) {
            registration[Constants.IS_REGISTERATION_NEEDED_NAME] = Constants.IS_REGISTERATION_NEEDED_VALUE;
            if (siteId === Constants.SITE_GENESIS_SITE_ID) {
                registration[Constants.REGISTERATION_URL_NAME] = URLUtils.https(Constants.REGISTERATION_URL_VALUE_SG).toString();
            } else {
                registration[Constants.REGISTERATION_URL_NAME] = URLUtils.https(Constants.REGISTERATION_URL_VALUE).toString();
            }
        } else {
            registration[Constants.IS_REGISTERATION_NEEDED_NAME] = false;
        }
        // eslint-disable-next-line guard-for-in, no-restricted-syntax
        for (let item in metadataItems) {
            let metadataItem = metadataItems[item];
            i = metadataItem.indexOf('|');
            // Basket level custom attribute ID
            let basketCustomAttrID = metadataItem.substring(i + 1);
            let basketAttrVal = (typeof basket.custom[basketCustomAttrID] === 'undefined') ? null : basket.custom[basketCustomAttrID];
            if (basketAttrVal !== null) {
                arr.add({
                    name: metadataItem.substring(0, i),
                    value: basketAttrVal
                });
            }
        }
        return { metaDataArray: arr.size() > 0 ? arr.toArray() : null, registration: registration };
    },
    /**
     * Map customer meta data from customer metadata preference
     * @returns {Object} - Object of customer meta data
     */
    getMappedCustomerMetadata: function () {
        let metadataItems = this.getCustomerMetadataPreference(),
            arr = new ArrayList([]),
            i = 0;
        if (customer && !empty(metadataItems) && customer.authenticated) {
            let customerProfile = customer.profile;
            // eslint-disable-next-line guard-for-in, no-restricted-syntax
            for (let item in metadataItems) {
                let metadataItem = metadataItems[item];
                i = metadataItem.indexOf('|');
                // Customer profile level custom attribute ID
                let customerCustomAttrID = metadataItem.substring(i + 1);
                let customerAttrVal = (typeof customerProfile.custom[customerCustomAttrID] === 'undefined') ? null : customerProfile.custom[customerCustomAttrID];
                if (customerAttrVal !== null) {
                    arr.add({
                        name: metadataItem.substring(0, i),
                        value: customerAttrVal
                    });
                }
            }
        }
        return arr.size() > 0 ? arr.toArray() : null;
    },
    /**
     * Convert string to json if string is valid json return the string as it is otherwise
     * @param {string} string - string to convert into json
     * @returns {Object|string} - If valid json string then json else string as it is
     */
    strToJson: function (string) {
        let result;
        try {
            result = JSON.parse(string);
        } catch (e) {
            result = string;
        }
        return result;
    },
    /**
     * check if valid json
     * @param {*} input - input string/json to check
     * @returns {boolean} - true or false
     */
    isValidJson: function (input) {
        if (typeof input === 'object' && input !== null && !(input instanceof Array)) {
            return true;
        }
        try {
            JSON.parse(input);
        } catch (e) {
            return false;
        }
        return true;
    },
    /**
     * This function is used to random password to create customer account and sent that password in reset email.
     * @return {string} - password
     */
    generateRandomPassword: function () {
        // BM password policy needs at least one of each of these
        const requiredCharSets = ['abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '0123456789', '!@#$%^&*()'];

        let password = '';
        while (password.length <= Constants.RANDOM_LENGTH - requiredCharSets.length) {
            password += Constants.RANDOM_CHARS.charAt(randomIndex(Constants.RANDOM_CHARS.length));
        }
        requiredCharSets.forEach(function (charSet) {
            let position = randomIndex(password.length + 1);
            password = password.slice(0, position) + charSet.charAt(randomIndex(charSet.length)) + password.slice(position);
        });
        return password;
    },
    // eslint-disable-next-line valid-jsdoc
    /**
     * This function is used to send an email to customer with auto generated password.
     * @param {dw.customer} registeredUser - registeredUser
     * @param {string} - password - password
     */
    sendRegisterCustomerEmail: function (registeredUser, password, siteGenesis, emailModal) {
        try {
            let Resource = require('dw/web/Resource');
            let emailHelpers = require('*/cartridge/scripts/helpers/emailHelpers');
            let passwordResetToken;
            Transaction.wrap(function () {
                passwordResetToken = registeredUser.profile.credentials.createResetPasswordToken();
            });
            if (!empty(siteGenesis) && siteGenesis) {
                passwordemail = emailModal.get('mail/resetpasswordemail', registeredUser.profile.email);
                passwordemail.setSubject(Resource.msg('email.subject.new.registration.account', 'esw', null));
                passwordemail.send({
                    ResetPasswordToken: passwordResetToken,
                    Customer: registeredUser.profile.customer,
                    password: password
                });
            } else {
                let url = URLUtils.https('Account-SetNewPassword', 'Token', passwordResetToken);
                let objectForEmail = {
                    passwordResetToken: passwordResetToken,
                    firstName: registeredUser.profile.firstName,
                    lastName: registeredUser.profile.lastName,
                    url: url,
                    password: password
                };

                let emailObj = {
                    to: registeredUser.profile.email,
                    subject: Resource.msg('email.subject.new.registration.account', 'esw', null),
                    from: Site.current.getCustomPreferenceValue('customerServiceEmail') || 'no-reply@testorganization.com',
                    type: emailHelpers.emailTypes.passwordChanged
                };

                emailHelpers.sendEmail(emailObj, 'account/password/passwordResetEmail', objectForEmail);
            }
        } catch (e) {
            logger.error('Error while sending customer email for newely created account Error: {0} {1}', e.message, e.stack);
        }
    },
    /**
         * This function is used to fetch synchID for the preorder.
         * @return {string} - syncID
         */
    getPricingSynchronizationId: function () {
        if (this.isEswEnabledSparkPricingConversion()) {
            let ltiCookie = request.httpCookies['ESW_LTI'];
            if (empty(ltiCookie) || empty(ltiCookie.value)) {
                return null;
            }
            try {
                return JSON.parse(decodeURIComponent(ltiCookie.value)).pricingSyncId || null;
            } catch (e) {
                return null;
            }
        }
        let PAData = this.getPricingAdvisorData(),
            country = request.httpCookies['esw.location'],
            countryAdjustments = PAData.countryAdjustment,
            countryData = [];
        if (!empty(country) && !empty(countryAdjustments)) {
            countryData = countryAdjustments.filter(function (countryAdjustment) {
                return countryAdjustment.deliveryCountryIso === country.value;
            });
            let countryCO = this.getCustomObjectDetails('ESW_COUNTRIES', country.value);
            if (countryData[0].syncID && !countryCO.custom.isFixedPriceModel) {
                return countryData[0].syncID;
            }
        }
        return null;
    },
    /**
     * Get Fx Rate of shopper currency
     * @param {string} shopperCurrencyIso - getting from site preference
     * @param {string} localizeCountry - shopper local country getting from site preference
     * @returns {array} returns selected fx rate
     */
    getESWCurrencyFXRate: function (shopperCurrencyIso, localizeCountry) {
        let fxRates = this.getPricingAdvisorData().fxRates;
        let baseCurrency = this.getBaseCurrencyPreference(localizeCountry);
        let selectedFxRate = [];
        if (!empty(fxRates)) {
            selectedFxRate = fxRates.filter(function (rates) {
                return rates.toShopperCurrencyIso === shopperCurrencyIso && rates.fromRetailerCurrencyIso === baseCurrency;
            });
        }
        return selectedFxRate;
    },
    /**
     * Get ESW Country Adjustments for localize country
     * @param {string} deliveryCountryIso - localize country code
     * @returns {array} returns selected country adjustment
     */
    getESWCountryAdjustments: function (deliveryCountryIso) {
        let countryAdjustment = this.getPricingAdvisorData().countryAdjustment;
        let selectedCountryAdjustment = [];
        if (!empty(countryAdjustment)) {
            selectedCountryAdjustment = countryAdjustment.filter(function (adjustment) {
                return adjustment.deliveryCountryIso === deliveryCountryIso;
            });
        }
        return selectedCountryAdjustment;
    },
    /**
     * This function is used to apply overide shipping id on scapi basket
     * @param {Object} cart object
     * @param {string} countryCode scapi country param
     * @param {string} currentMethodID - current shipping method id
     */
    applyOverrideShipping: function (cart, countryCode, currentMethodID) {
        try {
            let eswHelperHL = require('*/cartridge/scripts/helper/eswHelperHL');
            let shippingOverrides = this.getOverrideShipping(),
                customizationHelper = require('*/cartridge/scripts/helper/customizationHelper'),
                ShippingMgr = require('dw/order/ShippingMgr'),
                isOverrideCountry;
            if (shippingOverrides.length > 0) {
                isOverrideCountry = JSON.parse(shippingOverrides).filter(function (item) {
                    return item.countryCode == countryCode;
                });
            }
            if (!empty(isOverrideCountry) && isOverrideCountry[0] != null) {
                if (eswHelperHL.getShippingServiceType(cart, countryCode, isOverrideCountry) === 'POST') {
                    eswHelperHL.applyShippingMethod(cart, 'POST', countryCode, true, currentMethodID);
                } else {
                    eswHelperHL.applyShippingMethod(cart, 'EXP2', countryCode, true, currentMethodID);
                }
            } else {
                let defaultShippingMethodID = customizationHelper.getDefaultShippingMethodID(ShippingMgr.getDefaultShippingMethod().getID(), cart);
                eswHelperHL.applyShippingMethod(cart, defaultShippingMethodID, countryCode, false, currentMethodID);
            }
        } catch (error) {
            logger.error('Error while updating basket shipping {0} {1}', error.message, error.stack);
        }
    },
    /**
     * This function is used to apply overide shipping id on scapi basket
     * @param {Object} reqBody object
     * @param {string} requestType request type
     * @returns {Object} returns processes response Object
     */
    handleWebHooks: function (reqBody, requestType) {
        const eswOrderProcessHelper = require('*/cartridge/scripts/helper/eswOrderProcessHelper');
        const eswLogHelper = require('*/cartridge/scripts/helper/eswLogHelper');
        let obj = reqBody,
            responseJSON = {};
        this.eswInfoLogger('ProcessWebhook', eswLogHelper.sanitizeLogMessage(reqBody));
        if (!this.isValidEswAuthorization()) {
            response.setStatus(401);
            logger.error('ESW Process Webhooks Check Error: Basic Authentication Token did not match OR requestType not Available in request Headers');
        } else {
            try {
                if (obj && 'Request' in obj && !empty(obj.Request) && (requestType === Constants.ESW_LINE_ITEM_APPEASEMENT_SUCCEEDED_EVENT || requestType === Constants.ESW_ORDER_APPEASEMENT_SUCCEEDED_EVENT)) {
                    responseJSON = eswOrderProcessHelper.markOrderAppeasement(obj);
                } else if (obj && !empty(obj) && (requestType === Constants.ESW_RETURN_ORDER_EVENT || requestType === Constants.ESW_RETURN_ORDER_RETAILER_EVENT)) {
                    responseJSON = eswOrderProcessHelper.markOrderAsReturn(obj, requestType);
                } else if (obj && 'Request' in obj && !empty(obj.Request) && (requestType === Constants.ESW_LINE_ITEM_CANCEL_SUCCEEDED_EVENT || requestType === Constants.ESW_ORDER_CANCEL_SUCCEEDED_EVENT)) {
                    responseJSON = eswOrderProcessHelper.cancelAnOrder(obj);
                } else if (obj && !empty(obj) && requestType === Constants.ESW_ORDER_HOLD_STATUS_UPDATED_EVENT) {
                    responseJSON = eswOrderProcessHelper.processKonbiniPayment(obj);
                } else if (obj && !empty(obj) && requestType === Constants.ESW_ORDER_PAYMENT_STATUS_EVENT_NAME) {
                    responseJSON = eswOrderProcessHelper.handlePostOrderOrderHook(obj);
                }
            } catch (error) {
                logger.error('Error while processing order web Hook');
                this.eswInfoLogger('WebHooks processing encountered an error', eswLogHelper.sanitizeLogMessage(reqBody));
            }
        }
        return responseJSON;
    },
    /**
    * Return actionURL for Headless Architect
    * @param {string} urlExpansionPairs - ESW PWA URL Expansion Pairs configured in BM. (e.g., BaseURL|http://www.google.com or BaseURL|EShopWorld-Notify)
    * @param {string} shopperLocale - LanguageISOCode of the shopper (current locale). (e.g., en_US)
    * @returns {string} - actionURL or Processed URL return in function (e.g., http://www.google.com or EShopWorld-Notify)
    */
    buildUrlFromExpansionPairs: function (urlExpansionPairs, shopperLocale) {
        let actionURL = urlExpansionPairs.split('|')[1];

        // Check if actionURL is a complete URL
        const isCompleteURL = actionURL.startsWith('www.') || actionURL.startsWith('http://') || actionURL.startsWith('https://');

        // If !isCompleteURL
        return !isCompleteURL
            ? URLUtils.https(new dw.web.URLAction(urlExpansionPairs.substring(urlExpansionPairs.indexOf('|') + 1), Site.ID, shopperLocale)).toString()
            : actionURL;
    },
    /**
     * Override pricebook currency
     * @param {Object} req - request object
     * @param {string} selectedCountry - selected country
     * @param {string} selectedCurrency - selected currency
     * @returns {boolean} - true/false
     */
    overridePriceCore: function (req, selectedCountry, selectedCurrency) {
        if (this.getSelectedCountryDetail(selectedCountry).isFixedPriceModel) {
            let PriceBookMgr = require('dw/catalog/PriceBookMgr'),
                overridePriceBooks = this.getOverridePriceBooks(selectedCountry),
                priceBookCurrency = selectedCurrency,
                arrPricebooks = [];
            if (overridePriceBooks.length > 0) {
                // eslint-disable-next-line array-callback-return
                overridePriceBooks.map(function (pricebookId) {
                    let pBook = PriceBookMgr.getPriceBook(pricebookId);
                    if (!empty(pBook)) {
                        arrPricebooks.push(pBook);
                    }
                });
                try {
                    PriceBookMgr.setApplicablePriceBooks(arrPricebooks);
                    priceBookCurrency = this.getPriceBookCurrency(overridePriceBooks[0]);
                    if (priceBookCurrency !== null) {
                        this.setBaseCurrencyPriceBook(req, priceBookCurrency);
                    }
                    if (request.httpCookies['esw.currency'] === null || typeof request.httpCookies['esw.currency'] === 'undefined' || typeof request.httpCookies['esw.currency'] === 'undefined') {
                        this.selectCountry(selectedCountry, priceBookCurrency, req.locale.id);
                    } else {
                        this.selectCountry(selectedCountry, request.httpCookies['esw.currency'].value, req.locale.id);
                    }
                } catch (e) {
                    logger.error(e.message + e.stack);
                }
            }
            return true;
        }
        return false;
    },
    validatePreOrder: function (reqObj, setSessionVariable) {
        let checkoutServiceName = this.getCheckoutServiceName();
        if (checkoutServiceName.indexOf('EswCheckoutV3Service') !== -1) {
            if (empty(reqObj.retailerCartId)) {
                if (setSessionVariable) {
                    session.privacy.eswRetailerCartIdNullException = true;
                }
                throw new Error('SFCC_ORDER_CREATION_FAILED');
            } else if (empty(reqObj.lineItems) || empty(reqObj.deliveryCountryIso)) {
                if (setSessionVariable) {
                    session.privacy.eswPreOrderException = true;
                }
                throw new Error('ATTRIBUTES_MISSING_IN_PRE_ORDER');
            }
        }
    },
    /**
     * Get validate inventory json response
     * @param {Object} obj - Webhook payload
     * @returns {Object} - response json
     */
    getValidateInventoryResponseJson: function (obj) {
        let inventoryAvailable = true;
        if (this.getEnableInventoryCheck()) {
            if (!this.isValidEswAuthorization()) {
                response.setStatus(401);
                logger.error('ESW Inventory Check Error: Authentication Token did not match');
                inventoryAvailable = false;
            } else {
                let OrderMgr = require('dw/order/OrderMgr'),
                    ocHelper = require('*/cartridge/scripts/helper/orderConfirmationHelper').getEswOcHelper(),
                    order = OrderMgr.getOrder(obj.retailerCartId);
                /* ***********************************************************************************************************************************************/
                /* The following line of code checks order line items inventory availaibility from business manager.                                             */
                /* If want to check inventory availability through third party api call please comment inventoryAvailable at line 275                            */
                /* Update the inventoryAvailable variable with third party inventory api call response.                                                          */
                /* Make sure value of inventoryAvailable variable is of boolean type true/false                                                                  */
                /* To disable the inventory check disable "Enable ESW Inventory Check" custom preference from ESW checkout configuration custom preference group.*/
                /* ***********************************************************************************************************************************************/
                inventoryAvailable = ocHelper.validateEswOrderInventory(order);
            }
        }
        let responseJSON = {};
        responseJSON.retailerCartId = obj.retailerCartId.toString();
        responseJSON.eShopWorldOrderNumber = obj.eShopWorldOrderNumber.toString();
        responseJSON.inventoryAvailable = inventoryAvailable;
        this.eswInfoLogger('Esw Inventory Check Response', JSON.stringify(responseJSON));
        return responseJSON;
    },
    isEswCheckoutOnlyPackagesExportEnabled: function () {
        return Site.getCustomPreferenceValue('eswCheckoutOnlyPackagesExport');
    },
    getEswReturnOrderStatus: function () {
        return Site.getCustomPreferenceValue('eswReturnOrderStatus');
    },
    /**
     * Set customer initial cookies
     * @param {string} country - country ISO
     * @param {string} currencyCode - currencyISO
     * @param {string} locale - locale
     */
    createInitialCookies: function (country, currencyCode, locale) {
        let parameterMap = request.httpParameterMap;
        if (request.httpCookies['esw.location'] == null) {
            this.createCookie('esw.location', country, '/');
        }
        if (!empty(parameterMap.country.value) && request.httpCookies['esw.currency'] != null && request.httpCookies['esw.currency'].value != parameterMap.country.value) {
            this.updateCookieValue(request.getHttpCookies()['esw.currency'], currencyCode);
        }
        if (request.httpCookies['esw.currency'] == null) {
            this.createCookie('esw.currency', currencyCode, '/');
        }
        if (request.httpCookies['esw.LanguageIsoCode'] == null) {
            this.createCookie('esw.LanguageIsoCode', locale, '/');
        }
        this.createCookie('esw.InternationalUser', true, '/');
        this.createCookie('esw.sessionid', customer.ID, '/');
    },
    /**
     * Splits a string into chunks of specified length and stores them in an array.
     *
     * @param {string} str - The string to be split.
     * @param {number} chunkSize - The maximum length of each chunk.
     * @returns {Array} An array of string chunks.
     */
    splitStringIntoChunks: function (str, chunkSize) {
        let chunks = [];
        chunkSize = (typeof chunkSize === 'undefined' || isNaN(chunkSize) || chunkSize <= 0) ? Constants.exports.STR_QUOTA_LIMIT : chunkSize;
        for (let i = 0; i < str.length; i += chunkSize) {
            chunks.push(str.substring(i, i + chunkSize));
        }
        return chunks;
    },
    /**
     * Sets OAuth Token
     */
    setOAuthToken: function () {
        let oAuthObj = eswCoreService.getOAuthService();
        let formData = {
            grant_type: 'client_credentials',
            scope: 'checkout.preorder.api.all'
        };
        formData.client_id = this.getClientID();
        formData.client_secret = this.getClientSecret();
        let oAuthResult = oAuthObj.call(formData);
        if (oAuthResult.status === 'ERROR' || empty(oAuthResult.object)) {
            logger.error('ESW Service Error: {0}', oAuthResult.errorMessage);
            this.eswInfoLogger('STS Authentification error', oAuthResult.error, oAuthResult.errorMessage, oAuthResult.msg);
        }
        let eswAuthTokenChunks = this.splitStringIntoChunks(JSON.parse(oAuthResult.object).access_token, Constants.STR_QUOTA_LIMIT);
        // Store chunks in session.privacy with dynamic variable names
        for (let i = 0; i < eswAuthTokenChunks.length; i++) {
            session.privacy['eswAuthToken_Chunk' + (i + 1)] = eswAuthTokenChunks[i];
        }
    },
    /**
     * Concatenates all chunks stored in session.privacy with keys like 'eswAuthToken_Chunk1', 'eswAuthToken_Chunk2', etc.
     *
     * @returns {string} The concatenated string.
     */
    concatenateAuthTokenChunksFromSession: function () {
        let concatenatedString = '';
        let chunkIndex = 1;
        let chunkKey = 'eswAuthToken_Chunk' + chunkIndex;

        while (session.privacy[chunkKey]) {
            concatenatedString += session.privacy[chunkKey];
            chunkIndex++;
            chunkKey = 'eswAuthToken_Chunk' + chunkIndex;
        }

        return concatenatedString;
    },
    /**
     * Returns site custom preference value
     * from ESW Catalog Integration group
     * @param {string} customPref - field name
     * @param {string} feedInitial - feedInitial
     * @return {string} - value of custom preference
     */
    getFeedCustomPrefVal: function (customPref, feedInitial) {
        feedInitial = !empty(feedInitial) ? feedInitial : '';
        return Site.getCustomPreferenceValue(feedInitial + customPref);
    },
    /**
     * Formats time stamp into TZ date and time format
     * @param {Object} timeStamp - the Date object
     * @return {string} - formatted time stamp
     */
    formatTimeStamp: function (timeStamp) {
        const StringUtils = require('dw/util/StringUtils');
        return StringUtils.formatCalendar(new dw.util.Calendar(timeStamp), 'yyyy-MM-dd\'T\'HH:mm:ss.SSS\'Z\'');
    },
    /**
     * ESW SFTP service
     * @param {string} feedInitial - feedInitial
     * @return {Object} SFTPService - service object
     */
    getSFTPService: function (feedInitial) {
        let serviceName = this.getFeedCustomPrefVal(feedInitial + 'SFTPService');
        let SFTPService = dw.svc.LocalServiceRegistry.createService(serviceName, {
            createRequest: function (service, params) {
                return params;
            },
            parseResponse: function (service, listOutput) {
                return listOutput.text;
            },
            filterLogMessage: function (message) {
                return message;
            },
            getRequestLogMessage: function (serviceRequest) {
                return serviceRequest;
            },
            getResponseLogMessage: function (serviceResponse) {
                return serviceResponse;
            }
        });
        return SFTPService;
    },
    /**
     * Returns the retailer catalog feed file count
     * stored in hidden custom site preference
     * @return {string} - file count
     */
    getCatalogFileCount: function () {
        return Site.getCustomPreferenceValue('eswRetailerCatalogFeedFileCount');
    },
    /**
     * Generates the file name with brand and leading zeros
     * as expected from ESW side
     * @param {Object} feedObj - feedObj
     * @returns {string} - file name
     */
    getFileName: function (feedObj) {
        if (feedObj && 'jobType' in feedObj && feedObj.jobType === 'LocalizedShoppingFeed') {
            let siteId = Site.getID();
            let today = this.formatTimeStamp(new Date());
            return siteId + '_' + feedObj.countryCode + '_' + today + feedObj.jobType + '.csv';
        } else if (feedObj && 'jobType' in feedObj && feedObj.jobType === 'catalogFeed') {
            let brandCode = Site.getCustomPreferenceValue('eswRetailerBrandCode');
            let instanceID = (!empty(this.getFeedCustomPrefVal('InstanceID', 'eswCatalogFeed'))) ? this.getFeedCustomPrefVal('InstanceID', 'eswCatalogFeed') : '';
            return 'Catalog-' + brandCode + '-' + instanceID + ('000000000' + this.getCatalogFileCount()).substr(-8) + '.csv';
        } else {
            let feedType = feedObj && 'jobType' in feedObj && feedObj.jobType === 'inventoryFeed' ? '_inventory' : '_catalog';
            let siteId = Site.getID();
            let today = this.formatTimeStamp(new Date());
            return siteId + '_' + feedObj.countryCode + '_' + today + feedType + '.csv';
        }
    },
    /**
     * Generates the file with brand and leading zeros
     * as expected from ESW side
     * @param {string} jobType - jobType
     * @param {string} impexDirPath - impexDirPath
     * @param {string} countryCode - countryCode
     * @returns {string} - file name
     */
    createFile: function (jobType, impexDirPath, countryCode) {
        let File = require('dw/io/File');
        let filePath,
            fileName,
            folder;
        if (jobType === 'inventoryFeed' || jobType === 'productFeed') {
            filePath = impexDirPath;
            folder = new File(filePath);
            if (!folder.exists()) {
                folder.mkdirs();
            }
            fileName = this.getFileName({ countryCode: countryCode, jobType: jobType });
        } else {
            filePath = this.getFeedCustomPrefVal('LocalPath', 'eswCatalogFeed') + Site.ID;
            folder = new File(filePath);
            if (!folder.exists()) {
                folder.mkdirs();
            }
            fileName = this.getFileName({ jobType: 'catalogFeed' });
        }
        return new File(filePath + File.SEPARATOR + fileName);
    },
    /**
     * Gets the shipping discount total by subtracting the adjusted shipping total from the
     *      shipping total price
     * @param {dw.order.LineItemCtnr} lineItemContainer - Current users's basket
     * @param {boolean} isESWSupportedCountry - flag to check if current country isESWSupportedCountry
     * @returns {Object} an object that contains the value and formatted value of the shipping discount
     */
    getShippingLevelDiscountTotal: function (lineItemContainer, isESWSupportedCountry) {
        let formatMoney = require('dw/util/StringUtils').formatMoney;
        let totalExcludingShippingDiscount = lineItemContainer.shippingTotalPrice;
        let totalIncludingShippingDiscount = lineItemContainer.adjustedShippingTotalPrice;
        let shippingDiscount = isESWSupportedCountry ? this.getShippingDiscount(lineItemContainer) : totalExcludingShippingDiscount.subtract(totalIncludingShippingDiscount);

        return {
            value: shippingDiscount.value,
            formatted: formatMoney(shippingDiscount)
        };
    },
    /**
     * Gets the order discount amount by subtracting the basket's total including the discount from
     *      the basket's total excluding the order discount.
     * @param {dw.order.LineItemCtnr} lineItemContainer - Current users's basket
     * @param {boolean} isESWSupportedCountry - flag to check if current country isESWSupportedCountry
     * @returns {Object} an object that contains the value and formatted value of the order discount
     */
    getOrderLevelDiscountTotal: function (lineItemContainer, isESWSupportedCountry) {
        let formatMoney = require('dw/util/StringUtils').formatMoney;
        let totalExcludingOrderDiscount = lineItemContainer.getAdjustedMerchandizeTotalPrice(false);
        let totalIncludingOrderDiscount = lineItemContainer.getAdjustedMerchandizeTotalPrice(true);
        let orderDiscount = isESWSupportedCountry ? this.getOrderDiscount(lineItemContainer) : totalExcludingOrderDiscount.subtract(totalIncludingOrderDiscount);

        let isEswThresholdDiscount = false;
        let priceAdjustmentsItr = lineItemContainer.getPriceAdjustments().iterator();
        while(priceAdjustmentsItr.hasNext()) {
            // check at priceAdjustment level for threshold
            let priceAdjustments = priceAdjustmentsItr.next();
            if(priceAdjustments.promotionID.indexOf('thresholdPromo') > -1 && isEswThresholdDiscount === false){
                isEswThresholdDiscount = true;
                break;
            }
            // check at promotion level for threshold
            let promo = priceAdjustments.getPromotion();
            if(!empty(promo) && isEswThresholdDiscount === false){
                if('isEswThresholdPromotion' in promo.getCustom()){
                    isEswThresholdDiscount = (promo.getCustom().isEswThresholdPromotion === true);
                    if(isEswThresholdDiscount){
                        break;
                    }
                }
            }
        }

        return {
            value: orderDiscount.value,
            formatted: formatMoney(orderDiscount),
            isEswThresholdDiscount: isEswThresholdDiscount
        };
    },
    /**
     * Adds discounts to a discounts object
     * @param {dw.util.Collection} collection - a collection of price adjustments
     * @param {Object} discounts - an object of price adjustments
     * @param {boolean} isShippingDiscount - discount type is shipping?
     * @returns {Object} an object of price adjustments
     */
    createDiscountObject: function (collection, discounts, isShippingDiscount) {
        let result = discounts,
            collections = require('*/cartridge/scripts/util/collections'),
            formatMoney = require('dw/util/StringUtils').formatMoney,
            coreHelperThis = this;
        collections.forEach(collection, function (item) {
            if (!item.basedOnCoupon) {
                // convert price to shopper currency if it is shipping discount,
                // if it is order/ product discount then, don't convert price on amount off type of discount.
                let itemPrice = isShippingDiscount ? coreHelperThis.getMoneyObject(item.price, true, false, true) : (item.appliedDiscount.type === dw.campaign.Discount.TYPE_AMOUNT) ? new dw.value.Money(item.price.value, coreHelperThis.getCurrentEswCurrencyCode()) : coreHelperThis.getMoneyObject(item.price, false, false, true); // eslint-disable-line no-nested-ternary
                result[item.UUID] = {
                    UUID: item.UUID,
                    lineItemText: item.lineItemText,
                    price: formatMoney(itemPrice),
                    type: 'promotion',
                    callOutMsg: (typeof item.promotion !== 'undefined' && item.promotion !== null) ? item.promotion.calloutMsg : ''
                };
            }
        });

        return result;
    },
    /**
    * creates an array of discounts.
    * @param {dw.order.LineItemCtnr} lineItemContainer - the current line item container
    * @returns {Array} an array of objects containing promotion and coupon information
    */
    getDiscounts: function (lineItemContainer) {
        let discounts = {},
            collections = require('*/cartridge/scripts/util/collections');
        collections.forEach(lineItemContainer.couponLineItems, function (couponLineItem) {
            let priceAdjustments = collections.map(
                couponLineItem.priceAdjustments,
                function (priceAdjustment) {
                    return { callOutMsg: (typeof priceAdjustment.promotion !== 'undefined' && priceAdjustment.promotion !== null) ? priceAdjustment.promotion.calloutMsg : '' };
                });
            discounts[couponLineItem.UUID] = {
                type: 'coupon',
                UUID: couponLineItem.UUID,
                couponCode: couponLineItem.couponCode,
                applied: couponLineItem.applied,
                valid: couponLineItem.valid,
                relationship: priceAdjustments
            };
        });
        discounts = this.createDiscountObject(lineItemContainer.priceAdjustments, discounts, false);
        discounts = this.createDiscountObject(lineItemContainer.allShippingPriceAdjustments, discounts, true);
        return Object.keys(discounts).map(function (key) {
            return discounts[key];
        });
    },
    beautifyJsonAsString: function (jsonStr) {
        return JSON.stringify(jsonStr, null, '\t');
    },
    /**
     * Return country url param and its value from the URL
     * @param {Map} httpParamMap - dw httpParamMap object
     * @returns {Object} - param map and value
     */
    getSfCountryUrlParam: function (httpParamMap) {
        let countryUrlParamKey = Site.getCustomPreferenceValue('eswCountryUrlParam');
        let countryUrlParamVal = !empty(httpParamMap.get(countryUrlParamKey)) ? httpParamMap.get(countryUrlParamKey).value : null;
        let qStrArr = '';
        if (empty(countryUrlParamVal)) {
            try {
                let qStr = JSON.parse(JSON.parse(httpParamMap.get('params').stringValue).custom).queryString;
                let matchingQstr = new RegExp(countryUrlParamKey + '=([^&]*)');
                qStrArr = qStr.match(matchingQstr);
                countryUrlParamVal = qStrArr ? qStrArr[1] : null;
            } catch (e) {
                return {
                    countryUrlParamKey: countryUrlParamKey,
                    countryUrlParamVal: countryUrlParamVal
                };
            }
        }
        return {
            countryUrlParamKey: countryUrlParamKey,
            countryUrlParamVal: countryUrlParamVal
        };
    },
    /**
     * Gets the ESW Sync Post Order Updates site preference value.
     * @returns {boolean} The value of eswSyncPostOrderUpdates site preference.
     */
    isEswPostOrderSyncEnabled: function () {
        return Site.getCustomPreferenceValue('eswSyncPostOrderUpdates');
    },
    /**
     * This params can be built using this.getSfCountryUrlParam function
     * @param {Map} pageParamsMap - params Map from as in page controller
     * @returns {Object} - country info object
     */
    getSgCountryUrlParams: function (pageParamsMap) {
        let countryParams = {
            countryUrlParamKey: null,
            countryUrlParamVal: null
        };
        try {
            countryParams = JSON.parse(JSON.parse(pageParamsMap.get('params')).custom);
            return {
                countryUrlParamKey: countryParams.eswCountryUrlParamKey,
                countryUrlParamVal: countryParams.eswCountryUrlParamVal
            };
        } catch (e) {
            return countryParams;
        }
    },
    /**
     * Check if esw for order have split payments
     * @param {dw.order.LineItemCtnr} order - the current order
     * @return {array} - splitPaymentInfo - payment Information
     */
    EswSplitPaymentDetails: function (order) {
        let formatMoney = require('dw/util/StringUtils').formatMoney;
        let splitPaymentInfo = [];
        if (order.getPaymentInstruments() && order.getPaymentInstruments().length > 1) {
            let pis = order.getPaymentInstruments().iterator();
            while (pis.hasNext()) {
                let pisInfo = pis.next().paymentTransaction;
                if (pisInfo && pisInfo.custom && 'eswPaymentMethodCardBrand' in pisInfo.custom) {
                    splitPaymentInfo.push({
                        eswPaymentAmount: pisInfo.custom.eswPaymentMethodCardBrand !== 'GiftCertificate' && 'eswPaymentAmount' in pisInfo.custom ? formatMoney(new dw.value.Money(pisInfo.custom.eswPaymentAmount, ocHelper.getEswOrderAttribute(order, 'eswShopperCurrencyCode', '', true))) : formatMoney(new dw.value.Money(pisInfo.amount.value, ocHelper.getEswOrderAttribute(order, 'eswShopperCurrencyCode', '', true))),
                        eswPaymentMethodCardBrand: pisInfo.custom.eswPaymentMethodCardBrand
                    });
                }
            }
        }
        return splitPaymentInfo;
    },
    /**
     * get country part from locale
     * @param {*} locale - country locale, eg: en-IE, IE
     * @returns {string} - country code from locale
     */
    getLocaleCountry: function (locale) {
        let countryCode = locale;
        if (locale && locale.indexOf('-') !== -1) {
            let localeArr = locale.split('-');
            if (localeArr.length > 1) {
                countryCode = localeArr[1];
            }
        }
        return countryCode;
    },
    /**
     * Get customer custom object
     * @param {*} customerEmail - customer email
     * @returns {string}- order number
     */
    getCustomerCustomObject: function (customerEmail) {
        let CustomObjectMgr = require('dw/object/CustomObjectMgr'),
            Transaction = require('dw/system/Transaction'),
            orderNumber;
        Transaction.wrap(function () {
            let co = CustomObjectMgr.getCustomObject('ESW_ORDER_DATA', customerEmail);

            if (co) {
                orderNumber = co.getCustom().orderNumber;
                CustomObjectMgr.remove(co);
            }
        });
        return orderNumber;
    },
    /**
     * Return contry detail by local in httpParam or country id (IE, CA) string
     * @param {*} httpParams - httpParam or country id (IE, CA) string
     * @returns {Object} - getSelectedCountryDetail function
     */
    getCountryDetailByParam: function (httpParams) {
        if (empty(httpParams)) {
            return null;
        }
        let locale = httpParams;
        try {
            locale = httpParams.get('locale')[0];
        } catch (e) {
            locale = httpParams;
        }
        let loclaeCountryDetail;
        try {
            loclaeCountryDetail = this.getLocaleCountry(locale);
        } catch (error) {
            loclaeCountryDetail = httpParams.get('country-code')[0];
        }
        let countryDetail = this.getSelectedCountryDetail(loclaeCountryDetail);
        return countryDetail;
    },
    /**
     * Get localize country object for getMoneyObject function
     * @param {Object} selectedCountryDetail - object of selected country
     * @returns {Object} - localize object
     */
    getCountryLocalizeObj: function (selectedCountryDetail) {
        let selectedFxRate = this.getESWCurrencyFXRate(selectedCountryDetail.defaultCurrencyCode, selectedCountryDetail.countryCode);
        let selectedCountryAdjustments = this.getESWCountryAdjustments(selectedCountryDetail.countryCode);
        let localizeObj = {
            currencyCode: selectedCountryDetail.defaultCurrencyCode,
            countryCode: selectedCountryDetail.countryCode,
            applyRoundingModel: !selectedCountryDetail.isFixedPriceModel && this.isEswRoundingsEnabled(),
            applyCountryAdjustments: true, // !selectedCountryDetail.isFixedPriceModel
            selectedFxRate: selectedFxRate[0],
            selectedCountryAdjustments: selectedCountryAdjustments[0],
            isFixedPriceModel: selectedCountryDetail.isFixedPriceModel
        };
        let selectedRoundingRule = eswPricingHelper.getESWRoundingModel(localizeObj);
        localizeObj.selectedRoundingRule = selectedRoundingRule[0];
        localizeObj.selectedCountry = localizeObj;
        return localizeObj;
    },
    /**
     * Check if selected country's override shipping Enabled setting
     * @param {string} countryISO - country code
     * @return {boolean} - true/ false
     */
    isSelectedCountryOverrideShippingEnabled: function (countryISO) {
        let shippingOverrides = this.getOverrideShipping(),
            countryCode = !empty(countryISO) ? countryISO : this.getAvailableCountry(),
            isOverrideCountry;

        if (shippingOverrides.length > 0) {
            isOverrideCountry = JSON.parse(shippingOverrides).filter(function (item) {
                return (item.countryCode === countryCode);
            });
            if (!empty(isOverrideCountry)) {
                return true;
            }
        }
        return false;
    },
    /**
     * return override shipping Array
     * @param {string} countryISO - country code
     * @return {Object|null} - override shipping methods
     */
    getEswOverrideShipping: function (countryISO) {
        try {
            let shippingOverrides = this.getOverrideShipping(),
                countryCode = !empty(countryISO) ? countryISO : this.getAvailableCountry(),
                isOverrideCountry;

            if (shippingOverrides.length > 0) {
                isOverrideCountry = JSON.parse(shippingOverrides).filter(function (item) {
                    return (item.countryCode === countryCode);
                });
                if (!empty(isOverrideCountry)) {
                    return isOverrideCountry[0].shippingMethod.ID;
                }
            }
        } catch (error) {
            logger.error('Error while fetching override shipping Methods {0} {1}', error.message, error.stack);
        }
        return null;
    },
    /**
    * function to get if isPWA
    * @param {*} param - param or country id (IE, CA) string
    * @return {boolean} Boolean - true or false
    */
    isEswPwa: function (param) {
        return !empty(param.locale);
    },
    /**
   * Gets the delivery currency code based on the localization object and session.
   *
   * @param {Object} localizeObj - The localization object containing country-specific details.
   * @param {Object} session - The session object containing user session details.
   * @returns {string} - The currency code for the delivery.
   */
    getDeliveryDiscountsCurrencyCode: function (localizeObj, session) {
        try {
            if (this.isEswEnabledSparkPricingConversion()) {
                return this.getBaseCurrency();
            } else if (localizeObj && localizeObj.localizeCountryObj) {
                return localizeObj.localizeCountryObj.currencyCode;
            } else if (session && session.privacy && !empty(session.privacy.fxRate)) {
                return JSON.parse(session.privacy.fxRate).toShopperCurrencyIso;
            } else {
                return session.getCurrency().currencyCode;
            }
        } catch (error) {
            logger.error('Error parsing fxRate: {0}', error);
            return session.getCurrency().currencyCode;
        }
    },
    /**
     * Gets the delivery discounts price format based on the provided conditionals.
     *
     * @param {Object} cart - The cart object.
     * @param {Object} localizeObj - The localization object.
     * @param {Object} conversionPrefs - The conversion preferences.
     * @returns {number} - The price format.
     */
    getDeliveryDiscountsPriceFormat: function (cart, localizeObj, conversionPrefs) {
        let isPWA = this.isEswPwa(request.httpParameters);

        if (!localizeObj && !conversionPrefs) {
            return this.getMoneyObject(cart.defaultShipment.shippingTotalPrice.value, true, false, true, null, true).value;
        }
        if (isPWA) {
            let selectedCountryDetail = this.getCountryDetailByParam(localizeObj.localizeCountryObj.countryCode);
            let selectedCountryLocalizeObj = this.getCountryLocalizeObj(selectedCountryDetail);
            return this.getMoneyObject(
                Number(cart.defaultShipment.shippingTotalPrice),
                false,
                false,
                !selectedCountryLocalizeObj.applyRoundingModel,
                selectedCountryLocalizeObj
            ).value;
        }
        return eswPricingHelper.getConvertedPrice(
            Number(cart.defaultShipment.shippingTotalPrice),
            localizeObj,
            conversionPrefs
        );
    },
    /**
    * Gets the discount price based on the architecture.
    *
    * @param {number} value - The original price value.
    * @param {Object} localizeObj - The localization object.
    * @param {Object} conversionPrefs - The conversion preferences.
    * @param {boolean} isDiscount - Whether the price is a discount.
    * @returns {number} - The converted price based on the architecture.
    */
    getDiscountPriceBasedOnArchitecture: function (value, localizeObj, conversionPrefs, isDiscount) {
        let eswHelper = require('*/cartridge/scripts/helper/eswCoreHelper').getEswHelper;
        const isPWA = eswHelper.isEswPwa(request.httpParameters);
        if ((isPWA && localizeObj.localizeCountryObj) || request.isSCAPI()) {
            shopperCountry = localizeObj.localizeCountryObj.countryCode;
            let selectedCountryDetail = eswHelper.getCountryDetailByParam(shopperCountry);
            let selectedCountryLocalizeObj = eswHelper.getCountryLocalizeObj(selectedCountryDetail);
            return this.getMoneyObject(value, false, false, !selectedCountryLocalizeObj.applyRoundingModel, selectedCountryLocalizeObj).value;
        } else {
            let isHeadlessArchitecture = localizeObj && conversionPrefs;
            return isHeadlessArchitecture ? eswPricingHelper.getConvertedPrice(Number(value), localizeObj, conversionPrefs) : this.getMoneyObject(value, true, false, isDiscount).value;
        }
    },
    /**
     * Calculates the shipping discount amount.
     *
     * @param {Object} shippingPriceAdjustment - The shipping price adjustment object.
     * @param {number} beforeDiscount - The price before discount.
     * @param {boolean} isConversionDisabled - Whether conversion is disabled.
     * @param {Object} localizeObj - The localization object.
     * @param {Object} conversionPrefs - The conversion preferences.
     * @returns {number} - The calculated shipping discount amount.
     */
    calculateShippingDiscountAmount: function (shippingPriceAdjustment, beforeDiscount, isConversionDisabled, localizeObj, conversionPrefs) {
        let type = shippingPriceAdjustment.appliedDiscount.type;
        let isFreeShipping = type === dw.campaign.Discount.TYPE_FREE ||
            (shippingPriceAdjustment.custom.thresholdDiscountType && shippingPriceAdjustment.custom.thresholdDiscountType === 'free');

        // Check for free shipping discount
        if (isFreeShipping) {
            return beforeDiscount;
        }

        // Check for fixed price discount
        if (type === 'FIXED_PRICE') {
            let fixedPrice = shippingPriceAdjustment.appliedDiscount.fixedPrice;
            if (localizeObj) localizeObj.applyRoundingModel = 'true';
            let discountAmount = isConversionDisabled || shippingPriceAdjustment.priceValue === 0
                ? fixedPrice
                : this.getDiscountPriceBasedOnArchitecture(fixedPrice, localizeObj, conversionPrefs, false);
            if (localizeObj) localizeObj.applyRoundingModel = 'false';
            return beforeDiscount - discountAmount;
        }
        // Check for standard discount
        let otherPrice = shippingPriceAdjustment.priceValue * -1;
        return isConversionDisabled || shippingPriceAdjustment.priceValue === 0
            ? otherPrice
            : this.getDiscountPriceBasedOnArchitecture(otherPrice, localizeObj, conversionPrefs, true);
    },
    /**
     * Creates a shipping discount object.
     *
     * @param {Object} shippingPriceAdjustment - The shipping price adjustment object.
     * @param {number} shippingDiscountAmount - The calculated shipping discount amount.
     * @param {number} beforeDiscount - The price before discount.
     * @param {string} currencyCode - The currency code.
     * @param {Object} localizeObj - The localization object.
     * @param {Object} conversionPrefs - The conversion preferences.
     * @returns {Object} - The shipping discount object.
     */
    createShippingDiscount: function (shippingPriceAdjustment, shippingDiscountAmount, beforeDiscount, currencyCode, localizeObj, conversionPrefs) {
        let isHeadlessArchitecture = localizeObj && conversionPrefs;
        let eswServiceHelperV3 = require('*/cartridge/scripts/helper/serviceHelperV3');
        let promotion = shippingPriceAdjustment.getPromotion();
        let description;
        let shopperCountry = localizeObj && 'countryCode' in localizeObj ? localizeObj.countryCode : null;
        if (promotion) {
            if (empty(shopperCountry)) {
                let param = request.httpParameters;
                shopperCountry = !empty(param['country-code']) && !empty(param['country-code'][0]) ? param['country-code'][0] : null;
            }
            let calloutMsg = promotion.getCalloutMsg();
            if (!empty(shopperCountry)) {
                let selectedCountryDetail = this.getCountryDetailByParam(shopperCountry);
                let selectedCountryLocalizeObj = this.getCountryLocalizeObj(selectedCountryDetail);
                description = !empty(calloutMsg) && 'markup' in calloutMsg ? eswServiceHelperV3.convertPromotionMessage(calloutMsg.markup, selectedCountryDetail, selectedCountryLocalizeObj) : '';
            } else {
                description = !empty(calloutMsg) && 'markup' in calloutMsg ? eswServiceHelperV3.convertPromotionMessage(calloutMsg.markup) : '';
            }
        }
        return {
            title: shippingPriceAdjustment.promotionID,
            description: description,
            discount: {
                currency: currencyCode,
                amount: isHeadlessArchitecture ? shippingDiscountAmount.toFixed(2) : shippingDiscountAmount.toFixed(3)
            },
            beforeDiscount: {
                currency: currencyCode,
                amount: isHeadlessArchitecture ? beforeDiscount.toFixed(2) : beforeDiscount.toFixed(3)
            }
        };
    },
    /**
    * function to log Jwks keys
    * @returns {Object} - Jwks keys
    */
    fetchJwksFromEsw: function () {
        try {
            let log = dw.system.Logger.getLogger('EShopWorldInfo', 'EswInfoLog');
            let fetchJwksFromEswService = eswCoreService.getJwksFromEswService();
            let fetchJwksFromEswServiceResult = fetchJwksFromEswService.call();
            if (fetchJwksFromEswServiceResult.status === 'ERROR' || empty(fetchJwksFromEswServiceResult.object)) {
                log.error('ESW Jwks keys Service Error: {0}', fetchJwksFromEswServiceResult.errorMessage);
            } else {
                log.info('ESW Jwks Service Response: {0}', this.beautifyJsonAsString(fetchJwksFromEswServiceResult.object.keys));
            }
            return fetchJwksFromEswServiceResult.object.keys;
        } catch (error) {
            logger.error('Error while fetching jwks {0} {1}', error.message, error.stack);
        }
        return null;
    },
    /**
     * Checks if the ESW (eShopWorld) authorization is valid.
     * Accepts a valid ESW JWT or, when enabled, matching Basic Auth credentials.
     * @param {string} jwt - The jwt string.
     * @returns {boolean} True if the authorization is valid, false otherwise.
     */
    isValidEswAuthorization: function () {
        const eswJwtHelper = require('*/cartridge/scripts/jwt/eswJwtHelpers');
        let jwt = request.httpHeaders.get('esw-authorization');
        if (empty(jwt)) {
            jwt = request.httpHeaders.get('c_esw-authorization');
        }
        let isValidJwt = !empty(jwt) && eswJwtHelper.isValidJwt(jwt);
        if (isValidJwt) {
            return true;
        }
        if (this.getBasicAuthEnabled()) {
            let authorization = request.httpHeaders.get('authorization');
            if (empty(authorization)) {
                authorization = request.httpHeaders.get('c_authorization');
            }
            let encodedCredentials = this.encodeBasicAuth();
            if (empty(authorization) || empty(encodedCredentials)) {
                return false;
            }
            let expectedAuthorization = 'Basic ' + encodedCredentials;
            let actualAuthorization = String(authorization);
            let difference = actualAuthorization.length ^ expectedAuthorization.length;
            const length = Math.max(actualAuthorization.length, expectedAuthorization.length);
            for (let index = 0; index < length; index++) {
                difference |= actualAuthorization.charCodeAt(index) ^ expectedAuthorization.charCodeAt(index);
            }
            return difference === 0;
        }
        return false;
    },
    /* Generate address name based on the full address object
    * @param {dw.order.OrderAddress} address - Object that contains shipping address
    * @returns {string} - String with the generated address name
    */
    generateAddressName: function (address) {
        return [(address.address1 || ''), (address.city || ''), (address.postalCode || '')].join(' - ');
    },
    /**
     * Return the countries configs
     * @returns {Array} - array of countries
     */
    getCountriesConfigurations: function () {
        try {
            let allCountriesCO = this.queryAllCustomObjects('ESW_COUNTRIES', '', 'custom.name asc'),
                countriesArr = [];
            if (allCountriesCO.count > 0) {
                while (allCountriesCO.hasNext()) {
                    let countryDetail = allCountriesCO.next();
                    let countryCode = countryDetail.getCustom().countryCode;
                    if (!empty(countryCode)) {
                        let countryLocales = this.getCountryLocalesFromSite(countryCode);
                        countriesArr.push({
                            countryCode: countryCode,
                            isFixedPriceModel: countryDetail.getCustom().isFixedPriceModel || false,
                            name: countryDetail.getCustom().name,
                            defaultCurrencyCode: countryDetail.getCustom().defaultCurrencyCode,
                            baseCurrencyCode: countryDetail.getCustom().baseCurrencyCode,
                            isSupportedByESW: countryDetail.getCustom().isSupportedByESW,
                            locale: countryLocales.length > 0 ? countryLocales[0] : null,
                            locales: countryLocales.join(','),
                            isLocalizedShoppingFeedSupported: countryDetail.getCustom().isLocalizedShoppingFeedSupported,
                            ESW_HUB_Address: {
                                hubAddress: countryDetail.getCustom().hubAddress,
                                hubAddressState: countryDetail.getCustom().hubAddressState,
                                hubAddressCity: countryDetail.getCustom().hubAddressCity,
                                hubAddressPostalCode: countryDetail.getCustom().hubAddressPostalCode
                            },
                            eswPackage: {
                                eswToSfcc: countryDetail.getCustom().eswToSfcc,
                                sfccToEsw: countryDetail.getCustom().sfccToEsw
                            }
                        });
                    }
                }
            }
            return countriesArr;
        } catch (error) {
            logger.error('Error while fetching Countries Configurations {0} ', error);
        }
        return [];
    },
    /* Process the retailerCartId from ocPayloadJson
    * @param {Object} retailerCartId - The payload JSON object
    * @returns {Object} - Processed retailerCartId parts
    */
    getRetailerCartId: function (retailerCartId) {
        const parts = retailerCartId.split('__');
        let uuid;
        if (parts.length === 2) {
            uuid = parts[0];
        } else {
            // Handle the case where '__' is not present
            uuid = retailerCartId;
        }
        return uuid;
    },
    /**
     * Generate preOrder request for the embeded checkout
     * @param {Array} promotionsCallouts - promotions callouts array: example ["pid":["promoCallout1","promoCallout2"]]
     * @returns {Object} - order request response object
     */
    generatePreOrderUsingBasket: function (promotionsCallouts) {
        let eswHelper = require('*/cartridge/scripts/helper/eswHelper').getEswHelper();
        let preorderServiceObj = eswCoreService.getPreorderServiceV2(),
            eswServiceHelper = require('*/cartridge/scripts/helper/serviceHelper'),
            redirectPreference = eswHelper.getRedirect();
        if (redirectPreference.value !== 'Cart' && session.privacy.guestCheckout == null) {
            if (!customer.authenticated) {
                session.privacy.TargetLocation = URLUtils.https('EShopWorld-PreOrderRequest').toString();
                return {
                    status: 'REDIRECT'
                };
            }
        }
        eswHelper.setOAuthToken();

        let requestObj = eswServiceHelper.preparePreOrder(null,null,null,null,promotionsCallouts);
        let BasketMgr = require('dw/order/BasketMgr');
        let currentBasket = BasketMgr.getCurrentBasket();
        let eswRetailerCartId = currentBasket.UUID + '__' + Date.now();
        requestObj.retailerCartId = eswRetailerCartId.substring(0, 99);
        if (!('metadataItems' in requestObj.shopperCheckoutExperience) || empty(requestObj.shopperCheckoutExperience.metadataItems)) {
            requestObj.shopperCheckoutExperience.metadataItems = [];
        }
        // Add metadata items for self-hosted OC if enabled
        if (this.isEswSelfHostedOcEnabled()) {
            const selfHostedOcHelper = require('*/cartridge/scripts/helper/eswSelfHostedOcHelper');
            let selfHostedOcMetadata = selfHostedOcHelper.getEswSelfhostedPreOrderMetadata(requestObj.retailerCartId);
            if (!empty(selfHostedOcMetadata)) {
                requestObj.retailerCheckoutExperience.metadataItems.push({
                    Name: selfHostedOcMetadata.metadataName,
                    Value: selfHostedOcMetadata.metadataValue
                });
            }
        }
        eswHelper.validatePreOrder(requestObj, true);
        session.privacy.confirmedOrderID = currentBasket.UUID;
        let result = preorderServiceObj.call(JSON.stringify(requestObj));
        try {
            // Works only if call is for E2E testing
            const e2eHelpers = require('*/cartridge/scripts/helpers/e2eHelpers');
            return e2eHelpers.returnPreorderWithPayload(result, requestObj);
        } catch (e) {
            //do nothing
        }
        return result;
    },
    getDwsid: function (reqObj) {
        let dwsid = '';
        if (!empty(reqObj.retailerCheckoutExperience) && !empty(reqObj.retailerCheckoutExperience.metadataItems)) {
            let metadataItems = reqObj.retailerCheckoutExperience.metadataItems;
            // eslint-disable-next-line no-restricted-syntax
            for (let metaObj in metadataItems) {
                if (metadataItems[metaObj] && metadataItems[metaObj].name === 'dwsid') {
                    dwsid = metadataItems[metaObj].value;
                }
            }
        }
        return dwsid;
    },
    /**
     * This function sets the override pricebook
     * configured in custom site preference.
     * @param {Object} basket - Basket API object (Optional)
     * if basket object exists then,
     * sets the basketCurrency for pricebook override
     */
    setEmbededCheckoutOverridePriceBooks: function (basket) {
        let param = request.httpParameters,
            arrPricebooks = [],
            PriceBookMgr = require('dw/catalog/PriceBookMgr');
        if (!empty(param['country-code'])) {
            let overridePricebooks = this.getOverridePriceBooks(param['country-code'][0]);
            if (overridePricebooks.length > 0) {
                // eslint-disable-next-line array-callback-return
                overridePricebooks.forEach(function (pricebookId) {
                    let priceBook = PriceBookMgr.getPriceBook(pricebookId);
                    if (priceBook) { // Check if the price book exists
                        arrPricebooks.push(priceBook);
                    }
                });
                try {
                    if (arrPricebooks.length > 0) {
                        PriceBookMgr.setApplicablePriceBooks(arrPricebooks);
                        let priceBookCurrency = this.getPriceBookCurrency(overridePricebooks[0]);
                        if (priceBookCurrency != null && basket) {
                            this.setBaseCurrencyPriceBook(priceBookCurrency);
                        }
                    }
                } catch (e) {
                    logger.error(e.message + e.stack);
                }
            }
        }
    },
    /**
     * Handles/ sets basket attributes and it's logic
     * @param {Object} basket - basket object SFCC API
     */
    handleEmbededCheckoutEswBasketAttributes: function (basket) {
        let eswServiceHelper = require('*/cartridge/scripts/helper/serviceHelper');
        let pricingHelper = require('*/cartridge/scripts/helper/eswPricingHelper').eswPricingHelper,
            param = request.httpParameters;
        let shippingAddress = eswServiceHelper.getShipmentShippingAddress(basket.getDefaultShipment());

        if (!empty(param['country-code']) && this.checkIsEswAllowedCountry(param['country-code'][0])) {
            let shopperCurrency = !empty(param['currency-code']) ? param['currency-code'][0] : pricingHelper.getShopperCurrency(param['country-code'][0]);
            if (!empty(shopperCurrency)) {
                let localizeObj = {
                    localizeCountryObj: {
                        countryCode: param['country-code'][0],
                        currencyCode: shopperCurrency
                    }
                };

                shippingAddress.setFirstName('eswUser');
                shippingAddress.setLastName('eswUser');
                shippingAddress.setCountryCode(localizeObj.localizeCountryObj.countryCode);
                shippingAddress.setCity('eswCity');

                let billingAddress = basket.createBillingAddress();
                billingAddress.setFirstName('eswUser');
                billingAddress.setLastName('eswUser');
                billingAddress.setCountryCode(localizeObj.localizeCountryObj.countryCode);
                billingAddress.setCity('eswCity');
                dw.system.HookMgr.callHook('dw.order.calculate', 'calculate', basket);

                basket.createPaymentInstrument('ESW_PAYMENT', eswServiceHelper.getNonGiftCertificateAmount(basket));
                let email = (!empty(basket.getCustomerEmail())) ? basket.getCustomerEmail() : 'eswUser_' + new Date().getTime() + '@gmail.com';
                basket.setCustomerEmail(email);
            }
        }
    },
    /* Add currency symbol or formatted money object to a price range string
    * @param {string} priceRange - A string representing a price range (e.g., "65.00 - 180.01")
    * @param {dw.order.OrderAddress} selectedCountryDetail - Object that contains selectedCountryDetail
    * @param {Object} selectedCountryLocalizeObj - Object that contains selectedCountryLocalizeObj
    * @returns {string} - A string with currency symbols or formatted money objects
    */
    updatePriceFilterWithCurrency: function (priceRange, selectedCountryDetail, selectedCountryLocalizeObj) {
        try {
            let currency,
                isFixedPriceModel;
            if (!empty(selectedCountryDetail)) {
                currency = Currency.getCurrency(selectedCountryDetail.defaultCurrencyCode);
                isFixedPriceModel = selectedCountryDetail.isFixedPriceModel;
            } else {
                let shopperCurrency;
                if (empty(request.httpCookies['esw.currency'])) {
                    shopperCurrency = this.applyDefaultCurrencyForCountry();
                }
                let currencyCode = !empty(shopperCurrency) ? shopperCurrency : request.httpCookies['esw.currency'].value;
                let locationCode = request.httpCookies['esw.location'].value;
                currency = Currency.getCurrency(currencyCode);
                isFixedPriceModel = this.getSelectedCountryDetail(locationCode).isFixedPriceModel;
            }

            let parts = priceRange.split(' ');
            let that = this;

            // Process each part
            let processedParts = parts.map(function (part) {
                if (/\d/.test(part)) {
                    if (isFixedPriceModel) {
                        return currency.symbol + part.replace(/^\D+/, '');
                    } else {
                        // eslint-disable-next-line no-lonely-if
                        if (!empty(selectedCountryLocalizeObj)) {
                            return currency.symbol + that.getMoneyObject(part.replace(/^\D+/, ''), false, false, !selectedCountryLocalizeObj.applyRoundingModel, selectedCountryLocalizeObj).value;
                        } else {
                            return that.getMoneyObject(part.replace(/^\D+/, ''));
                        }
                    }
                } else {
                    return part;
                }
            });
            return processedParts.map(function (item) {
                return item;
            }).join(' ');
        } catch (error) {
            logger.error('Error while updating filter price {0} {1}', error.message, error.stack);
        }
        return priceRange;
    },
    /**
     * update shopper currency on basket for fixed country model
     * @param {dw.order.OrderAddress} selectedCountryDetail - Object that contains selectedCountryDetail
     * @param {Object} basket - The cart object.
     */
    updateShopperBasketCurrency: function (selectedCountryDetail, basket) {
        try {
            if (selectedCountryDetail && selectedCountryDetail.defaultCurrencyCode &&
                session.currency.currencyCode !== selectedCountryDetail.defaultCurrencyCode
            ) {
                let currency = Currency.getCurrency(selectedCountryDetail.defaultCurrencyCode);
                if (basket && currency) {
                    session.setCurrency(currency);
                    basket.updateCurrency();
                }
            }
        } catch (error) {
            logger.error('Error while updating basket currency {0} {1}', error.message, error.stack);
        }
    },
    /**
     * Retrieves the AB Tasty script path from site preferences.
     *
     * @returns {string|null} The script path if set, otherwise null.
     */
    getEswAbTastyScriptPaths: function () {
        return Site.getCustomPreferenceValue('eswAbTastyScriptPath');
    },
    /**
     * Checks if the AB Tasty feature is enabled based on the script path presence.
     *
     * @returns {boolean} True if the script path exists, otherwise false.
     */
    isEswEnabledAbTasty: function () {
        return !empty(this.getEswAbTastyScriptPaths());
    },
    getTaxationModel: function () {
        let TaxMgr = require('dw/order/TaxMgr');
        let taxationType = TaxMgr.getTaxationPolicy();
        if (taxationType === TaxMgr.TAX_POLICY_GROSS) {
            return 'GROSS';
        } else {
            return 'NET';
        }
    },
    /**
     * Get all request HTTP headers.
     *
     * @param {dw.system.Request} request - The current request object.
     * @returns {Array} An array of objects containing header names and values.
     */
    getRequestHeadersArr: function (request) {
        let headers = request.httpHeaders;
        let headerNames = headers.keySet().toArray();
        let headersArr = [];
        headerNames.forEach(function (headerName) {
            let headerValue = headers.get(headerName);
            let headerObj = {};
            headerObj[headerName] = headerValue;
            headersArr.push(headerObj);
        });
        return headersArr;
    },
    getSelectedCountryMarketingDetails: function () {
        let marketingDetails = {};
        let countryCode = '';
        if (request.httpCookies && request.httpCookies['esw.location']) {
            countryCode = request.httpCookies['esw.location'].value;
        } else if (!empty(request.locale)) {
            countryCode = request.locale && request.locale.indexOf('_') !== -1 ? request.locale.split('_')[1] : request.locale;
        }
        let selectedCountryCO = this.getCustomObjectDetails('ESW_COUNTRIES', countryCode);
        if (selectedCountryCO) {
            marketingDetails.isEswSmsMarketingOptinHidden = selectedCountryCO.getCustom().isEswSmsMarketingOptinHidden;
            marketingDetails.isEswEmailMarketingOptinHidden = selectedCountryCO.getCustom().isEswEmailMarketingOptinHidden;
            marketingDetails.isEswPostMarketingOptinHidden = selectedCountryCO.getCustom().isEswPostMarketingOptinHidden;
            marketingDetails.isEswPhoneMarketingOptinHidden = selectedCountryCO.getCustom().isEswPhoneMarketingOptinHidden;
        }
        return marketingDetails;
    },
    /**
     * returns eswOverrideOptinTextFields value
     *
     * @returns {boolean} eswOverrideOptinTextFields
     */
    getEswOverrideOptinTextFields: function () {
        return Site.getCustomPreferenceValue('eswOverrideOptinTextFields');
    },
     /**
     * returns isEswOptinsEnabled value
     * @returns {boolean} esw
     */
    getEswOptinsEnabled: function () {
        return Site.getCustomPreferenceValue('isEswOptinsEnabled');
    },
    /**
     * returns isEswEmailMarketingOptinEnabled value
     *
     * @returns {boolean} isEswEmailMarketingOptinEnabled
     */
    getEswEmailMarketingOptinEnabled: function () {
        return Site.getCustomPreferenceValue('isEswEmailMarketingOptinEnabled');
    },
    /**
     * returns isEswSmsMarketingOptinEnabled value
     *
     * @returns {boolean} isEswSmsMarketingOptinEnabled
     */
    getEswSmsMarketingOptinEnabled: function () {
        return Site.getCustomPreferenceValue('isEswSmsMarketingOptinEnabled');
    },
    /**
     * returns isEswPostMarketingOptinEnabled value
     *
     * @returns {boolean} isEswPostMarketingOptinEnabled
     */
    getEswPostMarketingOptinEnabled: function () {
        return Site.getCustomPreferenceValue('isEswPostMarketingOptinEnabled');
    },
    /**
     * returns isEswPhoneMarketingOptinEnabled value
     *
     * @returns {boolean} isEswPhoneMarketingOptinEnabled
     */
    getEswPhoneMarketingOptinEnabled: function () {
        return Site.getCustomPreferenceValue('isEswPhoneMarketingOptinEnabled');
    },
    /**
     * Get marketing options.
     *
     * @returns {Array} An array of objects containing marketing options and values.
     */
    getMarketingOptIns: function () {
        let marketingOptIns = [];
        try {
            const Resource = require('dw/web/Resource');
            let optInTypes = [];
            let countryMarketingOptinsObj = this.getSelectedCountryMarketingDetails();
            if (!empty(countryMarketingOptinsObj)) {
                // Add SMS option if enabled
                if (this.getEswSmsMarketingOptinEnabled() && !countryMarketingOptinsObj.isEswSmsMarketingOptinHidden) {
                    optInTypes.push('Sms');
                }
                // Add Post option if enabled
                if (this.getEswPostMarketingOptinEnabled() && !countryMarketingOptinsObj.isEswPostMarketingOptinHidden) {
                    optInTypes.push('Post');
                }
                // Add Email option if enabled
                if (this.getEswEmailMarketingOptinEnabled() && !countryMarketingOptinsObj.isEswEmailMarketingOptinHidden) {
                    optInTypes.push('Email');
                }

                // Add Phone option if enabled
                if (this.getEswPhoneMarketingOptinEnabled() && !countryMarketingOptinsObj.isEswPhoneMarketingOptinHidden) {
                    optInTypes.push('Phone');
                }
            }
            let isSelected;
            let isEswOverrideOptinTextFieldsEnabled = this.getEswOverrideOptinTextFields();
            optInTypes.forEach(function (type) {
                switch (type) {
                    case 'Email':
                        isSelected = customer && customer.profile && 'custom' in customer.profile && 'eswMarketingOptIn' in customer.profile.custom ? customer.profile.custom.eswMarketingOptIn : false;
                        break;
                    case 'Sms':
                        isSelected = customer && customer.profile && 'custom' in customer.profile && 'eswSMSMarketingOptIn' in customer.profile.custom ? customer.profile.custom.eswSMSMarketingOptIn : false;
                        break;
                    case 'Post':
                        isSelected = customer && customer.profile && 'custom' in customer.profile && 'eswPostMarketingOptIn' in customer.profile.custom ? customer.profile.custom.eswPostMarketingOptIn : false;
                        break;
                    case 'Phone':
                        isSelected = customer && customer.profile && 'custom' in customer.profile && 'eswPhoneMarketingOptIn' in customer.profile.custom ? customer.profile.custom.eswPhoneMarketingOptIn : false;
                        break;
                    default:
                    // Do nothing
                }
                const optIn = {
                    type: type,
                    isSelected: isSelected
                };
                if (!empty(isEswOverrideOptinTextFieldsEnabled) && isEswOverrideOptinTextFieldsEnabled === true) {
                    optIn.legalHintText = Resource.msg('esw.marketing.signUp', 'esw', null);
                }
                marketingOptIns.push(optIn);
            });
        } catch (error) {
            if (error instanceof Error) {
                logger.error('Error while adding marketing optin {0} {1}', error.message, error.stack);
            } else {
                logger.error('Unknown error while adding marketing optin: {0}', String(error));
            }
        }
        return marketingOptIns;
    },
    /**
     * Sets the marketing opt-in preferences for a customer profile based on order values
     * @param {dw.customer.Profile} profile - The customer profile to update
     * @param {dw.order.Order} order - The order containing opt-in values
     */
    setPostRegistrationOptins: function (profile, order) {
        try {
            // update marketing optin values on customer profile
            profile.custom.eswMarketingOptIn = order.custom.eswEmailMarketingOptIn;
            profile.custom.eswSMSMarketingOptIn = order.custom.eswSMSMarketingOptIn;
            profile.custom.eswPhoneMarketingOptIn = order.custom.eswPhoneMarketingOptIn;
            profile.custom.eswPostMarketingOptIn = order.custom.eswPostMarketingOptIn;
        } catch (error) {
            logger.error('Unknown error while adding marketing optin to profile: {0}', String(error));
        }
    },
    /**
     * Grt OCAPI admin token
     * @returns {Object} - OCAPI token or Error
     */
    getAdminOAuthToken: function () {
        let ocapiDataServiceAuth = eswCoreService.getDataOcapiAuthToken();
        let ocapiAuthServiceRes = ocapiDataServiceAuth.call();
        if (ocapiAuthServiceRes && ocapiAuthServiceRes.isOk()) {
            return {
                success: true,
                token: ocapiAuthServiceRes.getObject().access_token
            };
        } else {
            let errorMsg = 'Failed to get Admin OAuth Token';
            let details = '';
            if (ocapiAuthServiceRes) {
                details = `Status: ${ocapiAuthServiceRes.getStatus()}, Error: ${ocapiAuthServiceRes.getError()}, Message: ${ocapiAuthServiceRes.getErrorMessage()}`;
                errorMsg += `. ${details}`;
            } else {
                details = 'Service result is null or undefined.';
                errorMsg += `. ${details}`;
            }
            return {
                success: false,
                error: errorMsg
            };
        }
    },
    /**
     * Checks if the given product is marked as an ESW digital product.
     * @param {dw.catalog.Product} product - The product to check.
     * @returns {boolean} True if the product is an ESW digital product, otherwise false.
     */
    isEswDigitalProduct: function (product) {
        if (!product || !product.custom) {
            return false;
        }
        return product && product.custom && product.custom.eswIsDigitalProduct === true;
    },
    /**
     * Returns the correct deliveryOptions array for the order.
     * If all line items are digital, returns [{ deliveryOption: 'Digital' }].
     * Otherwise, returns order custom deliveryOptions if present, else shipping rates.
     * @param {Array} lineItems - Array of line item objects (from lineItemsV3.lineItems)
     * @param {Object} order - The order object (may be null)
     * @param {string} shopperCurrency - The shopper's currency code
     * @param {boolean} v2Flag - Flag to determine which version of the checkout API
     * @returns {Array} - deliveryOptions array
     */
    getDeliveryOptions: function (lineItems, order, shopperCurrency, v2Flag) {
        let eswServiceHelper = require('*/cartridge/scripts/helper/serviceHelper');
        if (lineItems && lineItems.length > 0) {
            let allDigital = true;
            for (let i = 0; i < lineItems.length; i++) {
                if (!lineItems[i].product || lineItems[i].product.isDigitalProduct !== true) {
                    allDigital = false;
                    break;
                }
            }
            if (allDigital) {
                return [{ deliveryOption: 'Digital' }];
            }
        }
        if ((!empty(order) && 'eswDeliveryOptions' in order.custom && !empty(order.custom.eswDeliveryOptions))) {
            return JSON.parse(order.custom.eswDeliveryOptions);
        }
        return eswServiceHelper.getShippingRates(v2Flag, shopperCurrency);
    },
    /*
    * Get default currency for selected country and set currency
    * @return {string} - defaultCurrencyCode - payment Information
    */
    applyDefaultCurrencyForCountry: function () {
        let countryCode = this.getAvailableCountry(),
            selectedCountryCO = this.getCustomObjectDetails('ESW_COUNTRIES', countryCode),
            defaultCurrencyCode;

        if (selectedCountryCO) {
            defaultCurrencyCode = selectedCountryCO.getCustom().defaultCurrencyCode;
            if (empty(request.httpCookies['esw.currency']) && !empty(defaultCurrencyCode)) {
                this.createCookie('esw.currency', defaultCurrencyCode, '/');
            } else if (!empty(defaultCurrencyCode) && request.httpCookies['esw.currency'] !== null && request.httpCookies['esw.currency'].value !== defaultCurrencyCode) {
                this.updateCookieValue(request.getHttpCookies()['esw.currency'], defaultCurrencyCode);
            }
        }

        return defaultCurrencyCode;
    },
    /**
     * Get ESW Country Adjustments for localize country
     * @param {string} shopperCountry - shopperCountry
     * @returns {array} returns selected country adjustment
     */
    getESWCountryRoundingRules: function (shopperCountry) {
        try {
            let roundingModels = this.getPricingAdvisorData().roundingModels,
                country = !empty(shopperCountry) ? shopperCountry : request.httpCookies['esw.location'];
            let roundingModel = [];
            if (!empty(country) && !empty(roundingModels)) {
                roundingModel = roundingModels.filter(function (roundingModelObj) {
                    return roundingModelObj.deliveryCountryIso === country;
                });
            }
            return roundingModel;
        } catch (error) {
            logger.error('Error while getting rounding rules {0} {1}', error.message, error.stack);
        }
        return null;
    },
    /* eslint-disable no-undef */
    /* eslint-disable no-mixed-operators */
    getCheckoutSamplePayload: function () {
        return {
            contactDetails: [],
            retailerPromoCodes: [],
            lineItems: [
                {
                    quantity: 1,
                    estimatedDeliveryDateFromRetailer: null,
                    lineItemId: 1,
                    product: {
                        productCode: '69309284M-2',
                        upc: null,
                        title: 'Modern Striped Dress Shirt',
                        description: 'Modern Striped Dress Shirt',
                        productUnitPriceInfo: {
                            price: {
                                currency: 'EUR',
                                amount: '173.520'
                            },
                            discounts: []
                        },
                        imageUrl: null,
                        productUrl: null,
                        color: 'Blue',
                        size: '15L',
                        isNonStandardCatalogItem: false,
                        metadataItems: null,
                        isReturnProhibited: false
                    },
                    cartGrouping: 'Group 1',
                    metadataItems: null
                }
            ],
            shopperCurrencyIso: 'EUR',
            pricingSynchronizationId: 'PBVPBV_IE_abc87dc3-f921-407e-9dbf-ab2d3f5eed73',
            deliveryCountryIso: 'IE',
            retailerCheckoutExperience: {
                BaseUrl: null,
                ContinueShoppingUrl: null,
                BackToCartUrl: null,
                logoURL: null,
                metadataItems: [
                    {
                        Name: 'OrderConfirmationBase64EncodedAuth_TestOnly',
                        Value: '1 parameters'
                    },
                    {
                        Name: 'InventoryCheckBase64EncodedAuth_TestOnly',
                        Value: '1 parameters'
                    },
                    {
                        Name: 'InventoryCheckUri_TestOnly',
                        Value: URLUtils.https('EShopWorld-ValidateInventory').toString()
                    },
                    {
                        Name: 'OrderConfirmationUri_TestOnly',
                        Value: URLUtils.https('EShopWorld-Notify').toString()
                    }
                ]
            },
            shopperCheckoutExperience: {
                useDeliveryContactDetailsForPaymentContactDetails: true,
                emailMarketingOptIn: false,
                smsMarketingOptIn: false,
                registeredProfileId: null,
                shopperCultureLanguageIso: 'en-US',
                expressPaymentMethod: null,
                metadataItems: null,
                registration: {
                    showRegistration: false
                },
                sessionTimeout: 30
            },
            deliveryOptions: [
                {
                    deliveryOption: 'EXP2',
                    deliveryOptionOverridePriceInfo: {
                        price: {
                            currency: 'EUR',
                            amount: '35.000'
                        },
                        discounts: []
                    },
                    metadataItems: null
                }
            ],
            retailerCartId: '00006902'
        };
    },
    getCatalogServicePayload: function () {
        return {
            productCode: '2xi9orvams8',
            name: '8bgdmt42v5t',
            description: 'qk6hdfti0s',
            material: 'FABRIC 53% cotton, 21% polyester, 21% acrylic, 4% viscose, 1% polyester, lining 100% polyester',
            countryOfOrigin: 'IT',
            hsCode: '62043290',
            hsCodeRegion: 'EU',
            category: null,
            gender: null,
            ageGroup: null,
            size: null,
            weight: null,
            weightUnit: null,
            url: null,
            imageUrl: null,
            unitPrice: null,
            dangerousGoods: null,
            additionalProductCode: null,
            variantProductCode: null
        };
    },
    getRetailerBrandCode: function () {
        return Site.getCustomPreferenceValue('eswRetailerBrandCode');
    },
    getPackageFeedPayload: function () {
        return {
            brandCode: this.getRetailerBrandCode(),
            orderReference: 'ABC1234567890',
            packageReference: 'AAA1234567890',
            orderType: 'CHECKOUT',
            weight: {
                weight: 12.34,
                weightUnit: 'KG'
            },
            shippingDocumentationRequested: false,
            returnDocumentationRequested: false,
            shippingStatus: 'Complete',
            parentOrderReference: 'ABC1234567890',
            carrierId: 123,
            carrierReference: 'ABC1234567890',
            distributionCentre: 'USDC1',
            hubCode: 'AMS',
            additionalImportInformation: 'Additional Import Information',
            isBackOrder: false,
            dangerousGoods: false,
            consignee: {
                firstName: 'First Name',
                lastName: 'Last Name',
                address1: 'Address 1',
                address2: 'Address 2',
                address3: 'Address 3',
                city: 'City',
                postalCode: 'Post Code',
                poBox: 'PO Box 123',
                region: 'US',
                country: 'US',
                gender: 'Female',
                email: 'test@test.com',
                telephone: '0123456789',
                unit: 'Unit 456'
            },
            shippingInfo: {
                amount: 123.45,
                currency: 'USD'
            },
            dimensions: {
                dimHeight: '12.34',
                dimLength: '12.34',
                dimWidth: '12.34',
                dimWeight: '12.34',
                dimMeasurementUnit: 'INCH'
            },
            goodsDescription: 'Goods Description',
            serviceLevel: 'POST',
            packageItems: [
                {
                    productCode: 'ABC1234567890',
                    lineItemId: 1,
                    quantity: 1,
                    productDescription: 'Product Description',
                    productCustomsDescription: 'US',
                    countryOfOrigin: 'US',
                    weight: {
                        weight: 12.34,
                        weightUnit: 'KG'
                    },
                    unitPrice: {
                        amount: 123.45,
                        currency: 'USD'
                    },
                    hsCode: 'ABC123456',
                    fta: false,
                    dangerousGoods: false,
                    serialNumber: 'ABC123456',
                    warrantyId: 'ABC123456'
                }
            ],
            additionalCarrierData: {
                additionalCarrierData1: 'Additional Carrier Data 1',
                additionalCarrierData2: 'Additional Carrier Data 2',
                additionalCarrierData3: 'Additional Carrier Data 3',
                additionalCarrierData4: 'Additional Carrier Data 4',
                additionalCarrierData5: 'Additional Carrier Data 5'
            },
            palletId: 'ABC123456',
            metadata: {}
        };
    },
    /**
     * Checks the basket for restricted products and sets session/error message if found.
     * Iterates through all product line items in the basket and checks if any product is restricted
     * using the isProductRestricted method. If a restricted product is found, sets privacy variables
     * (eswProductRestricted, restrictedProductID).
     *
     * @param {dw.order.Basket} basket - The current user's basket
     * @returns {boolean} true if a restricted product is found, false otherwise
     */
    handleRestrictedProductsInBasket: function (basket) {
        if (!basket) return false;
        let productLineItems = basket.productLineItems.toArray();
        for (let i = 0; i < productLineItems.length; i++) {
            let cartProduct = productLineItems[i].product;
            let eswHelper = require('*/cartridge/scripts/helper/eswHelper').getEswHelper();
            if (cartProduct && eswHelper.isProductRestricted(cartProduct.custom)) {
                session.privacy.eswProductRestricted = true;
                session.privacy.restrictedProductID = cartProduct.ID;
                return true;
            }
        }
        return false;
    },
    /**
     * Returns the correct ESW Catalog service name based on the current upload method.
     * @param {string} uploadMethod - The upload method (e.g., Constants.API or Constants.SFTP)
     * @returns {string|null} Service name for monitoring (from Constants.js) or null if unknown.
     */
    getCatalogServiceName: function (uploadMethod) {
        if (uploadMethod === Constants.API) {
            return 'ESWCatalogService';
        } else if (uploadMethod === Constants.SFTP) {
            return 'ESWSFTP';
        }
        return null;
    },
    /**
     * Returns the current date formatted as 'dd MMMM yyyy HH:mm:ss'.
     * @returns {string} Formatted current date string
     */
    getCurrentFormattedDate: function () {
        let StringUtils = require('dw/util/StringUtils');
        let now = new Date();
        return StringUtils.formatCalendar(new dw.util.Calendar(now), 'dd MMMM yyyy HH:mm:ss');
    },
    /**
     * Checks if a service is job-related (used for health check jobs, not for BM monitoring)
     * @param {string} serviceName - The name of the service
     * @returns {boolean} True if job-related, false otherwise
     */
    isJobRelatedService: function (serviceName) {
        let jobServices = [
            'EswGetJwksService',
            'EswPackageV4Service',
            'EswGetAsnPackage',
            'EswPriceFeedService',
            'ESWCatalogService',
            'ESWSFTP'
        ];
        return jobServices.indexOf(serviceName) !== -1;
    },
    /**
     * Checks if a service is ocapi mock call (used for health check jobs, not for BM monitoring)
     * @param {string} serviceName - The name of the service
     * @returns {boolean} True if job-related, false otherwise
     */
    isMockServiceCallled: function (serviceName) {
        let jobServices = [
            'EswOcapiService'
        ];
        return jobServices.indexOf(serviceName) !== -1;
    },
    /**
     * Checks if a feature/service is enabled for a given service name
     * @param {string} serviceName - The name of the service
     * @returns {boolean} True if feature is enabled, false otherwise
     */
    isNonJobServiceEnabled: function (serviceName) {
        switch (serviceName) {
            case 'EswCheckoutV3Service.SFRA':
            case 'EswCheckoutV2Service.SFRA':
                return this.getCheckoutServiceName() === serviceName;
            case 'EswOAuthService':
                return this.getClientID() && this.getClientSecret();
           case 'EswOcapiService':
                return this.isEswEnabledEmbeddedCheckout();
            default:
                return false;
        }
    },
    /**
     * Update services last execution time
     * @param {string} serviceName - serviceName
     */
    updateServiceLastExecuted: function (serviceName) {
        try {
            const eswServices = require('*/cartridge/scripts/helper/eswServices.js');
            let CustomObjectMgr = require('dw/object/CustomObjectMgr');
            let eswServicesObj,
                eswServicesExecutionObj,
                serviceUrl;
            let eswIntegrationMonitoring = CustomObjectMgr.getCustomObject('ESW_INTEGRATION_MONITORING', 'ESW_INTEGRATION_MONITORING');
            Transaction.wrap(function () {
                if (eswIntegrationMonitoring) {
                    eswServicesObj = eswIntegrationMonitoring.getCustom().eswServices;
                } else {
                    eswIntegrationMonitoring = CustomObjectMgr.createCustomObject('ESW_INTEGRATION_MONITORING', 'ESW_INTEGRATION_MONITORING');
                }
            });
            try {
                serviceUrl = eswServices.getLastExecutedServiceUrl(serviceName);
            } catch (error) {
                logger.error('Error while getting service url {0} {1}', error.message, error.stack);
            }
            if (!empty(eswServicesObj)) {
                eswServicesExecutionObj = JSON.parse(eswServicesObj);
                if (typeof eswServicesExecutionObj !== 'object' || Array.isArray(eswServicesExecutionObj)) {
                    eswServicesExecutionObj = {};
                }
            } else {
                eswServicesExecutionObj = {};
            }

            // Always overwrite the entry for serviceName (no duplication possible)
            eswServicesExecutionObj[serviceName] = {
                serviceUrl: serviceUrl,
                inUse: true,
                lastExecuted: this.getCurrentFormattedDate(),
                isJobRelated: this.isJobRelatedService(serviceName)
            };

            Transaction.wrap(function () {
                if (eswIntegrationMonitoring) {
                    eswIntegrationMonitoring.getCustom().eswServices = JSON.stringify(eswServicesExecutionObj);
                }
            });
        } catch (error) {
            logger.error('Error while adding last execution service time {0} {1}', error.message, error.stack);
        }
    },
    /**
     * Get Integration monitoring report
     * @returns {Object} monitoring report object
     */
    getEswMonitoringReport: function () {
        let Resource = require('dw/web/Resource');
        let response = {
            configReport: '',
            eswServices: ''
        };
        try {
            let integrationMonitoringObjectId = Resource.msg('esw.integration.monitoring', 'esw', null);
            let integrationMonitoringObject = this.getCustomObjectDetails(integrationMonitoringObjectId, integrationMonitoringObjectId);
            if (!empty(integrationMonitoringObject)) {
                let configReport = 'configReport' in integrationMonitoringObject.getCustom() ? JSON.parse(integrationMonitoringObject.getCustom().configReport) : null;
                // Prevent nested EswIntegrationMonitoringReport
                if (configReport && configReport.customObjects && configReport.customObjects.EswIntegrationMonitoringReport) {
                    delete configReport.customObjects.EswIntegrationMonitoringReport;
                }
                response.configReport = configReport;
                response.eswServices = 'eswServices' in integrationMonitoringObject.getCustom() ? JSON.parse(integrationMonitoringObject.getCustom().eswServices) : null;
            }
            return response;
        } catch (error) {
            logger.error('Error while getting integration monitoring report object {0} {1}', error.message, error.stack);
        }
        return response;
    },
    setCurrencyISO: function (localizeObj) {
        let currencyIso;
        if (this.isEswEnabledSparkPricingConversion()) {
            currencyIso = this.getBaseCurrency();
        } else if (!empty(localizeObj)) {
            currencyIso = localizeObj.localizeCountryObj.currencyCode;
        } else {
            currencyIso = !empty(session.privacy.fxRate) ? JSON.parse(session.privacy.fxRate).toShopperCurrencyIso : session.getCurrency().currencyCode;
        }
        return currencyIso;
    },
    applySparkClassToDom: function (className) {
        if(this.isEswEnabledSparkPricingConversion()){
            const sparkHelper = require('*/cartridge/scripts/helper/eswSparkHelper');
            return sparkHelper.applySparkClassToDom(className);
        }
        return '';
    },
    // Split the token into chunks
    splitAccessToken: function(accessToken, chunkLength) {
        let parts = [];
        for (let i = 0; i < accessToken.length; i += chunkLength) {
            parts.push(accessToken.slice(i, i + chunkLength));
        }
        return parts;
    },
    /**
     * Extracts the country code from request parameters or body.
     * Supports both headless (country-code) and PWA (locale) architectures.
     * @param {dw.system.Request} request - The SFCC request object
     * @returns {string|null} Country code (e.g., 'US', 'IE') or null if not found
     */
    getHeadlessLocale: function(request) {
        let locale = null;
        // c_country header is forwarded by SCAPI and takes highest priority
        let eswCountryHeader = request.httpHeaders.get('c_country');
        if (!empty(eswCountryHeader)) {
            return eswCountryHeader;
        }
        // First, try to get from query parameters
        let httpParams = request.httpParameterMap;
        // Check for headless architecture (country-code parameter)
        if (!empty(httpParams.get('country-code'))) {
            locale = httpParams.get('country-code').value;
        }
        // Check for PWA architecture (locale parameter)
        if (empty(locale) && !empty(httpParams.get(Constants.LOCALE_QUERY_PARAM))) {
            let fullLocale = httpParams.get(Constants.LOCALE_QUERY_PARAM).value;
            // Extract country code from locale format (e.g., 'en_US' -> 'US', 'en-IE' -> 'IE')
            locale = this.getLocaleCountry(fullLocale);
        }
        // If still not found and request is not GET, check request body
        if (empty(locale) && request.httpMethod !== 'GET') {
            try {
                let requestBody = request.httpParameterMap.requestBodyAsString;
                if (!empty(requestBody)) {
                    let bodyObj = JSON.parse(requestBody);
                    // Check for country-code in body
                    if (bodyObj['country-code']) {
                        locale = bodyObj['country-code'];
                    }
                    // Check for locale in body
                    else if (bodyObj.locale) {
                        locale = this.getLocaleCountry(bodyObj.locale);
                    }
                }
            } catch (e) {
                logger.error('getHeadlessLocale: Failed to parse request body - {0}', e.message);
            }
        }
        return locale;
    },
    /**
     * verify if session customer authorized to access order
     * @param {object} order - dw.order object
     * @returns {boolean} - authorized
     */
    isCustomerAuthorizedToAccessOrder: function(order) {
        try {
            let isAuthorized = false;
            if (customer.authenticated && customer.profile &&
                order.customer.profile &&
                order.customer.profile.customerNo === customer.profile.customerNo) {
                isAuthorized = true;
            }
            if (!isAuthorized && !order.customer.profile && 'userSessionID' in session.custom && session.custom.userSessionID  === session.sessionID) {
                isAuthorized = true;
            }
            return isAuthorized;
        } catch (error) {
            logger.error('Error while fetch order authorization {0} {1}', error.message, error.stack);
            return false;
        }
    },
    /**
     * Checks if the cart contains only digital products.
     * @returns {boolean} True if all products in the cart are digital, false otherwise.
     */
    isOnlyDigitalProductsInCart: function (currentDwBasket) {
        let BasketMgr = require('dw/order/BasketMgr');
        let currentBasket = empty(currentDwBasket) ? BasketMgr.getCurrentBasket() : currentDwBasket;
        if (!this.getEShopWorldModuleEnabled() || !currentBasket) return false;
        let allDigital = true;
        let productLineItems = currentBasket ? currentBasket.productLineItems.toArray() : [];
        for (let i = 0; i < productLineItems.length; i++) {
            let cartProduct = productLineItems[i].product;
            if (cartProduct && cartProduct.custom.eswIsDigitalProduct !== true) {
                allDigital = false;
                break;
            }
        }
        return allDigital;
    },
    /**
     * Extracts the base URL from a full URL string, including the protocol and trailing slash.
     * @param {string} urlString - The full URL string to extract the base URL from.
     * @returns {string} - The base URL including the protocol and trailing slash.
     */
    getBaseUrl: function (urlString) {
        if (!urlString) {
            return '';
        }
        
        let protocolIndex = urlString.indexOf('://');
        if (protocolIndex === -1) {
            return '';
        }

        // Find the first slash after the "://"
        let slashIndex = urlString.indexOf('/', protocolIndex + 3);
        
        if (slashIndex !== -1) {
            return urlString.substring(0, slashIndex + 1);
        }

        // If there is no trailing slash (e.g. "https://domain.com")
        return urlString + '/';
    }
};
module.exports = {
    getEswHelper: getEswHelper
};
