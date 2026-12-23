/* eslint-disable no-param-reassign */
/* eslint-disable no-restricted-syntax */
/* eslint-disable guard-for-in */
'use strict';

// API Includes
const Logger = require('dw/system/Logger');
const Site = require('dw/system/Site').getCurrent();
const eswCoreService = require('*/cartridge/scripts/services/EswCoreService').getEswServices();
const eswHelper = require('*/cartridge/scripts/helper/eswCoreHelper').getEswHelper;
const eswServiceHelper = require('*/cartridge/scripts/helper/serviceHelper');
const pricingHelper = require('*/cartridge/scripts/helper/eswPricingHelper').eswPricingHelper;
const Constants = require('*/cartridge/scripts/util/Constants');

// Private Methods
const CheckoutRequestBuilder = {
    getPwaUrl: function () {
        return Site.getCustomPreferenceValue('eswHeadlessSiteUrl');
    },
    /**
     * Get PWA shopper url
     * @param {string} countryCode - country code or full locale (eg. en-IE or en_IE)
     * @returns {string} - PWA shopper url
     */
    getPwaShopperUrl: function (countryCode) {
        let baseUrl = this.getPwaUrl();
        if (!empty(countryCode)) {
            // If a full locale is provided (contains '-' or '_'), convert to dash format
            // Otherwise treat as a plain country code and lowercase it
            if (countryCode.indexOf('-') !== -1 || countryCode.indexOf('_') !== -1) {
                countryCode = countryCode.replace('_', '-');
            } else {
                countryCode = countryCode.toLowerCase();
            }
                // Normalize slashes between baseUrl and countryCode without altering the protocol (e.g. https://)
                baseUrl = baseUrl.replace(/\/+$/, '') + '/' + countryCode.replace(/^\/+/, '');
        }
        return baseUrl;
    },
    /**
     * function to get the Checkout metadata Items
     * @param {string} shopperLocale - LanguageISOCode of the shopper (current locale)
     * @returns {Object} - the metadataItems Array
     */
    getRetailerCheckoutMetadataItems: function (shopperLocale) {
        const URLUtils = require('dw/web/URLUtils');
        const Constants = require('*/cartridge/scripts/util/Constants.js');
        const eswCoreApiHelper = require('*/cartridge/scripts/helper/eswCoreApiHelper');
        let isPwaMappingEnabled = [Constants.PWA_MAPPING_MODE, Constants.SFNEXT_MAPPING_MODE].includes(eswCoreApiHelper.headlessSiteMappingValue());
        let metadataItems = eswHelper.getMetadataItems(),
            currentInstance = eswHelper.getSelectedInstance(),
            obj = {},
            arr = [],
            i = 0;
        for (let item in metadataItems) {
            let metadataItem = metadataItems[item];
            i = metadataItem.indexOf('|');
            if (currentInstance === 'production' && (metadataItem.indexOf('OrderConfirmationBase64EncodedAuth') !== -1 || metadataItem.indexOf('OrderConfirmationUri') !== -1)) {
                continue; // eslint-disable-line no-continue
            } else {
                if (!eswHelper.getEnableInventoryCheck() && (metadataItem.indexOf('InventoryCheckUri') !== -1 || metadataItem.indexOf('InventoryCheckBase64EncodedAuth') !== -1)) {
                    // eslint-disable-next-line no-continue
                    continue;
                }
                obj.Name = metadataItem.substring(0, i);
                if (metadataItem.indexOf('OrderConfirmationBase64EncodedAuth') !== -1 && eswHelper.getBasicAuthEnabled() && !empty(eswHelper.getBasicAuthPassword())) {
                    obj.Value = eswHelper.encodeBasicAuth();
                } else if (metadataItem.indexOf('OrderConfirmationUri') !== -1) {
                    let orderConfirmationUri;
                    if (isPwaMappingEnabled && !eswHelper.isEswEnabledEmbeddedCheckout()) {
                        orderConfirmationUri = eswHelper.getBaseUrl(eswHelper.getEswHeadlessSiteUrl())
                            + Constants.PROCESS_ESW_ORDER_CONFIRMATION_ENDPOINT
                            + '?siteId=' + encodeURIComponent(Site.ID);
                    } else {
                        let httpsUrl = URLUtils.https(new dw.web.URLAction(metadataItem.substring(i + 1), Site.ID, shopperLocale));
                        orderConfirmationUri = httpsUrl.toString();
                    }
                    Logger.info('Order Confirmation URL: {0}', orderConfirmationUri);
                    obj.Value = orderConfirmationUri;
                } else if (metadataItem.indexOf('InventoryCheckUri') !== -1) {
                    let inventoryCheckUri;
                    if (isPwaMappingEnabled && !eswHelper.isEswEnabledEmbeddedCheckout()) {
                        inventoryCheckUri = eswHelper.getBaseUrl(eswHelper.getEswHeadlessSiteUrl())
                            + Constants.VALIDATE_INVENTORY_ENDPOINT
                            + '?siteId=' + encodeURIComponent(Site.ID);
                    } else {
                        let httpsUrl = URLUtils.https(new dw.web.URLAction(metadataItem.substring(i + 1), Site.ID, shopperLocale));
                        inventoryCheckUri = httpsUrl.toString();
                    }
                    Logger.info('Inventory URL: {0}', inventoryCheckUri);
                    obj.Value = inventoryCheckUri;
                } else {
                    obj.Value = metadataItem.substring(i + 1);
                }
            }
            arr.push(obj);
            obj = {};
        }
        return arr;
    },
    /**
     * function to get the additional PWA expansion pairs
     * @param {string} shopperLocale - LanguageISOCode of the shopper (current locale)
     * @param {string} shopperCountry - Shopper selected localize country
     * @returns {Object} - expansion pairs in JSON format
     */
    getPWAExpansionPairs: function (shopperLocale, shopperCountry) {
        let urlExpansionPairs = eswHelper.getPwaUrlExpansionPairs(),
            pwaSiteMainUrl = this.getPwaShopperUrl(shopperLocale),
            i = 0,
            obj = {};
        if (empty(urlExpansionPairs) || !urlExpansionPairs.length) {
            obj.metadataItems = this.getRetailerCheckoutMetadataItems(shopperLocale);
            return obj;
        }
        for (let index in urlExpansionPairs) {
            i = urlExpansionPairs[index].indexOf('|');
            let actionURL = urlExpansionPairs[index].split('|')[1];
            if (actionURL.substring(0, 4).toLowerCase() === 'http') {
                obj[urlExpansionPairs[index].substring(0, i)] = actionURL.replace(/{countryCode}+/g, !empty(shopperCountry) ? shopperCountry.toLowerCase() : '');
            } else {
                obj[urlExpansionPairs[index].substring(0, i)] = pwaSiteMainUrl + '/' + urlExpansionPairs[index].substring(i + 1);
            }

            if(urlExpansionPairs[index].split('|')[0].indexOf('InventoryCheckFailurePageUrl') !== -1) {
                obj[urlExpansionPairs[index].substring(0, i)]+= '?error=inventoryCheckFailure';
            }
        }
        obj.metadataItems = this.getRetailerCheckoutMetadataItems(shopperLocale);
        return obj;
    },
    /**
     * Composes the request body for PreOrder/ Checkout API call
     * @param {Object} order - Order API object
     * @param {string} shopperCountry - countryCode of the shopper
     * @param {string} shopperCurrency - currencyCode of the shopper
     * @param {string} shopperLocale - LanguageISOCode of the shopper (current locale)
     * @returns {Object} - request body JSON
     */
    composeRequestBody: function (order, shopperCountry, shopperCurrency, shopperLocale) {
        let bodyJSON = eswServiceHelper.preparePreOrder(order, shopperCountry, shopperCurrency, shopperLocale);
        // Initialize retailerCheckoutExperience metadataItems array before pushing auth token parts
        if (!('metadataItems' in bodyJSON.retailerCheckoutExperience) || empty(bodyJSON.retailerCheckoutExperience.metadataItems)) {
            bodyJSON.retailerCheckoutExperience.metadataItems = [];
        }
        if (request.isSCAPI()) {
            bodyJSON.retailerCheckoutExperience = this.getPWAExpansionPairs(shopperLocale, shopperCountry);
        }
        if (eswHelper.isEswEnabledEmbeddedCheckout()) {
            let eswRetailerCartId = order.UUID + '__' + Date.now();
            bodyJSON.retailerCartId = eswRetailerCartId.substring(0, 99);
            if (!('metadataItems' in bodyJSON.shopperCheckoutExperience) || empty(bodyJSON.shopperCheckoutExperience.metadataItems)) {
                bodyJSON.shopperCheckoutExperience.metadataItems = [];
            }
            if (request.isSCAPI()) {
                let splittedAccessToken = eswHelper.splitAccessToken(order.custom.eswPreOrderRequest, 1000);
                splittedAccessToken.forEach((part, index) => {
                    bodyJSON.retailerCheckoutExperience.metadataItems.push({
                        name: `accessTokenParted${index + 1}`,
                        value: part
                    });
                });
            } else {
                let splittedAccessToken = eswHelper.splitAccessToken(request.httpHeaders.authorization, 1000);

                splittedAccessToken.forEach((part, index) => {
                    bodyJSON.retailerCheckoutExperience.metadataItems.push({
                        name: `authorizationParted${index + 1}`,
                        value: part
                    });
                });
            }

        } else {
            bodyJSON.retailerCartId = order.orderNo;
            bodyJSON.retailerCheckoutExperience.metadataItems.push({
                name: 'SecureOrderToken',
                value: order.getOrderToken()
            });
        }
        if (!('registration' in bodyJSON.shopperCheckoutExperience) || empty(bodyJSON.shopperCheckoutExperience.registration)) {
            let registration = {};
            const Site = require('dw/system/Site').getCurrent();
            let siteId = Site.getID();
            let URLUtils = require('dw/web/URLUtils');
            bodyJSON.shopperCheckoutExperience.registration = {};
            let eswCheckoutRegisterationEnabled = eswHelper.isCheckoutRegisterationEnabled();
            if (eswCheckoutRegisterationEnabled && !customer.authenticated) {
                registration[Constants.IS_REGISTERATION_NEEDED_NAME] = Constants.IS_REGISTERATION_NEEDED_VALUE;
                if (request.isSCAPI()) {
                    registration[Constants.REGISTERATION_URL_NAME] = URLUtils.https(Constants.REGISTERATION_PWA_URL_VALUE).toString();
                    registration[Constants.REGISTERATION_URL_NAME] += '?retailerCartId=' + bodyJSON.retailerCartId;
                } else {
                    if (siteId === Constants.SITE_GENESIS_SITE_ID) {
                        registration[Constants.REGISTERATION_URL_NAME] = URLUtils.https(Constants.REGISTERATION_URL_VALUE_HEADLESS_SG).toString();
                    } else {
                        registration[Constants.REGISTERATION_URL_NAME] = URLUtils.https(Constants.REGISTERATION_URL_VALUE_HEADLESS_SFRA).toString();
                    }
                    registration[Constants.REGISTERATION_URL_NAME] += '?retailerCartId=' + bodyJSON.retailerCartId;
                }
            } else {
                registration[Constants.IS_REGISTERATION_NEEDED_NAME] = false;
            }
            bodyJSON.shopperCheckoutExperience.registration = registration;
        }
        return bodyJSON;
    },
    /**
     * Service Checkout (Pre-order) version 2 request definition
     * @returns {Object} - Service Object
     */
    getPreorderServiceV2: function () {
        const eswLogHelper = require('*/cartridge/scripts/helper/eswLogHelper');
        let preorderCheckoutServiceName = eswHelper.getCheckoutServiceName();
        let shopperCountry = eswHelper.getHeadlessLocale(request);
        let preorderServicev2 = dw.svc.LocalServiceRegistry.createService(preorderCheckoutServiceName, {
            createRequest: function (service, params) {
                let bearerToken = 'Bearer ' + params.eswOAuthToken;
                service.addHeader('Content-Type', 'application/json');
                service.addHeader('Authorization', bearerToken);
                // eslint-disable-next-line no-param-reassign
                service.URL = (!empty(eswHelper.getRussianStorageDataUrl()) && shopperCountry === 'RU') ? eswHelper.getRussianStorageDataUrl() : service.URL;
                service.setRequestMethod('post');
                eswHelper.eswInfoLogger('Esw Checkout/ Pre Order Request', eswLogHelper.sanitizeLogMessage(params.requestBody));
                return params.requestBody;
            },
            parseResponse: function (service, listOutput) {
                eswHelper.eswInfoLogger('Esw Checkout/ Pre Order Response', eswLogHelper.sanitizeLogMessage(listOutput.text));
                return listOutput.text;
            },
            filterLogMessage: function (message) {
                return eswLogHelper.sanitizeLogMessage(message);
            },
            getRequestLogMessage: function (serviceRequest) {
                return eswLogHelper.sanitizeLogMessage(serviceRequest);
            },
            getResponseLogMessage: function (serviceResponse) {
                return eswLogHelper.sanitizeLogMessage(serviceResponse.text);
            }
        });
        return preorderServicev2;
    }
};

