'use strict';

const expect = require('chai').expect;
const sinon = require('sinon');
const proxyquire = require('proxyquire').noCallThru();

describe('validateInventory', function () {
    let previousGlobals;
    const globalNames = ['request', 'customer', 'session'];

    beforeEach(function () {
        previousGlobals = globalNames.map(function (name) {
            return Object.getOwnPropertyDescriptor(global, name);
        });
        global.customer = {};
        global.session = {};
    });

    afterEach(function () {
        globalNames.forEach(function (name, index) {
            if (previousGlobals[index]) Object.defineProperty(global, name, previousGlobals[index]);
            else delete global[name];
        });
    });

    function makeHarness(options) {
        const settings = options || {};
        const payload = settings.payload === undefined ? {
            retailerCartId: 'order-123',
            eShopWorldOrderNumber: 'esw-456'
        } : settings.payload;
        global.request = { body: settings.body === undefined ? JSON.stringify({ Body: JSON.stringify(payload) }) : settings.body };
        const errors = [];
        const success = [];
        const logger = { error: sinon.spy() };
        const helper = {
            isValidEswAuthorization: sinon.stub().returns(settings.authorized !== false),
            getValidateInventoryResponseJson: sinon.stub().returns({ ResponseCode: '200' }),
            eswInfoLogger: sinon.spy()
        };
        if (settings.authThrows) helper.isValidEswAuthorization.throws(new Error('authorization failed'));
        if (settings.validationThrows) helper.getValidateInventoryResponseJson.throws(new Error('validation failed'));
        const sanitizer = sinon.stub().returns('sanitized');
        const responseMgr = {
            createError: function (status) {
                const result = { status: status, custom: {}, render: sinon.spy() };
                errors.push(result);
                return result;
            },
            createSuccess: function (body) {
                const result = { body: body, render: sinon.spy() };
                success.push(result);
                return result;
            }
        };
        const endpoint = proxyquire('../../../cartridge/rest-apis/product/validateInventory', {
            'dw/system/RESTResponseMgr': responseMgr,
            'server/request': function Request(request) { this.body = request.body; },
            '*/cartridge/scripts/helper/eswCoreHelper': { getEswHelper: helper },
            '*/cartridge/scripts/helper/eswLogHelper': { sanitizeLogMessage: sanitizer },
            'dw/system/Logger': { getLogger: function () { return logger; } }
        });
        return { endpoint: endpoint, errors: errors, success: success, helper: helper, logger: logger, sanitizer: sanitizer, payload: payload };
    }

    it('validates an authorized request and renders the result', function () {
        const harness = makeHarness();
        harness.endpoint.validateInventory();
        expect(harness.helper.getValidateInventoryResponseJson.calledOnceWithExactly(harness.payload)).to.equal(true);
        expect(harness.success[0].body).to.deep.equal({ ResponseCode: '200' });
        expect(harness.success[0].render.calledOnce).to.equal(true);
        expect(harness.errors).to.have.length(0);
    });

    it('rejects unauthorized requests without validating inventory', function () {
        const harness = makeHarness({ authorized: false });
        harness.endpoint.validateInventory();
        expect(harness.errors[0].status).to.equal(401);
        expect(harness.errors[0].custom).to.deep.equal({ ResponseCode: 401, ResponseText: 'Authentication Failed' });
        expect(harness.errors[0].render.calledOnce).to.equal(true);
        expect(harness.helper.getValidateInventoryResponseJson.called).to.equal(false);
        expect(harness.helper.eswInfoLogger.calledOnceWithExactly('Esw Inventory Check Response', 'sanitized')).to.equal(true);
    });

    [
        { name: 'malformed outer JSON', options: { body: '{' } },
        { name: 'malformed nested JSON', options: { body: JSON.stringify({ Body: '{' }) } },
        { name: 'a null payload', options: { payload: null } },
        { name: 'a missing cart ID', options: { payload: { eShopWorldOrderNumber: 'esw-456' } } },
        { name: 'a missing ESW order number', options: { payload: { retailerCartId: 'order-123' } } }
    ].forEach(function (testCase) {
        it('rejects ' + testCase.name, function () {
            const harness = makeHarness(testCase.options);
            harness.endpoint.validateInventory();
            expect(harness.errors[0].status).to.equal(400);
            expect(harness.errors[0].custom).to.deep.equal({ ResponseCode: '400', ResponseText: 'Invalid request body' });
            expect(harness.errors[0].render.calledOnce).to.equal(true);
            expect(harness.helper.getValidateInventoryResponseJson.called).to.equal(false);
            expect(harness.sanitizer.calledOnceWithExactly(harness.errors[0].custom)).to.equal(true);
        });
    });

    [
        { name: 'authorization', options: { authThrows: true } },
        { name: 'inventory validation', options: { validationThrows: true } }
    ].forEach(function (testCase) {
        it('returns a server error when ' + testCase.name + ' throws', function () {
            const harness = makeHarness(testCase.options);
            harness.endpoint.validateInventory();
            expect(harness.errors[0].status).to.equal(500);
            expect(harness.errors[0].custom).to.deep.equal({ ResponseCode: '500', ResponseText: 'Request Failed' });
            expect(harness.errors[0].render.calledOnce).to.equal(true);
            expect(harness.logger.error.calledOnceWithExactly('ESW inventory validation failed')).to.equal(true);
            expect(harness.sanitizer.calledOnceWithExactly(harness.errors[0].custom)).to.equal(true);
        });
    });
});