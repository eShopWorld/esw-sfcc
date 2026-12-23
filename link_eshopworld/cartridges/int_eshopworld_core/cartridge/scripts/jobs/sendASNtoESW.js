'use strict';

/* API Includes */
const Logger = require('dw/system/Logger');
const OrderMgr = require('dw/order/OrderMgr');
const Transaction = require('dw/system/Transaction');
const Site = require('dw/system/Site').getCurrent();
const Status = require('dw/system/Status');
const ocHelper = require('*/cartridge/scripts/helper/orderConfirmationHelper').getEswOcHelper();

const asnUtils = {
    /**
     * Helper to prepare the consignee info
     * @param {Object} shipment - The order shipment to transmit data for
     * @param {string} consigneeEmail - The email id of order consignee
     * @returns {Object} - The request object piece representing the information of consignee
     */
    getConsigneeInfo: function (shipment, consigneeEmail) {
        let consigneeInfo = shipment.shippingAddress;
        return {
            firstName: consigneeInfo.firstName,
            lastName: consigneeInfo.lastName,
            address1: consigneeInfo.address1,
            address2: consigneeInfo.address2,
            city: consigneeInfo.city,
            postalCode: consigneeInfo.postalCode,
            country: consigneeInfo.countryCode.value,
            email: consigneeEmail,
            telephone: consigneeInfo.phone,
            address3: '',
            poBox: '',
            region: '',
            gender: '',
            unit: ''
        };
    },
    /**
     * Helper to prepare the package weight
     *
     * @returns {Object} - The request object piece representing the package weight
     */
    getWeightInfo: function () {
        return {
            weight: 1.0,
            weightUnit: 'LB'
        };
    },
    /**
     * Helper to prepare the dimension data
     *
     * @returns {Object} - The request object piece representing the product dimensions
     */
    getDimensionInfo: function () {
        return {
            dimHeight: '',
            dimLength: '',
            dimWidth: '',
            dimWeight: '',
            dimMeasurementUnit: 'INCH'
        };
    },
    /**
     * Helper to prepare the shipping cost object
     *
     * @param {dw.order.Order} order - The order to transmit data for
     * @returns {Object} - The request object piece representing the shipping cost
     */
    getShippingInfo: function (order) {
        // The payload lookup is a recursive first-match, so mixed/multi-origin payloads without a
        // root deliveryOption object can yield a line item's string value (e.g. "POST") or null.
        let deliveryOptionobj = ocHelper.getEswOrderAttribute(order, 'deliveryOption'),
            isDeliveryOptionObj = !empty(deliveryOptionobj) && typeof deliveryOptionobj === 'object',
            deliveryOption;
        if (isDeliveryOptionObj && !empty(deliveryOptionobj.deliveryOptionPriceInfo)) {
            let priceInfo = deliveryOptionobj.deliveryOptionPriceInfo.price;
            if (!empty(priceInfo) && !empty(priceInfo.shopper) && !empty(priceInfo.shopper.amount)) {
                deliveryOption = Number(priceInfo.shopper.amount);
            }
        } else if (isDeliveryOptionObj && !empty(deliveryOptionobj.shopperCurrencyDeliveryPriceInfo)) {
            deliveryOption = Number(deliveryOptionobj.shopperCurrencyDeliveryPriceInfo.price.substring(3));
        } else {
            let charges = ocHelper.getEswOrderAttribute(order, 'charges', '', true);
            let legacyAmount = function (value) {
                return Number((value || '').substring(3));
            };
            if (!empty(charges) && typeof charges === 'object' && typeof charges.shopperCurrencyDelivery === 'string') {
                deliveryOption = legacyAmount(charges.shopperCurrencyDelivery) +
                    legacyAmount(charges.shopperCurrencyDeliveryDuty) +
                    legacyAmount(charges.shopperCurrencyDeliveryTaxes);
            } else if (!empty(order.custom.eswShopperCurrencyDeliveryPriceInfo)) {
                deliveryOption = Number(order.custom.eswShopperCurrencyDeliveryPriceInfo);
            } else {
                // Values stored on the order by the order confirmation (V2 and V3)
                deliveryOption = Number(order.custom.eswShopperCurrencyDelivery || 0) +
                    Number(order.custom.eswShopperCurrencyDeliveryDuty || 0) +
                    Number(order.custom.eswShopperCurrencyDeliveryTaxes || 0);
            }
        }
        return {
            amount: Number(deliveryOption),
            currency: ocHelper.getEswOrderAttribute(order, 'eswShopperCurrencyCode', '', true)
        };
    },
    /**
     * Helper to prepare the package items
     *
     * @param {Object} shipment - The order shipment to transmit data for
     * @param {Object} orderShopperCurrency - The order shopper currency
     * @param {Object} order - The order
     * @returns {Object} - The request object piece representing the product line items
     */
    getPackageItems: function (shipment, orderShopperCurrency, lineItemCtnr, order) {
        let packageItems = [];
        let productLineItems = shipment.productLineItems.iterator();

        while (productLineItems.hasNext()) {
            let lineItemAmount = 0;
            let productLineItem = productLineItems.next();
            let hSCode = ocHelper.getEswOrderAttribute(order, 'hsCode', productLineItem.productID);
            let priceObj = ocHelper.getEswOrderAttribute(order, 'price', productLineItem.productID);
            if (empty(priceObj)) {
                priceObj = ocHelper.getEswOrderAttribute(order, 'shopperCurrencyProductPriceInfo', productLineItem.productID);
                lineItemAmount = !empty(priceObj) && !empty('price' in priceObj) ? Number(priceObj.price.substring(3)): 0;
            } else {
                lineItemAmount = !empty(priceObj) && !empty('shopper' in priceObj) ? Number(priceObj.shopper.amount): 0;
            }

            if (productLineItem.product && productLineItem.custom.eswIsDigitalProduct) {
                continue;
            }
            let itemObj = {
                productCode: productLineItem.productID,
                lineItemId: lineItemCtnr++,
                Quantity: productLineItem.quantity.value,
                productDescription: productLineItem.productName,
                weight: this.getWeightInfo(productLineItem),
                unitPrice: {
                    amount: lineItemAmount,
                    currency: ocHelper.getEswOrderAttribute(order, 'eswShopperCurrencyCode', '', true)
                },
                hSCode: hSCode,
                fta: false,
                dangerousGoods: false,
                productCustomsDescription: '',
                countryOfOrigin: '',
                serialNumber: '',
                warrantyId: ''
            };

            packageItems.push(itemObj);
        }

        return { packageItems, lineItemCtnr };
    },
    /**
     * Helper to prepare the ASN request object
     *
     * @param {dw.order.Order} order The order to transmit data for
     * @param {Object} shipment - The tracking number and shipment info to use
     * @param {number} lineItemCtnr - The line item counter
     * @returns {Object} The request object to send to Esw Package API
     */
    prepareAdvancedShippingNotification: function (order, shipment, lineItemCtnr) {
        let packageItemsResult = this.getPackageItems(shipment, ocHelper.getEswOrderAttribute(order, 'eswShopperCurrencyCode', '', true), lineItemCtnr, order);
        let requestObj = {
            brandCode: Site.getCustomPreferenceValue('eswRetailerBrandCode'),
            orderReference: order.orderNo,
            packageReference: !empty(shipment.trackingNumber) ? shipment.trackingNumber : shipment.ID,
            parentOrderReference: order.orderNo,
            consignee: this.getConsigneeInfo(shipment, order.customerEmail),
            shippingInfo: this.getShippingInfo(order),
            packageItems: packageItemsResult.packageItems,
            weight: this.getWeightInfo(order),
            dimensions: this.getDimensionInfo(order),
            serviceLevel: ocHelper.getEswOrderAttribute(order, 'eswDeliveryOption', '', true),
            orderType: 'CHECKOUT',
            shippingStatus: 'Shipped',
            isBackOrder: false,
            dangerousGoods: false,
            shippingDocumentationRequested: false,
            returnDocumentationRequested: false,
            additionalImportInformation: '',
            goodsDescription: '',
            carrierId: 123,
            carrierReference: '',
            distributionCentre: '',
            additionalCarrierData: {},
            palletId: '',
            metadata: {}
        };
        return { requestObj, lineItemCtnr: packageItemsResult.lineItemCtnr };
    },
    /**
     * Sends the Advanced Shipping Notification to eShopworld
     *
     * @param {dw.order.Order} order The order to transmit data for
     * @param {Object} shipment The shipment info to send
     * @param {number} lineItemCtnr - The line item counter
     * @returns {Array<Object>} Results of each tracking number exported.
     */
    sendASNForPackage: function (order, shipment, lineItemCtnr) {
        let eswHelper = require('*/cartridge/scripts/helper/eswCoreHelper').getEswHelper;
        try {
            let eswServices = require('*/cartridge/scripts/services/EswCoreService').getEswServices(),
                oAuthObj = eswServices.getOAuthService(),
                asnService = eswServices.getPackageServiceV4();
            let response = {};

            let formData = {
                grant_type: 'client_credentials',
                scope: 'logistics.package.api.all'
            };
            formData.client_id = eswHelper.getClientID();
            formData.client_secret = eswHelper.getClientSecret();

            let oAuthResult = oAuthObj.call(formData);
            if (oAuthResult.status === 'ERROR' || empty(oAuthResult.object)) {
                Logger.error('ESW Service Error: {0}', oAuthResult.errorMessage);
                eswHelper.eswInfoLogger('Error', '', 'ESW Service Error', oAuthResult.errorMessage);
                return this.getErrorResult(oAuthResult.errorMessage, lineItemCtnr);
            }

            let shipmentParameter = !empty(shipment) ? shipment : order.defaultShipment;
            let requestBodyResult = this.prepareAdvancedShippingNotification(order, shipmentParameter, lineItemCtnr);
            if (!empty(requestBodyResult.requestObj.packageItems) && requestBodyResult.requestObj.packageItems.length > 0) {
                response = asnService.call({
                    eswOAuthToken: JSON.parse(oAuthResult.object).access_token,
                    requestBody: JSON.stringify(requestBodyResult.requestObj)
                });
            }
            return { response, lineItemCtnr: requestBodyResult.lineItemCtnr };
        } catch (e) {
            eswHelper.eswInfoLogger('sendASNForPackage Error', e, e.message, e.stack);
            Logger.error('ASN service call error: {0}', e.message);
            return this.getErrorResult(e.message, lineItemCtnr);
        }
    },
    /**
     * Builds a plain error result. A dw.system.Status must not be returned here because
     * callers read properties such as `response`, which throw on Java host objects.
     *
     * @param {string} errorMessage - The error message
     * @param {number} lineItemCtnr - The line item counter
     * @returns {Object} The error result
     */
    getErrorResult: function (errorMessage, lineItemCtnr) {
        return {
            status: Status.ERROR,
            errorMessage: errorMessage,
            response: null,
            lineItemCtnr: lineItemCtnr
        };
    }
};

