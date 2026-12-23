/**
 * Helper script to get all ESW site preferences
 **/
const Transaction = require('dw/system/Transaction');
const eswHelper = require('*/cartridge/scripts/helper/eswCoreHelper').getEswHelper;
const formatMoney = require('dw/util/StringUtils').formatMoney;
const Money = require('dw/value/Money');

/*
 * Function to apply pricebook if country is override
 */
eswHelper.overridePrice = function (selectedCountry) {
    let logger = require('dw/system/Logger'),
        PriceBookMgr = require('dw/catalog/PriceBookMgr'),
        arrPricebooks = [],
        overridePricebooks = this.getOverridePriceBooks(selectedCountry);

    if (overridePricebooks.length > 0 && eswHelper.getSelectedCountryDetail(selectedCountry).isFixedPriceModel) {
        // eslint-disable-next-line array-callback-return
        overridePricebooks.map(function (pricebookId) {
            arrPricebooks.push(PriceBookMgr.getPriceBook(pricebookId));
        });
        try {
            PriceBookMgr.setApplicablePriceBooks(arrPricebooks);
            let priceBookCurrency = eswHelper.getPriceBookCurrency(overridePricebooks[0]);
            if (priceBookCurrency != null) {
                eswHelper.setBaseCurrencyPriceBook(priceBookCurrency);
            }
            if (request.httpCookies['esw.currency'] == null) {
                eswHelper.selectCountry(selectedCountry, priceBookCurrency, request.locale);
            } else {
                eswHelper.selectCountry(selectedCountry, request.httpCookies['esw.currency'].value, request.locale);
            }
        } catch (e) {
            logger.error('ESW Error overriding pricebook {0} {1}', e.message, e.stack);
        }
        return true;
    }
    return false;
};

/**
 * Check if product is restricted in current selected Country
 * @param {Object} prd - Product object
 * @return {boolean} - true/ false
 */
eswHelper.isProductRestricted = function (prd) {
    let currCountry = this.getAvailableCountry();
    let restrictedCountries = ('eswProductRestrictedCountries' in prd.custom && !!prd.custom.eswProductRestrictedCountries) ? prd.custom.eswProductRestrictedCountries : null;
    if (!empty(restrictedCountries)) {
        // eslint-disable-next-line no-restricted-syntax
        for (let con in restrictedCountries) {
            // eslint-disable-next-line eqeqeq
            if ((restrictedCountries[con].toLowerCase() == 'all' || restrictedCountries[con] == currCountry) && eswHelper.isESWSupportedCountry()) {
                return true;
            }
        }
    }
    return false;
};

/*
 * This function is used to rebuild cart on redirecting back to storefront from ESW Checkout for sitegenesis.
 */
eswHelper.rebuildCart = function () {
    let eswServiceHelper = require('*/cartridge/scripts/helper/serviceHelper');
    // ESW fail order if order no is set in session
    if (eswHelper.getEShopWorldModuleEnabled() && eswHelper.isESWSupportedCountry()) {
        if (session.privacy.orderNo && !empty(session.privacy.orderNo)) {
            eswServiceHelper.failOrder();
        }
    }
};

/**
 * Check if esw for order history totals
 * @param {dw.order.LineItemCtnr} lineItemContainer - the current line item container
 * @return {boolean} - true/false
 */
eswHelper.isEswOrderHistory = function (lineItemContainer) {
    if (Object.hasOwnProperty.call(lineItemContainer, 'orderNo')) {
        if (lineItemContainer.orderNo != null) {
            return true;
        }
    }
    return false;
};

/**
     * Function to rebuild basket from back to ESW checkout
     * @return {boolean} - boolean
     */
eswHelper.rebuildCartUponBackFromESW = function () {
    let eswServiceHelper = require('*/cartridge/scripts/helper/serviceHelper');
    let BasketMgr = require('dw/order/BasketMgr');
    let orderID = session.privacy.confirmedOrderID;
    try {
        let currentBasket = BasketMgr.getCurrentBasket();
        if (eswHelper.getEShopWorldModuleEnabled() && eswHelper.isESWSupportedCountry()) {
            if (orderID && eswHelper.isOrderPlaced(orderID)) {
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
                            let couponsItr = coupons.iterator();
                            while (couponsItr.hasNext()) {
                                let coupon = couponsItr.next();
                                currentBasket.removeCouponLineItem(coupon);
                            }
                        }
                        if (!empty(products)) {
                            let productsItr = products.iterator();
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
                eswHelper.rebuildCart();
                currentBasket = BasketMgr.getCurrentBasket();
            }
            if (currentBasket) {
                // Apply orderride shipping method only when the shipping for basket is not setup for rest call this part will be skipped out
                if (empty(currentBasket.shipments[0].shippingMethodID)) {
                    Transaction.wrap(function () {
                        if (eswHelper.getShippingServiceType(currentBasket) === 'POST') {
                            eswServiceHelper.applyShippingMethod(currentBasket, 'POST', eswHelper.getAvailableCountry(), true);
                        } else {
                            eswServiceHelper.applyShippingMethod(currentBasket, 'EXP2', eswHelper.getAvailableCountry(), true);
                        }
                        eswHelper.adjustThresholdDiscounts(currentBasket);
                    });
                }
            }
        }
        return true;
    } catch (e) {
        return false;
    }
};

