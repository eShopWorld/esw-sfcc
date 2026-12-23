'use strict';

const RESTResponseMgr = require('dw/system/RESTResponseMgr');
const Request = require('server/request');
const eswHelper = require('*/cartridge/scripts/helper/eswCoreHelper').getEswHelper;
const eswLogHelper = require('*/cartridge/scripts/helper/eswLogHelper');
const logger = require('dw/system/Logger').getLogger('EShopWorld', 'Inventory');

exports.validateInventory = function () {
    try {
        if (!eswHelper.isValidEswAuthorization()) {
            logger.error('ESW Inventory Check Error: Authentication Token did not match');
            const authError = RESTResponseMgr.createError(401);
            authError.custom.ResponseCode = 401;
            authError.custom.ResponseText = 'Authentication Failed';
            eswHelper.eswInfoLogger('Esw Inventory Check Response', eswLogHelper.sanitizeLogMessage({
                ResponseCode: authError.custom.ResponseCode,
                ResponseText: authError.custom.ResponseText
            }));
            authError.render();
            return;
        }

        let payload;
        try {
            const req = new Request(request, customer, session);
            const requestBody = JSON.parse(req.body);
            payload = JSON.parse(requestBody.Body);
            if (!payload || payload.retailerCartId == null || payload.eShopWorldOrderNumber == null) {
                throw new Error('Missing inventory request fields');
            }
        } catch (error) {
            const requestError = RESTResponseMgr.createError(400);
            requestError.custom.ResponseCode = '400';
            requestError.custom.ResponseText = 'Invalid request body';
            eswHelper.eswInfoLogger('Esw Inventory Check Response', eswLogHelper.sanitizeLogMessage({
                ResponseCode: requestError.custom.ResponseCode,
                ResponseText: requestError.custom.ResponseText
            }));
            requestError.render();
            return;
        }

        const responseJSON = eswHelper.getValidateInventoryResponseJson(payload);
        RESTResponseMgr.createSuccess(responseJSON).render();
    } catch (error) {
        logger.error('ESW inventory validation failed');
        const errorResponse = RESTResponseMgr.createError(500);
        errorResponse.custom.ResponseCode = '500';
        errorResponse.custom.ResponseText = 'Request Failed';
        eswHelper.eswInfoLogger('Esw Inventory Check Response', eswLogHelper.sanitizeLogMessage({
            ResponseCode: errorResponse.custom.ResponseCode,
            ResponseText: errorResponse.custom.ResponseText
        }));
        errorResponse.render();
    }
};

exports.validateInventory.public = true;