/**
 * Checks if ASN (Advanced Shipping Notice) export is enabled for the country associated with the order.
 * @param {dw.order.Order} order - The order object to check.
 * @returns {boolean} - Returns true if ASN export is enabled for the country, false otherwise.
 */
function isAsnExportEnabledForCountry(order) {
    try {
        let CustomObjectMgr = require('dw/object/CustomObjectMgr');
        let shippingAddress = order.defaultShipment.shippingAddress;
        let CountryCO = CustomObjectMgr.getCustomObject('ESW_COUNTRIES', shippingAddress.countryCode);
        if (!empty(CountryCO) && !empty(CountryCO.custom)) {
            let eswSynchronizePkgModel = Object.prototype.hasOwnProperty.call(CountryCO.custom, 'eswSynchronizePkgModel') ? CountryCO.custom.eswSynchronizePkgModel.value : 'sfccToEsw';
            return (eswSynchronizePkgModel === 'sfccToEsw');
        }
    } catch (error) {
        Logger.error('Error while fetching order country info error {0} {1}', error.message, error.stack);
    }
    return false;
}

/**
 * Script file for executing Package Feed and
 * Send Advanced Shipping Notification of shipped orders to ESW
 * @return {boolean} - returns execute result
 */
function execute() {
    let orders;
    try {
        orders = OrderMgr.searchOrders(
            'shippingStatus = {0} AND (custom.eswOrderConfirmationPayload != null) AND (custom.eswReceivedASN = null OR custom.eswReceivedASN = false) AND (custom.eswCreateOutboundShipment = null OR custom.eswCreateOutboundShipment = false)',
            'creationDate desc',
            dw.order.Order.SHIPPING_STATUS_SHIPPED
        );
    } catch (error) {
        orders = OrderMgr.searchOrders(
            'shippingStatus = {0} AND (custom.eswShopperCurrencyCode != null) AND (custom.eswReceivedASN = null OR custom.eswReceivedASN = false) AND (custom.eswCreateOutboundShipment = null OR custom.eswCreateOutboundShipment = false)',
            'creationDate desc',
            dw.order.Order.SHIPPING_STATUS_SHIPPED
        );
    }


    let eswHelper = require('*/cartridge/scripts/helper/eswCoreHelper').getEswHelper;
    let order;
    let result;
    let isAsnExportEnabledOnCountry = false;
    try {
        while (orders.hasNext()) {
            order = orders.next();
            isAsnExportEnabledOnCountry = isAsnExportEnabledForCountry(order);
            if (!empty(order.orderNo)) {
                let lineItemCtnr = 1;
                if (eswHelper.isEswSplitShipmentEnabled() && order.shipments.length > 1) {
                    let packageJsonPayload = [];
                    let shipmentsItr = order.getShipments().iterator();
                    while (shipmentsItr.hasNext()) {
                        let shipment = shipmentsItr.next();
                        result = asnUtils.sendASNForPackage(order, shipment, lineItemCtnr);
                        lineItemCtnr = result.lineItemCtnr;
                        if (result && !empty(result) && result.response && result.response.status === 'OK') {
                            let responseObj = JSON.parse(result.response.object);
                            if (responseObj.outcome && !empty(responseObj.outcome) && responseObj.outcome.toLowerCase() === 'packagecreated') {
                                Transaction.begin();
                                if (!empty(order.custom.eswPackageJSON)) {
                                    packageJsonPayload = JSON.parse(order.custom.eswPackageJSON);
                                }
                                for (let i = 0; i < responseObj.package.packageItems.length; i++) {
                                    packageJsonPayload.push({
                                        productLineItem: responseObj.package.packageItems[i].productCode,
                                        quantity: responseObj.package.packageItems[i].quantity,
                                        carrierReference: responseObj.package.carrierReference,
                                        trackingUrl: responseObj.package.trackingUrl
                                    });
                                }
                                order.custom.eswPackageJSON = JSON.stringify(packageJsonPayload);
                                order.custom.eswReceivedASN = !shipmentsItr.hasNext(); // set to true only if all shipments are processed successfully
                                Transaction.commit();
                                Logger.info('ASN successfully transmitted for order: {0} - Shipment {1}', order.orderNo, shipment.ID);
                            } else {
                                Logger.error('ASN package not created for order: {0} - Shipment {1} - {2} - Bad Request.', order.orderNo, shipment.ID, responseObj.outcome);
                            }
                        } else if (result && !empty(result.response) && result.response.status === 'ERROR') {
                            Logger.error('ASN transmission failed for order: {0} - Shipment {1} - {2}.', order.orderNo, shipment.ID, result.response.errorMessage);
                        }
                    }
                } else if (isAsnExportEnabledOnCountry) {
                    result = asnUtils.sendASNForPackage(order, null, lineItemCtnr);
                    if (result && !empty(result) && result.response && result.response.status === 'OK') {
                        let responseObj = JSON.parse(result.response.object);
                        if (responseObj.outcome && !empty(responseObj.outcome) && responseObj.outcome.toLowerCase() === 'packagecreated') {
                            Transaction.begin();
                            order.custom.eswPackageReference = responseObj.package.eShopPackageReference.toString();
                            order.custom.eswTrackingURL = responseObj.package.trackingUrl;
                            order.custom.eswReceivedASN = true;
                            Transaction.commit();
                            Logger.info('ASN successfully transmitted for order: {0}', order.orderNo);
                        }
                    } else if (result && !empty(result.response) && result.response.status === 'ERROR') {
                        Logger.error('ASN transmission failed for order: {0}: {1}', order.orderNo, result.response.errorMessage);
                        eswHelper.eswInfoLogger('Error', 'ASN transmission failed for order', order.orderNo, result.response.errorMessage);
                    }
                }
            } else if (!isAsnExportEnabledForCountry(order)) {
                Logger.error('ASN can not be transmitted for order {0} as ASN Exports are not enabled for this country', order.orderNo);
            } else {
                Logger.error('ASN can not be transmitted for order {0} as default shipment tracking number for this order.', order.orderNo);
            }
        }
        eswHelper.updateServiceLastExecuted('EswPackageV4Service');
        return new Status(Status.OK);
    } catch (e) {
        Logger.error('ASN service call failed: {0}: {1}', e.message, e.stack);
        eswHelper.eswInfoLogger('ASN service call failed:', e, e.message, e.stack);
        return new Status(Status.ERROR);
    }
}

module.exports = {
    execute: execute,
    getSendASNtoESWUtils: asnUtils
};