/*
 * Function is used to get Order total including shipping cost
 */
eswHelper.getOrderTotalWithShippingCost = function (totalShippingCost) {
    let BasketMgr = require('dw/order/BasketMgr');
    let finalOrderTotalsObject = eswHelper.getFinalOrderTotalsObject();
    if (!empty(finalOrderTotalsObject) && 'value' in finalOrderTotalsObject) {
        finalOrderTotalsObject = finalOrderTotalsObject.value;
    } else {
        finalOrderTotalsObject = 0;
    }
    // eslint-disable-next-line no-mixed-operators
    return formatMoney(new Money(finalOrderTotalsObject + totalShippingCost.decimalValue - eswHelper.getShippingDiscount(BasketMgr.currentBasket), request.httpCookies['esw.currency'].value));
};
    /**
 * renders PackageJSON tracking information
 * @param {productLineItems} productLineItems - the current line items
 * @param {dw.order.LineItemCtnr} order - the current line item container
 * @return {Object|null} - object/null
 */
eswHelper.getEswPackageJSON = function (productLineItems, order) {
    let logger = require('dw/system/Logger'),
        collections = require('*/cartridge/scripts/util/collections'),
        eswPackageJSONProducts = [];
    try {
        if (eswHelper.isEswSplitShipmentEnabled() && ('eswPackageJSON' in order.custom && !empty(order.custom.eswPackageJSON))) {
            let eswPackageJSON = eswHelper.strToJson(order.custom.eswPackageJSON);
            collections.forEach(productLineItems, function (lineItem) {
                eswPackageJSON.forEach(function (item) {
                    if (lineItem.productID === item.productLineItem) {
                        eswPackageJSONProducts.push(item);
                    }
                });
            });
        }
        return eswPackageJSONProducts.length > 0 ? eswPackageJSONProducts : null;
    } catch (error) {
        logger.error('ESW Error fetchinh split package {0} {1}', error.message, error.stack);
    }
    return null;
};

/**
 * Validates an ESW shopper money value and returns its numeric amount.
 * @param {Object} value - ESW money value containing currency and amount.
 * @param {string} currency - Expected shopper currency code.
 * @returns {number} Validated amount.
 * @throws {Error} If the currency differs or the amount is invalid.
 */
function getValidatedShopperAmount(value, currency) {
    if (!value || value.currency !== currency || value.amount === '' || !isFinite(Number(value.amount))) {
        throw new Error('Invalid fixed-price SG shopper amount');
    }
    return Number(value.amount);
}

/**
 * Sets native line-item prices and taxes using ESW totals.
 * @param {Object} lineItem - SFCC product, shipping or adjustment line item.
 * @param {number} gross - Total gross amount before adjustments.
 * @param {number} tax - Total tax amount before adjustments.
 * @param {number} quantity - Quantity used to derive the unit price; 1 for adjustments.
 * @param {{currency: string, isNet: boolean}} pricingContext - Currency and taxation policy.
 * @returns {void}
 */
function setAmounts(lineItem, gross, tax, quantity, pricingContext) {
    let grossPrice = new Money(gross, pricingContext.currency);
    let taxPrice = new Money(tax, pricingContext.currency);
    let netPrice = grossPrice.subtract(taxPrice);
    lineItem.setPriceValue((pricingContext.isNet ? netPrice.value : grossPrice.value) / quantity);
    lineItem.setNetPrice(netPrice);
    lineItem.setGrossPrice(grossPrice);
    lineItem.updateTax(netPrice.value === 0 ? 0 : taxPrice.value / netPrice.value, pricingContext.isNet ? netPrice : grossPrice);
    lineItem.updateTaxAmount(taxPrice);
}