/**
 * Handles Checkout (PreOrder) V2 Prerequisites, prepares checkout service request and calls it.
 * @param {Object} order - Order API object
 * @param {string} shopperCountry - countryCode of the shopper
 * @param {string} shopperCurrency - currencyCode of the shopper
 * @param {string} shopperLocale - LanguageISOCode of the shopper (current locale)
 * @returns {Object} - result/ response
 */
function callEswCheckoutAPI(order, shopperCountry, shopperCurrency, shopperLocale) {
    let result = null;
    try {
        let oAuthObj = eswCoreService.getOAuthService(),
            preorderServiceObj = CheckoutRequestBuilder.getPreorderServiceV2();

        let formData = {
            grant_type: 'client_credentials',
            scope: 'checkout.preorder.api.all'
        };
        formData.client_id = eswHelper.getClientID();
        formData.client_secret = eswHelper.getClientSecret();

        let oAuthResult = oAuthObj.call(formData);
        if (oAuthResult.status === 'ERROR' || empty(oAuthResult.object)) {
            Logger.error('ESW checkout authentication failed');
            eswHelper.eswInfoLogger('callEswCheckoutAPI auth issue Error', '401');
            return null;
        }

        let requestBody = CheckoutRequestBuilder.composeRequestBody(order, shopperCountry, shopperCurrency, shopperLocale);
        if (eswHelper.isEswSelfHostedOcEnabled()) {
            const selfHostedOcHelper = require('*/cartridge/scripts/helper/eswSelfHostedOcHelper');
            // For PWA/SCAPI we must pass the full shopper locale (e.g. en-IE) so PWA URLs are built correctly.
            let selfHostedOcMetadata = selfHostedOcHelper.getEswSelfhostedPreOrderMetadata(requestBody.retailerCartId, request.isSCAPI() ? shopperLocale : null);
            if (!empty(selfHostedOcMetadata)) {
                requestBody.retailerCheckoutExperience.metadataItems.push({
                    Name: selfHostedOcMetadata.metadataName,
                    Value: selfHostedOcMetadata.metadataValue
                });
            }
        }
        eswHelper.validatePreOrder(requestBody);

        result = preorderServiceObj.call({
            eswOAuthToken: JSON.parse(oAuthResult.object).access_token,
            requestBody: JSON.stringify(requestBody)
        });
    } catch (error) {
        eswHelper.eswInfoLogger('callEswCheckoutAPI Error', '[REDACTED]');
    }
    return result;
}

