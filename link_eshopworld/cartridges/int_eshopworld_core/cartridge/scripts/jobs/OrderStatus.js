'use strict';

/* API Includes */
const Logger = require('dw/system/Logger');
const OrderMgr = require('dw/order/OrderMgr');
const Transaction = require('dw/system/Transaction');
const Status = require('dw/system/Status');
const Order = require('dw/order/Order');

/*
 * DEPRECATION NOTICE:
 *
 * The order cancellation flow implemented in this script is deprecated and should
 * no longer be used for new implementations. This flow relies on ESW's outdated
 * order cancellation API from SFCC to ESW.
 *
 * **New Implementations**:
 * Use the updated cancellation workflow/API, which supports ESW to SFCC integration
 * instead of SFCC to ESW. Refer to the latest documentation for the recommended
 * cancellation process.
 *
 * All functions below are affected by this deprecation.
 */

const ocUtils = {
    /**
     * Helper to prepare the order cancellation request object
     *
     * @deprecated This order cancellation flow is deprecated. Use the updated cancellation workflow/API ESW to SFCC instead.
     * @param {dw.order.Order} order The order to transmit data for
     * @param {Object} args - job parameters
     * @returns {Object} The request object to send to Esw Package API
     */
    prepareOrderCancellationRequest: function (order, args) {
        let ocHelper = require('*/cartridge/scripts/helper/orderConfirmationHelper').getEswOcHelper();
        let requestObj = {
            activityStatus: args.action,
            reasonCode: (order.cancelDescription !== null) ? order.cancelDescription : 'ShopperCancel',
            settlementReference: order.orderNo,
            transactionReference: ocHelper.getEswOrderAttribute(order ,'eShopWorldOrderNumber'),
            transactionDateTime: new Date(),
            actionedBy: args.actionBy,
            actionedByUser: args.actionByUserEmail
        };
        return requestObj;
    },
    /**
     * Cancel Order in ESW CSP using ESW Order API
     *
     * @deprecated This order cancellation flow is deprecated.
     * Use the updated cancellation workflow/API ESW to SFCC instead.
     * @param {dw.order.Order} order The order to transmit data for
     * @param {Object} args - job parameters
     * @returns {Array<Object>} Results of each order cancellation in ESW CSP.
     */
    cancelESWOrder: function (order, args) {
        let eswHelper = require('*/cartridge/scripts/helper/eswCoreHelper').getEswHelper;
        try {
            let eswServices = require('*/cartridge/scripts/services/EswCoreService').getEswServices(),
                oAuthObj = eswServices.getOAuthService(),
                ocService = eswServices.getOrderAPIServiceV2();

            let formData = {
                grant_type: 'client_credentials',
                scope: 'order.transaction.cancel.api.all'
            };
            formData.client_id = eswHelper.getClientID();
            formData.client_secret = eswHelper.getClientSecret();

            let oAuthResult = oAuthObj.call(formData);
            if (oAuthResult.status === 'ERROR' || empty(oAuthResult.object)) {
                Logger.error('ESW Service Error: {0}', oAuthResult.errorMessage);
                eswHelper.eswInfoLogger('Error', '', 'ESW Service Error', oAuthResult.errorMessage);
                return new Status(Status.ERROR);
            }

            // @deprecated This order cancellation flow is deprecated. Use the updated cancellation workflow/API ESW to SFCC instead.
            let requestBody = this.prepareOrderCancellationRequest(order, args);

            let response = ocService.call({
                eswOAuthToken: JSON.parse(oAuthResult.object).access_token,
                orderID: order.orderNo,
                requestBody: JSON.stringify(requestBody)
            });
            return response;
        } catch (e) {
            eswHelper.eswInfoLogger('cancelESWOrder', e, e.message, e.stack);
            Logger.error('ASN service call error: {0}', e.message);
            return new Status(Status.ERROR);
        }
    }
};