/**
 * Synchronizes native price adjustments with ESW discounts and their allocated tax.
 * @param {Object} owner - Container or line item owning the adjustments.
 * @param {dw.util.Collection} adjustments - Existing native price adjustments.
 * @param {Object[]} discounts - ESW discounts matched by promotion title.
 * @param {number} quantity - Multiplier for per-unit discounts.
 * @param {number} taxFraction - Tax amount divided by the gross amount.
 * @param {string} removeAdjustment - Owner method used to remove unmatched adjustments.
 * @param {{currency: string, isNet: boolean}} pricingContext - Currency and taxation policy.
 * @param {number} [totalTax] - Exact discount tax to reconcile on the final adjustment.
 * @returns {dw.value.Money} Combined tax of the synchronized adjustments.
 * @throws {Error} If an ESW discount has no matching native adjustment.
 */
function syncDiscounts(owner, adjustments, discounts, quantity, taxFraction, removeAdjustment, pricingContext, totalTax) {
    let remaining = discounts.slice();
    let discountTax = new Money(0, pricingContext.currency);
    adjustments.toArray().forEach(function (adjustment) {
        let index = remaining.findIndex(function (discount) {
            return discount.title === adjustment.promotionID;
        });
        if (index === -1) {
            owner[removeAdjustment](adjustment);
        } else {
            let gross = -getValidatedShopperAmount(remaining[index].discount.shopper, pricingContext.currency) * quantity;
            let tax = totalTax != null && remaining.length === 1 ? new Money(-totalTax, pricingContext.currency).subtract(discountTax).value : gross * taxFraction;
            setAmounts(adjustment, gross, tax, 1, pricingContext);
            discountTax = discountTax.add(adjustment.tax);
            remaining.splice(index, 1);
        }
    });
    if (remaining.length > 0) {
        throw new Error('ESW discount has no matching SG price adjustment');
    }
    return discountTax;
}

/**
 * Reconciles native SG fixed-price V3 order amounts with the ESW confirmation payload.
 * The caller must execute this function inside a transaction before placing the order.
 * @param {Object} order - Created SFCC order in the shopper currency.
 * @param {Object} payload - ESW order confirmation payload.
 * @returns {void}
 * @throws {Error} If currency, items, amounts or payments cannot be reconciled.
 */