/**
 * Handles ESW Faux Basket Attribute to Create Order in SFCC for ESW Checkout (PreOrder) V2 Prerequisites.
 * @param {Object} basket - Basket API object
 * @param {Object} localizeObj - Localize Object
 * @param {Object} conversionPrefs - Fx rates and country adjustments
 */
function setEswBasketAttributes(basket, localizeObj, conversionPrefs) {
    if (basket.productQuantityTotal <= 0) {
        return;
    }
    let lineItemItr = basket.allProductLineItems.iterator();
    let lineItemId = 1;
    while (lineItemItr.hasNext()) {
        let productItem = lineItemItr.next();
        localizeObj.applyRoundingModel = 'true';
        let eswUnitPriceWithRounding = pricingHelper.getConvertedPrice(Number(productItem.basePrice.value), localizeObj, conversionPrefs);
        localizeObj.applyRoundingModel = 'false';
        let eswUnitPriceWithoutRounding = pricingHelper.getConvertedPrice(Number(productItem.basePrice.value), localizeObj, conversionPrefs);

        productItem.custom.eswUnitPrice = eswUnitPriceWithRounding;
        productItem.custom.eswDeltaRoundingValue = eswUnitPriceWithRounding - eswUnitPriceWithoutRounding;
        productItem.custom.eswLineItemId = lineItemId++;
    }
    let shippingAddress = eswServiceHelper.getShipmentShippingAddress(basket.getDefaultShipment());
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

/**
 * Handles ESW Faux Basket Attribute to Create Order in SFCC for ESW Checkout (PreOrder) V2 Prerequisites.
 * @param {Object} order - Order API object
 * @param {Object} localizeObj - Localize Object
 * @param {Object} conversionPrefs - Fx rates and country adjustments
 */
function setEswOrderAttributes(order, localizeObj, conversionPrefs) {
    let PaymentMgr = require('dw/order/PaymentMgr');
    order.paymentInstruments[0].paymentTransaction.paymentProcessor = PaymentMgr.getPaymentMethod(order.paymentInstruments[0].getPaymentMethod()).getPaymentProcessor();
    if (!empty(conversionPrefs.selectedFxRate)) {
        let isFixedPriceCountry = eswHelper.getFixedPriceModelCountries().filter(function (country) {
            return country.value === localizeObj.localizeCountryObj.countryCode;
        });
        if (empty(isFixedPriceCountry)) {
            if(order.custom && 'eswFxrate' in order.custom) {
                order.custom.eswFxrate = Number(conversionPrefs.selectedFxRate[0].rate).toFixed(4);
            }
        } else {
            let defaultCurrencyCode = localizeObj.localizeCountryObj.currencyCode,
                overridePricebooks = eswHelper.getOverridePriceBooks(localizeObj.localizeCountryObj.countryCode);
            if (overridePricebooks.length > 0 && defaultCurrencyCode !== eswHelper.getPriceBookCurrency(overridePricebooks[0])) {
                if(order.custom && 'eswFxrate' in order.custom) {
                    order.custom.eswFxrate = Number(conversionPrefs.selectedFxRate[0].rate).toFixed(4);
                }
            }
        }
    }
    let orderDiscount = eswHelper.getOrderDiscountHL(order, localizeObj, conversionPrefs);
    if (order instanceof dw.order.Order && !empty(orderDiscount) && typeof orderDiscount === 'object' && !empty(orderDiscount.value) && orderDiscount.value > 0) {
        order.custom.eswShopperCurrencyTotalOrderDiscount = orderDiscount.value;
    }
}

/**
 * Handles to set override shipping methods and rates for ESW Checkout (PreOrder) V2 Prerequisites.
 * @param {Object} order - Order API object
 * @param {Object} localizeObj - Localize Object
 * @param {Object} conversionPrefs - Fx rates and country adjustments
 */
function setOverrideShippingMethods(order, localizeObj, conversionPrefs) {
    let currencyExponent = 2;
    if (!empty(order) && !empty(conversionPrefs) && 'selectedRoundingRule' in conversionPrefs) {
        currencyExponent = conversionPrefs.selectedRoundingRule[0].currencyExponent;
    }
    try {
        let cart = order,
            eswHelperHL = require('*/cartridge/scripts/helper/eswHelperHL'),
            eswServiceHelperV3 = require('*/cartridge/scripts/helper/serviceHelperV3'),
            shopperCountry = localizeObj.localizeCountryObj.countryCode,
            currencyIso = localizeObj.localizeCountryObj.currencyCode,
            shippingOverrides = eswHelper.getOverrideShipping(),
            shippingRates = [],
            shippingRateToMethodIDMap = {},
            shippingRate = {},
            discountObj = {},
            shippingMethod = null,
            isOverrideCountry;
        let originalShippingMethodID = !empty(cart.defaultShipment) && !empty(cart.defaultShipment.shippingMethod)
            ? cart.defaultShipment.shippingMethod.ID
            : null;
        let preorderCheckoutServiceName = eswHelper.getCheckoutServiceName();
        let v2Flag = true;
        if (preorderCheckoutServiceName.indexOf('EswCheckoutV3Service') !== -1) {
            v2Flag = false;
        }
        if (shippingOverrides.length > 0) {
            isOverrideCountry = JSON.parse(shippingOverrides).filter(function (item) {
                return item.countryCode === shopperCountry;
            });
        }
        if (!empty(isOverrideCountry)) {
            if (!empty(isOverrideCountry[0].shippingMethod.ID)) {
                localizeObj.applyRoundingModel = 'true';
                localizeObj.applyCountryAdjustments = 'false';
                if (request.isSCAPI()) {
                    let selectedCountryDetail = eswHelper.getSelectedCountryDetail(localizeObj.localizeCountryObj.countryCode);
                    let isFixedPriceCountry = selectedCountryDetail ? selectedCountryDetail.isFixedPriceModel : false;
                    if (!isFixedPriceCountry) {
                        currencyIso = eswHelper.setCurrencyISO(localizeObj);
                    }
                }
                let isConversionDisabled = 'disableConversion' in isOverrideCountry[0] && isOverrideCountry[0].disableConversion === 'true';
                let shippingMethodIDs = isOverrideCountry[0].shippingMethod.ID;
                let applicableShippingMethodIDs = require('dw/order/ShippingMgr')
                    .getShipmentShippingModel(cart.defaultShipment)
                    .getApplicableShippingMethods()
                    .toArray()
                    .map(function (method) {
                        return method.ID;
                    });
                let shouldRestoreOriginalShippingMethod = originalShippingMethodID &&
                    shippingMethodIDs.indexOf(originalShippingMethodID) !== -1 &&
                    applicableShippingMethodIDs.indexOf(originalShippingMethodID) !== -1;
                for (let rate in shippingMethodIDs) {
                    let methodIDToCalculate = shippingMethodIDs[rate];
                    shippingMethod = eswHelperHL.applyShippingMethod(cart, methodIDToCalculate, shopperCountry, false);
                    if (shippingMethod != null && cart.adjustedShippingTotalPrice.valueOrNull != null) {
                        discountObj = eswServiceHelperV3.getDeliveryDiscounts(cart, isConversionDisabled, localizeObj, conversionPrefs);
                        let adjustedShippingCost = (isConversionDisabled || cart.adjustedShippingTotalPrice.value === 0) ? cart.adjustedShippingTotalPrice.value : pricingHelper.getConvertedPrice(Number(cart.adjustedShippingTotalPrice), localizeObj, conversionPrefs);
                        if (!v2Flag) {
                            shippingRate = {
                                deliveryOption: shippingMethod.displayName,
                                deliveryOptionOverridePriceInfo: {
                                    price: {
                                        currency: currencyIso,
                                        amount: discountObj.finalPrice.toFixed(currencyExponent)
                                    },
                                    discounts: discountObj.ShippingDiscounts
                                },
                                metadataItems: null
                            };
                        } else {
                            shippingRate = {
                                deliveryOption: shippingMethod.displayName,
                                ShopperCurrencyOveridePriceInfo: {
                                    Title: 'SCOPI_Title',
                                    Description: 'SCOPI_Description',
                                    Price: currencyIso + adjustedShippingCost
                                },
                                MetadataItems: null
                            };
                        }
                        shippingRates.push(shippingRate);
                        shippingRateToMethodIDMap[shippingRates.length - 1] = methodIDToCalculate;
                    }
                    let methodIDToRestore = shouldRestoreOriginalShippingMethod
                        ? originalShippingMethodID
                        : !empty(shippingRates)
                            ? shippingRates[0].deliveryOption
                            : null;
                    let restoreIsNotifyReq = shouldRestoreOriginalShippingMethod ? false : true;
                    shippingMethod = methodIDToRestore
                        ? eswHelperHL.applyShippingMethod(cart, methodIDToRestore, shopperCountry, restoreIsNotifyReq)
                        : null;
                    localizeObj.applyCountryAdjustments = 'true';
                }
                if (!empty(originalShippingMethodID) && !empty(shippingRates) && shippingRates.length > 1) {
                    let selectedRateIndex = -1;
                    for (let i = 0; i < shippingRates.length; i++) {
                        if (shippingRateToMethodIDMap[i] === originalShippingMethodID) {
                            selectedRateIndex = i;
                            break;
                        }
                    }
                    if (selectedRateIndex > 0) {
                        let selectedRate = shippingRates.splice(selectedRateIndex, 1)[0];
                        shippingRates.unshift(selectedRate);
                    }
                }
                cart.custom.eswDeliveryOptions = JSON.stringify(shippingRates);
            } else if (!empty(cart.defaultShipment) && !empty(cart.defaultShipment.shippingPriceAdjustments)) {
                for (let i in cart.defaultShipment.shippingPriceAdjustments) {
                    let adjustment = cart.defaultShipment.shippingPriceAdjustments[i];
                    if (adjustment.appliedDiscount.type === dw.campaign.Discount.TYPE_FREE) {
                        discountObj = eswServiceHelperV3.getDeliveryDiscounts(cart, false, localizeObj, conversionPrefs);
                        shippingRate = {
                            deliveryOption: 'POST',
                            deliveryOptionOverridePriceInfo: {
                                price: {
                                    currency: currencyIso,
                                    amount: 0
                                },
                                discounts: discountObj.ShippingDiscounts
                            },
                            metadataItems: null
                        };
                        shippingRates.push(shippingRate);
                    }
                }
                cart.custom.eswDeliveryOptions = JSON.stringify(shippingRates);
            }
        }
    } catch (error) {
        eswHelper.eswInfoLogger('sendOverrideShippingMethods Error', error, error.message, error.stack);
    }
}

module.exports = {
    callEswCheckoutAPI: callEswCheckoutAPI,
    setEswBasketAttributes: setEswBasketAttributes,
    setEswOrderAttributes: setEswOrderAttributes,
    setOverrideShippingMethods: setOverrideShippingMethods
};