/**
 * Script file to cancel order in ESW CSP
 * Cancel order in ESW CSP if ESW order cancelled in SFCC
 * @deprecated This order cancellation flow is deprecated. 
 * Use the updated cancellation workflow/API ESW to SFCC instead.
 * @param {Object} args - job parameters
 * @return {boolean} - returns execute result
 */
function execute(args) {
    let eswHelper = require('*/cartridge/scripts/helper/eswCoreHelper').getEswHelper,
        orders;
    Logger.warn('DEPRECATED: SFCC to ESW order cancellation processing is deprecated. Please use the ESW to SFCC API instead.');
   try {
        orders = OrderMgr.searchOrders(
        'status = {0} AND (custom.eswOrderConfirmationPayload != null) AND (custom.eswOrderCancellationReference !=null) AND (custom.eswOrderCancellationRetryCount = null OR custom.eswOrderCancellationRetryCount < 3)',
        'creationDate desc',
        Order.ORDER_STATUS_CANCELLED
    );
    }
    catch (error) {
        orders = OrderMgr.searchOrders(
        'status = {0} AND (custom.eswOrderConfirmationPayload != null) AND (custom.eswShopperCurrencyCode != null) AND (custom.eswOrderCancellationRetryCount = null OR custom.eswOrderCancellationRetryCount < 3)',
        'creationDate desc',
        Order.ORDER_STATUS_CANCELLED
    );
}

    try {
        let order,
            retryCount = 1;
        while (orders.hasNext()) {
            order = orders.next();
            // @deprecated This order cancellation flow is deprecated. Use the updated cancellation workflow/API ESW to SFCC instead.
            let result = ocUtils.cancelESWOrder(order, args);
            if (result && result.status === 'OK') {
                let responseObj = JSON.parse(result.object);
                Logger.warn('DEPRECATED: SFCC to ESW order cancellation processing is deprecated. Please use the ESW to SFCC API instead.');
                Transaction.wrap(function () { // eslint-disable-line no-loop-func
                    order.custom.eswOrderCancellationReference = responseObj.transactionReference;
                    order.custom.eswOrderCancellationTimestamp = new Date();
                    order.custom.eswOrderCancellationMessage = 'OK';
                    order.custom.eswOrderCancellationRetryCount += retryCount;
                    order.custom.eswOrderCancelledBy = args.actionBy;
                    order.custom.eswOrderCancelledByUser = args.actionByUserEmail;
                });
                Logger.info('Order cancelled successfully for order: {0}', order.orderNo);
            } else {
                let errorMsg = JSON.parse(result.errorMessage);
                if (!empty(errorMsg) && !empty(errorMsg[0]) && errorMsg[0].code !== 800) {
                    Transaction.wrap(function () { // eslint-disable-line no-loop-func
                        order.custom.eswOrderCancellationMessage = errorMsg[0].message;
                        order.custom.eswOrderCancellationRetryCount += retryCount;
                        order.custom.eswOrderCancelledBy = args.actionBy;
                        order.custom.eswOrderCancelledByUser = args.actionByUserEmail;
                    });
                    Logger.error('Order Cancellation failed for order: {0}: {1}', order.orderNo, result.errorMessage);
                    eswHelper.eswInfoLogger('Error', '', 'Order Cancellation failed for order', result.errorMessage);
                    return new Status(Status.ERROR);
                }
                Logger.error('Order Cancellation Duplication request for order: {0}: {1}', order.orderNo, result.errorMessage);
            }
        }
        return new Status(Status.OK);
    } catch (e) {
        Logger.warn('DEPRECATED: SFCC to ESW order cancellation processing is deprecated. Please use the ESW to SFCC API instead.');
        Logger.error('Order API service call failed: {0}: {1}', e.message, e.stack);
        eswHelper.eswInfoLogger('OrderStatus error', e, e.message, e.stack);
        return new Status(Status.ERROR);
    }
}

exports.execute = execute;