eswHelper.updateFixedPriceOrder = function (order, payload) {
    const TaxMgr = require('dw/order/TaxMgr');
    const orderConfirmationHelper = require('*/cartridge/scripts/helper/orderConfirmationHelper');

    if (!eswHelper.getSelectedCountryDetail(payload.deliveryCountryIso).isFixedPriceModel || !payload.checkoutTotal) {
        return;
    }
    let currency = payload.checkoutTotal.shopper.currency;
    let pricingContext = {
        currency: currency,
        isNet: TaxMgr.getTaxationPolicy() === TaxMgr.TAX_POLICY_NET
    };
    if (order.currencyCode !== currency) {
        let overridePriceBooks = eswHelper.getOverridePriceBooks(payload.deliveryCountryIso);
        let overridePriceBookCurrency = !empty(overridePriceBooks)
            ? eswHelper.getPriceBookCurrency(overridePriceBooks[0])
            : null;
        if (order.currencyCode === overridePriceBookCurrency) {
            return;
        }
        throw new Error('Fixed-price SG order currency does not match ESW checkout');
    }

    let cartDiscountGross = 0;
    let cartDiscountTax = 0;
    let expectedTax = new Money(0, currency);
    let matchedItemCount = 0;
    order.allProductLineItems.toArray().forEach(function (lineItem) {
        let matchingItems = payload.lineItems.filter(function (item) {
            return item.product.productCode === lineItem.productID && item.lineItemId === lineItem.custom.eswLineItemId;
        });
        if (matchingItems.length !== 1 || matchingItems[0].quantity !== lineItem.quantityValue) {
            throw new Error('Fixed-price SG order items do not match ESW checkout');
        }
        let item = matchingItems[0];
        matchedItemCount++;
        let priceInfo = item.product.productUnitPriceInfo;
        let discounts = priceInfo.discounts || [];
        let unitPrice = getValidatedShopperAmount(priceInfo.price.shopper, currency);
        let itemCartDiscount = getValidatedShopperAmount(item.charges.cartDiscountAttribution.shopper, currency);
        let finalGross = unitPrice * item.quantity - itemCartDiscount;
        let tax = getValidatedShopperAmount(item.charges.taxes.shopper, currency) + getValidatedShopperAmount(item.charges.otherTaxes.shopper, currency);
        let taxFraction = finalGross === 0 ? 0 : tax / finalGross;
        let beforeDiscount = discounts.length > 0 ? getValidatedShopperAmount(discounts[0].beforeDiscount.shopper, currency) : unitPrice;
        let gross = beforeDiscount * item.quantity;
        let itemCartTax = new Money(itemCartDiscount * taxFraction, currency).value;
        let discountTax = syncDiscounts(lineItem, lineItem.priceAdjustments, discounts, item.quantity, taxFraction, 'removePriceAdjustment', pricingContext);
        setAmounts(lineItem, gross, new Money(tax + itemCartTax, currency).subtract(discountTax).value, item.quantity, pricingContext);
        expectedTax = expectedTax.add(new Money(tax, currency));
        cartDiscountGross += itemCartDiscount;
        cartDiscountTax += itemCartTax;
    });
    if (matchedItemCount !== payload.lineItems.length) {
        throw new Error('ESW checkout contains unmatched SG order items');
    }
    let cartDiscounts = payload.cartDiscountPriceInfo ? payload.cartDiscountPriceInfo.discounts || [] : [];
    syncDiscounts(order, order.priceAdjustments, cartDiscounts, 1, cartDiscountGross === 0 ? 0 : cartDiscountTax / cartDiscountGross, 'removePriceAdjustment', pricingContext, cartDiscountTax);

    if (order.shipments.length !== 1) {
        throw new Error('Fixed-price SG confirmation requires a single shipment');
    }
    let shippingItems = order.shipments[0].getShippingLineItems().toArray();
    if (shippingItems.length !== 1) {
        throw new Error('Fixed-price SG confirmation requires a single shipping line item');
    }
    let shippingItem = shippingItems[0];
    let shippingAdjustments = order.shipments[0].getShippingPriceAdjustments();
    let deliveryInfo = payload.deliveryOption.deliveryOptionPriceInfo;
    let deliveryDiscounts = deliveryInfo.discounts || [];
    let deliveryGross = getValidatedShopperAmount(deliveryInfo.price.shopper, currency);
    let deliveryTax = getValidatedShopperAmount(payload.charges.deliveryTaxes.shopper, currency);
    let deliveryTaxFraction = deliveryGross === 0 ? 0 : deliveryTax / deliveryGross;
    let deliveryBeforeDiscount = deliveryDiscounts.length > 0 ? getValidatedShopperAmount(deliveryDiscounts[0].beforeDiscount.shopper, currency) : deliveryGross;
    let cashOnDeliveryFee = payload.charges.cashOnDelivery
        ? getValidatedShopperAmount(payload.charges.cashOnDelivery.shopper, currency)
        : 0;
    let cashOnDeliveryTax = payload.charges.cashOnDeliveryTaxes
        ? getValidatedShopperAmount(payload.charges.cashOnDeliveryTaxes.shopper, currency)
        : 0;
    let deliveryDiscountTax = syncDiscounts(order.shipments[0], shippingAdjustments, deliveryDiscounts, 1, deliveryTaxFraction, 'removeShippingPriceAdjustment', pricingContext);
    let deliveryAndCodGross = new Money(deliveryBeforeDiscount, currency)
        .add(new Money(cashOnDeliveryFee, currency))
        .add(new Money(cashOnDeliveryTax, currency));
    let deliveryAndCodTax = new Money(deliveryTax, currency).add(new Money(cashOnDeliveryTax, currency));
    setAmounts(shippingItem, deliveryAndCodGross.value, deliveryAndCodTax.subtract(deliveryDiscountTax).value, 1, pricingContext);
    expectedTax = expectedTax.add(deliveryAndCodTax);
    order.updateTotals();
    let checkoutAmount = new Money(getValidatedShopperAmount(payload.checkoutTotal.shopper, currency), currency);
    if (order.totalGrossPrice.compareTo(checkoutAmount) !== 0) {
        throw new Error('Fixed-price SG order total does not match ESW checkout');
    }
    if (order.totalTax.compareTo(expectedTax) !== 0) {
        throw new Error('Fixed-price SG order tax does not match ESW checkout');
    }

    let ocHelper = orderConfirmationHelper.getEswOcHelper();
    let paymentRecords = ocHelper.getSplitPaymentDetails(payload);
    if (paymentRecords && paymentRecords.length > 0) {
        if (!ocHelper.updateSplitPaymentInOrder(order, paymentRecords, payload, checkoutAmount.value)) {
            throw new Error('Unable to synchronize fixed-price SG payments');
        }
    } else {
        if (order.paymentInstruments.length !== 1) {
            throw new Error('Fixed-price SG payment records are missing');
        }
        order.paymentInstruments[0].paymentTransaction.setAmount(checkoutAmount);
    }
    let paymentAmount = new Money(0, currency);
    order.paymentInstruments.toArray().forEach(function (instrument) {
        paymentAmount = paymentAmount.add(instrument.paymentTransaction.amount);
    });
    if (paymentAmount.compareTo(checkoutAmount) !== 0) {
        throw new Error('Fixed-price SG payments do not match ESW checkout');
    }
};

module.exports = {
    getEswHelper: function () {
        return eswHelper;
    }
};
