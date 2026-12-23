/* eslint-disable no-unreachable */
'use strict';

const RESTResponseMgr = require('dw/system/RESTResponseMgr');
const Transaction = require('dw/system/Transaction');
const OrderMgr = require('dw/order/OrderMgr');
const Order = require('dw/order/Order');
const logger = require('dw/system/Logger').getLogger('EShopWorld', 'OrderConfirmation');
const Request = require('server/request');
const eswHelper = require('*/cartridge/scripts/helper/eswCoreHelper').getEswHelper;
const eswLogHelper = require('*/cartridge/scripts/helper/eswLogHelper');
const eswControllerHelper = require('*/cartridge/scripts/helper/eswControllersHelper');
const ocHelper = require('*/cartridge/scripts/helper/orderConfirmationHelper').getEswOcHelper();

exports.processEswOrderConfirmation = function () {
    let responseJSON = {};
    let statusCode = 200;
    let secureOrderToken;

    if (!eswHelper.isValidEswAuthorization()) {
        logger.error('ESW Order Confirmation Error: Authentication Token did not match');
        statusCode = 401;

        let authError = RESTResponseMgr.createError(statusCode);
        authError.custom.ResponseCode = statusCode;
        authError.custom.ResponseText = 'Authentication Failed';
        eswHelper.eswInfoLogger('Esw Order Confirmation Response', eswLogHelper.sanitizeLogMessage({
            ResponseCode: authError.custom.ResponseCode,
            ResponseText: authError.custom.ResponseText
        }));
        authError.render();
        return;
    } else {
        try {
            let req = new Request(request, customer, session);
            let requestBody = JSON.parse(req.body);
            let obj = JSON.parse(requestBody.Body);
            eswHelper.eswInfoLogger('Esw Order Confirmation Request Payload', eswLogHelper.sanitizeLogMessage(obj));
            responseJSON = {
                OrderNumber: obj.retailerCartId.toString(),
                EShopWorldOrderNumber: obj.eShopWorldOrderNumber.toString(),
                ResponseCode: '200',
                ResponseText: 'Success'
            };

            const shopperCurrency = ('checkoutTotal' in obj) ? obj.checkoutTotal.shopper.currency : obj.shopperCurrencyPaymentAmount.substring(0, 3);
            const totalCheckoutAmount = ('checkoutTotal' in obj) ? obj.checkoutTotal.shopper.amount : obj.shopperCurrencyPaymentAmount.substring(3);
            const paymentCardBrand = ('paymentDetails' in obj) ? obj.paymentDetails.methodCardBrand : obj.paymentMethodCardBrand;

            ocHelper.setOverridePriceBooks(obj.deliveryCountryIso, shopperCurrency, req);
            let metadataItems = obj.retailerCheckoutExperience && obj.retailerCheckoutExperience.metadataItems;
            for (let i = 0; metadataItems && i < metadataItems.length; i++) {
                if (metadataItems[i] && metadataItems[i].name === 'SecureOrderToken') {
                    secureOrderToken = metadataItems[i].value;
                    break;
                }
            }

            if (empty(secureOrderToken)) {
                statusCode = 400;
                logger.error('ESW Order Confirmation Error: SecureOrderToken is missing');
                let orderTokenError = RESTResponseMgr.createError(statusCode);
                orderTokenError.custom.ResponseCode = statusCode;
                orderTokenError.custom.ResponseText = 'SecureOrderToken is required';
                eswHelper.eswInfoLogger('Esw Order Confirmation Response', eswLogHelper.sanitizeLogMessage({
                    ResponseCode: orderTokenError.custom.ResponseCode,
                    ResponseText: orderTokenError.custom.ResponseText
                }));
                orderTokenError.render();
                return;
            }

            Transaction.wrap(function () {
                const order = OrderMgr.getOrder(obj.retailerCartId, secureOrderToken);
                if (empty(order)) {
                    statusCode = 400;
                    responseJSON.ResponseCode = '400';
                    responseJSON.ResponseText = 'Order not found';
                    return;
                } else if (order.status.value === Order.ORDER_STATUS_FAILED) {
                    const result = OrderMgr.undoFailOrder(order);
                    if (result.error) {
                        statusCode = 409;
                        responseJSON.ResponseCode = '409';
                        responseJSON.ResponseText = 'Error: Inventory Reservation Failed';
                        return;
                    }
                }
                if (order.confirmationStatus.value === Order.CONFIRMATION_STATUS_CONFIRMED) {
                    statusCode = 409;
                    responseJSON.ResponseCode = '409';
                    responseJSON.ResponseText = 'Order already exists';
                    return;
                }

                if (order.status.value === Order.ORDER_STATUS_CREATED) {
                    const currentMethodID = order.shipments[0].shippingMethodID;
                    ocHelper.setApplicableShippingMethods(order, obj.deliveryOption.deliveryOption, obj.deliveryCountryIso, req, currentMethodID);
                    if ('checkoutTotal' in obj) {
                        ocHelper.updateEswOrderAttributesV3(obj, order);
                    } else {
                        ocHelper.updateEswOrderAttributesV2(obj, order);
                    }

                    const ocLineItemObject = ('lineItems' in obj) ? obj.lineItems : obj.cartItems;
                    if (ocLineItemObject != null && ocLineItemObject[0].product.productCode) {
                        // eslint-disable-next-line no-restricted-syntax, guard-for-in
                        for (let lineItem in order.productLineItems) {
                            let cartItem = eswControllerHelper.getCartItem(ocLineItemObject, order, lineItem);
                            if ('lineItems' in obj) {
                                ocHelper.updateEswOrderItemAttributesV3(obj, order.productLineItems[lineItem], cartItem);
                            } else {
                                ocHelper.updateEswOrderItemAttributesV2(obj, order.productLineItems[lineItem], cartItem);
                            }
                        }
                        if ('lineItems' in obj) {
                            ocHelper.updateOrderLevelAttrV3(obj, order);
                        }
                    }

                    ocHelper.updateShopperAddressDetails(obj.contactDetails, order);
                    ocHelper.updateEswPaymentAttributes(order, totalCheckoutAmount, paymentCardBrand, obj);
                    ocHelper.updateSfccPromotionPriceUponOrderConfirmation(order);

                    OrderMgr.placeOrder(order);
                    if (!empty(obj.shopperCheckoutExperience) && !empty(obj.shopperCheckoutExperience.registeredProfileId)) {
                        ocHelper.saveAddressinAddressBook(obj.contactDetails, obj.shopperCheckoutExperience.registeredProfileId, obj.shopperCheckoutExperience.saveAddressForNextPurchase);
                    }
                    const isKonbiniOrder = ocHelper.processKonbiniOrderConfirmation(obj, order, totalCheckoutAmount, paymentCardBrand);
                    if (typeof isKonbiniOrder === 'undefined' || !isKonbiniOrder) {
                        if (eswHelper.isEswPostOrderSyncEnabled()) {
                            order.setConfirmationStatus(Order.CONFIRMATION_STATUS_NOTCONFIRMED);
                            order.setExportStatus(Order.EXPORT_STATUS_NOTEXPORTED);
                            order.setPaymentStatus(Order.PAYMENT_STATUS_NOTPAID);
                        } else {
                            order.setConfirmationStatus(Order.CONFIRMATION_STATUS_CONFIRMED);
                            order.setExportStatus(Order.EXPORT_STATUS_READY);
                            if (eswHelper.isUpdateOrderPaymentStatusToPaidAllowed()) {
                                order.setPaymentStatus(Order.PAYMENT_STATUS_PAID);
                            }
                        }
                    }
                }
            });
        } catch (error) {
            statusCode = error.status || error.statusCode || 500;
            logger.error('ESW order confirmation failed with status {0} and error message: {1}', statusCode, error.message);
            let errorRes = RESTResponseMgr.createError(statusCode);
            errorRes.custom.ResponseCode = statusCode.toString();
            errorRes.custom.ResponseText = "Request Failed";
            eswHelper.eswInfoLogger('Esw Order Confirmation Response', eswLogHelper.sanitizeLogMessage({
                ResponseCode: errorRes.custom.ResponseCode,
                ResponseText: errorRes.custom.ResponseText
            }));
            errorRes.render();
            return;
        }
        if (statusCode < 200 || statusCode >= 300) {
            let orderError = RESTResponseMgr.createError(statusCode);
            orderError.custom.ResponseCode = responseJSON.ResponseCode;
            orderError.custom.ResponseText = responseJSON.ResponseText;
            eswHelper.eswInfoLogger('Esw Order Confirmation Response', eswLogHelper.sanitizeLogMessage({
                ResponseCode: orderError.custom.ResponseCode,
                ResponseText: orderError.custom.ResponseText
            }));
            orderError.render();
            return;
        }
        eswHelper.eswInfoLogger('Esw Order Confirmation Response', eswLogHelper.sanitizeLogMessage(responseJSON));
        RESTResponseMgr.createSuccess(responseJSON).render();
    }
};

exports.processEswOrderConfirmation.public = true;