/**
 * Helper script to get all ESW site preferences
 **/
const eswHelper = require('*/cartridge/scripts/helper/eswCoreHelper').getEswHelper;
const collections = require('*/cartridge/scripts/util/collections');

const BasketMgr = require('dw/order/BasketMgr');
const StringUtils = require('dw/util/StringUtils');
const URLUtils = require('dw/web/URLUtils');
const Currency = require('dw/util/Currency');
const Logger = require('dw/system/Logger');
const Constants = require('*/cartridge/scripts/util/Constants');

/**
 * function to get the product line item metadata.
 * sends custom attributes in
 * @param {Object} pli - productLineItem
 * @return {Array} arr - metadata Array
 */
function getProductLineMetadataItems(pli) {
    let metadataItems = eswHelper.getProductLineMetadataItemsPreference(),
        obj,
        arr = [],
        i = 0;
    if (!empty(metadataItems)) {
        // eslint-disable-next-line guard-for-in, no-restricted-syntax
        for (let item in metadataItems) {
            let metadataItem = metadataItems[item];
            i = metadataItem.indexOf('|');

            // Product line custom attribute ID
            let pliCustomAttrID = metadataItem.substring(i + 1);
            let pliCustomAttrValue = (pliCustomAttrID in pli.custom && !!pli.custom[pliCustomAttrID]) ? pli.custom[pliCustomAttrID] : null;

            if (!empty(pliCustomAttrValue)) {
                obj = {
                    name: metadataItem.substring(0, i),
                    value: pliCustomAttrValue
                };
                arr.push(obj);
            }
        }
    }
    return arr.length > 0 ? arr : null;
}

/**
 * Convert promotion message, remove all HTML and done price conversion
 * base upon HTML markup e.g: <span class="esw-price">C$35</span>
 * @param {string} promotionMessageString - Promotion callout
 * @param {Obj} selectedCountryDetail - PWA kit parameter for country detail
 * @param {Obj} selectedCountryLocalizeObj - PWA kit parameter for country localize object
 * @returns {string} promotionMessageFinal - Converted message
 */
function convertPromotionMessage(promotionMessageString, selectedCountryDetail, selectedCountryLocalizeObj) {
    if(eswHelper.isEswEnabledSparkPricingConversion()) {
        return promotionMessageString;
    }
    let promotionMessageFinal = null,
        eswPrice,
        selectedCurrency,
        selectedFxRate;
    try {
        let eswCalculationHelper = require('*/cartridge/scripts/helper/eswCalculationHelper').getEswCalculationHelper;
        if (!empty(selectedCountryDetail)) {
            selectedCurrency = selectedCountryDetail.defaultCurrencyCode;
            selectedFxRate = selectedCountryLocalizeObj.selectedFxRate;
        } else {
            selectedCurrency = !empty(request.httpCookies['esw.currency']) ? request.httpCookies['esw.currency'].value : eswHelper.getDefaultCurrencyForCountry(eswHelper.getAvailableCountry());
            selectedFxRate = eswHelper.strToJson(session.privacy.fxRate || null);
        }
        let storeFrontCurrencySymbol = Currency.getCurrency(selectedCurrency).symbol;
        let PromotionMessageWithoutHtml = !empty(promotionMessageString) ? promotionMessageString.replace(/<(?:"[^"]*"['"]*|'[^']*'['"]*|[^'">])+>/g, '') : '';
        if (empty(selectedFxRate) || empty(promotionMessageString) || promotionMessageString.indexOf('esw-price') === -1) {
            return PromotionMessageWithoutHtml;
        }
        let enableRounding = eswHelper.isEswRoundingsEnabled();
        let disableRounding = !enableRounding && (promotionMessageString.indexOf('data-disable-rounding') !== -1);
        let msgDiscountPriceHtml = promotionMessageString.match(/<span class="esw-price"(.*?)>(.*?)<\/span>/gi);
        let discountPriceFromHtml = (!empty(msgDiscountPriceHtml) && msgDiscountPriceHtml.length > 0) ? msgDiscountPriceHtml[0].replace(/[^0-9.]+/gi, '') : 0;
        let discountCurrency = (!empty(msgDiscountPriceHtml) && msgDiscountPriceHtml.length > 0) ? msgDiscountPriceHtml[0].replace(/[0-9.]+/gi, '').replace(/<[^>]*[>$]|&nbsp;|&zwnj;|&raquo;|&laquo;|&gt;/g, '') : storeFrontCurrencySymbol;
        if (!empty(selectedCountryDetail)) {
            eswPrice = eswHelper.getMoneyObject((!empty(discountPriceFromHtml)) ? Number(discountPriceFromHtml) : 0, false, disableRounding, false, selectedCountryLocalizeObj).value;
        } else {
            eswPrice = eswCalculationHelper.getMoneyObject((!empty(discountPriceFromHtml)) ? Number(discountPriceFromHtml) : 0, false, disableRounding, false, null);
        }
        promotionMessageFinal = PromotionMessageWithoutHtml
            .replace(discountCurrency, storeFrontCurrencySymbol)
            .replace(discountPriceFromHtml, eswPrice);
    } catch (e) {
        Logger.error('ESW convert promotion message error: ' + e);
    }
    return promotionMessageFinal;
}

/**
 * Returns the promotion message for a given price adjustment and product.
 * If a matching callout exists in promotionsCalloutsMessages, returns its calloutText.
 * Otherwise, returns the default lineItemText.
 *
 * @param {Object} priceAdjustment - The price adjustment object.
 * @param {Object} item - The product line item object (must have productID).
 * @param {Object} promotionsCalloutsMessages - The callouts messages object.
 * @param {Object} localizeObj - localizeObj
 * @returns {string} - The resolved promotion message.
 */
function getProductPromotionMessage(priceAdjustment, item, promotionsCalloutsMessages, localizeObj) {
    let promotionMessage = priceAdjustment.lineItemText;
    if (promotionsCalloutsMessages && promotionsCalloutsMessages[item.UUID]) {
        let promotionCalloutObj = promotionsCalloutsMessages[item.UUID].find(function(promo) {
            return promo.promotionID === priceAdjustment.promotionID;
        });
        if (!empty(promotionCalloutObj)) {
            promotionMessage = promotionCalloutObj.calloutText;
        }
    } else if (priceAdjustment) {
        let promotion = priceAdjustment.getPromotion();
        let shopperCountry = localizeObj && 'countryCode' in localizeObj ? localizeObj.countryCode : null;
        if (promotion) {
            if (empty(shopperCountry)) {
                let param = request.httpParameters;
                shopperCountry = !empty(param['country-code']) && !empty(param['country-code'][0]) ? param['country-code'][0] : null;
            }
            let calloutMsg = promotion.getCalloutMsg();
            if (!empty(shopperCountry)) {
                let selectedCountryDetail = eswHelper.getCountryDetailByParam(shopperCountry);
                let selectedCountryLocalizeObj = eswHelper.getCountryLocalizeObj(selectedCountryDetail);
                return !empty(calloutMsg) && 'markup' in calloutMsg ? convertPromotionMessage(calloutMsg.markup, selectedCountryDetail, selectedCountryLocalizeObj) : '';
            } else {
                // @ts-expect-error Expected 3 arguments, but got 1
                return !empty(calloutMsg) && 'markup' in calloutMsg ? convertPromotionMessage(calloutMsg.markup) : '';
            }
        }
    }
    return promotionMessage;
}

/**
 * function to get product unit price info
 * @param {Object} item - productLineItem
 * @param {Object} order - order
 * @param {Object} localizeObj - localizeObj
 * @param {Object} conversionPrefs - conversionPrefs
 * @returns {Object} - line item pricing info
 */
function getProductUnitPriceInfo(item, order, localizeObj, conversionPrefs, promotionsCalloutsMessages) {
    let currencyExponent = !empty(session.privacy.rounding) && 'currencyExponent' in JSON.parse(session.privacy.rounding) ? JSON.parse(session.privacy.rounding).currencyExponent : 3;
    if (!empty(order) && !empty(conversionPrefs) && 'selectedRoundingRule' in conversionPrefs) {
        currencyExponent = conversionPrefs.selectedRoundingRule[0].currencyExponent;
    }
    const eswCoreApiHelper = require('*/cartridge/scripts/helper/eswCoreApiHelper');
    const pricingHelper = require('*/cartridge/scripts/helper/eswPricingHelper').eswPricingHelper;
    let finalPrice;
    let itemDiscounts = [],
        currencyCode,
        discountedAmount,
        productUnitPriceInfo,
        itemDiscount = {};
    let isScapiRequest = request.isSCAPI();
    let responseMapping = null;
    if (isScapiRequest) {
        responseMapping = eswCoreApiHelper.headlessSiteMappingValue();
    }
    let isPwaOrSfNextScapiRequest = isScapiRequest && (
        responseMapping === Constants.PWA_MAPPING_MODE ||
        responseMapping === Constants.SFNEXT_MAPPING_MODE
    );
    try {
        if (!empty(order)) {
            finalPrice = pricingHelper.getConvertedPrice(item.basePrice.value, localizeObj, conversionPrefs);
        } else {
            finalPrice = eswHelper.getMoneyObject(item.basePrice.value, false, false).value;
        }
        if (isScapiRequest) {
            currencyCode = localizeObj.localizeCountryObj.currencyCode;
            let selectedCountryDetail = eswHelper.getSelectedCountryDetail(localizeObj.localizeCountryObj.countryCode);
            let isFixedPriceCountry = selectedCountryDetail ? selectedCountryDetail.isFixedPriceModel : false;
            if (!isFixedPriceCountry) {
                currencyCode = eswHelper.setCurrencyISO(localizeObj);
            }
        } else {
            currencyCode = eswHelper.setCurrencyISO(localizeObj);
        }
        // Apply product level promotions
        // eslint-disable-next-line no-loop-func
        collections.forEach(item.priceAdjustments, function (priceAdjustment) {
            let promotionMessage = getProductPromotionMessage(priceAdjustment, item, (promotionsCalloutsMessages && 'productDiscounts' in promotionsCalloutsMessages ? promotionsCalloutsMessages.productDiscounts : ''), localizeObj);
            if (priceAdjustment.appliedDiscount.type === 'FIXED_PRICE' && !isPwaOrSfNextScapiRequest) {
                if (!empty(localizeObj)) {
                    let selectedCountryDetail = eswHelper.getCountryDetailByParam(request.httpParameters);
                    let selectedCountryLocalizeObj = eswHelper.getCountryLocalizeObj(selectedCountryDetail);
                    localizeObj.applyRoundingModel = selectedCountryLocalizeObj.applyRoundingModel.toString();
                    discountedAmount = eswHelper.getMoneyObject(priceAdjustment.appliedDiscount.fixedPrice, false, false, false, selectedCountryLocalizeObj).value * item.quantity.value;
                } else {
                    discountedAmount = eswHelper.getMoneyObject(priceAdjustment.appliedDiscount.fixedPrice, false, false).value * priceAdjustment.quantity;
                }
                if (priceAdjustment.quantity < item.quantity.value) {
                    if (!empty(localizeObj)) {
                        discountedAmount = pricingHelper.getConvertedPrice(priceAdjustment.appliedDiscount.fixedPrice, localizeObj, conversionPrefs) * item.quantity.value;
                    } else {
                        discountedAmount += (item.quantity.value - priceAdjustment.quantity) * eswHelper.getMoneyObject(item.basePrice.value, false, false).value;
                    }
                }
                discountedAmount = (finalPrice - (discountedAmount / priceAdjustment.quantity));
            } else if (priceAdjustment.appliedDiscount.type === 'BONUS_CHOICE') {
                if (!empty(localizeObj)) {
                    let selectedCountryDetail = eswHelper.getCountryDetailByParam(request.httpParameters);
                    let selectedCountryLocalizeObj = eswHelper.getCountryLocalizeObj(selectedCountryDetail);
                    discountedAmount = (eswHelper.getMoneyObject((priceAdjustment.priceValue * -1), false, false, false, selectedCountryLocalizeObj).value / item.quantity.value).toFixed(currencyExponent);
                } else {
                    discountedAmount = (eswHelper.getMoneyObject((priceAdjustment.priceValue * -1), false, false, false).value / item.quantity.value).toFixed(currencyExponent);
                }
            } else {
                // eslint-disable-next-line no-lonely-if
                if (!empty(localizeObj)) {
                    let selectedCountryDetail = eswHelper.getCountryDetailByParam(request.httpParameters);
                    let selectedCountryLocalizeObj = eswHelper.getCountryLocalizeObj(selectedCountryDetail);
                    discountedAmount = (eswHelper.getMoneyObject((priceAdjustment.priceValue * -1), false, false, true, selectedCountryLocalizeObj).value / item.quantity.value).toFixed(currencyExponent);
                } else {
                    discountedAmount = (eswHelper.getMoneyObject((priceAdjustment.priceValue * -1), false, false, true).value / item.quantity.value).toFixed(currencyExponent);
                }
            }
            discountedAmount = empty(order) ? parseFloat(discountedAmount).toFixed(currencyExponent) : parseFloat(discountedAmount);
            finalPrice = finalPrice.toFixed(currencyExponent);
            itemDiscount = {
                'title': priceAdjustment.promotionID,
                'description': convertPromotionMessage(promotionMessage),
                'discount': {
                    'currency': currencyCode,
                    'amount': discountedAmount
                },
                'beforeDiscount': {
                    'currency': currencyCode,
                    'amount': finalPrice
                }
            };
            itemDiscounts.push(itemDiscount);
            // multiply by quantity for next iteration
            finalPrice -= discountedAmount;
        });
        productUnitPriceInfo = {
            'price': {
                'currency': currencyCode,
                'amount': Number.parseFloat(finalPrice).toFixed(currencyExponent)
            },
            'discounts': itemDiscounts
        };
        return productUnitPriceInfo;
    } catch (e) {
        Logger.error('ESW product unit price error: ' + e);
        return null;
    }
}

/**
 * function to get HeadlessCartDiscountamount
 * @param {string} shopperCurrency - shopperCurrency
 * @param {Object} eachPriceAdjustment - eachPriceAdjustment
 * @returns {Object} - cart discount converted price info
 */
function getHeadlessCartDiscountamount(shopperCurrency, eachPriceAdjustment) {
    if (request.isSCAPI() && eswHelper.isEswEnabledEmbeddedCheckout() &&
        eachPriceAdjustment.custom && eachPriceAdjustment.custom.thresholdDiscountType === 'order') {
        return eachPriceAdjustment.priceValue * -1;
    }
    if (eachPriceAdjustment.custom && eachPriceAdjustment.custom.thresholdDiscountType === 'order' &&
        !eswHelper.isEswEnabledEmbeddedCheckout() &&
        (request.isSCAPI() || empty(request.httpParameters['country-code']))) {
        return eachPriceAdjustment.priceValue * -1;
    }
    let isPwa = false;
    let selectedCountryDetail = null;
    let selectedCountryLocalizeObj = null;
    let discountPrice;
    let param = request.httpParameters;
    let countryCode = !empty(param['country-code']) && !empty(param['country-code'][0]) ? param['country-code'][0] : null;
    let applyCountryAdjustments = !empty(param.applyAdjust) && !empty(param.applyAdjust[0]) ? param.applyAdjust[0] : 'true';
    let applyRoundingModel = !empty(param.applyRounding) && !empty(param.applyRounding[0]) ? param.applyRounding[0] : 'true';

    // if countryCode is null, its PWA
    if (empty(countryCode)) {
        isPwa = true;
        selectedCountryDetail = eswHelper.getCountryDetailByParam(request.httpParameters);
        selectedCountryLocalizeObj = eswHelper.getCountryLocalizeObj(selectedCountryDetail);
        countryCode = selectedCountryDetail.countryCode;
        applyCountryAdjustments = selectedCountryLocalizeObj.applyCountryAdjustments;
        applyRoundingModel = selectedCountryLocalizeObj.applyRoundingModel;
    }

    try {
        if (isPwa) {
            // Directly convert the price from getMoneyObject
            discountPrice = eswHelper.getMoneyObject((eachPriceAdjustment.priceValue * -1), false, false, true, selectedCountryLocalizeObj).value;
        } else {
            let pricingHelper = require('*/cartridge/scripts/helper/eswPricingHelper').eswPricingHelper;
            let localizeObj,
                conversionPrefs;
            if (!empty(countryCode) && eswHelper.checkIsEswAllowedCountry(countryCode)) {
                if (!empty(shopperCurrency)) {
                    localizeObj = {
                        localizeCountryObj: {
                            countryCode: countryCode,
                            currencyCode: shopperCurrency
                        },
                        applyCountryAdjustments: applyCountryAdjustments,
                        applyRoundingModel: applyRoundingModel
                    };
                    conversionPrefs = pricingHelper.getConversionPreference(localizeObj);
                }
            }
            if (eachPriceAdjustment.appliedDiscount.type !== dw.campaign.Discount.TYPE_FIXED_PRICE) {
                localizeObj.applyRoundingModel = 'false';
            }
            discountPrice = pricingHelper.getConvertedPrice((eachPriceAdjustment.priceValue * -1), localizeObj, conversionPrefs);
        }
    } catch (error) {
        Logger.error('ESW cart discount calculation price error: ' + error);
    }
    return discountPrice;
}

/**
 * function to get product unit price info
 * @param {Object} cart - productLineItem
 * @param {number} beforeDiscountParam - amount before discount
 * @param {string} shopperCurrency - The currency of the shopper
 * @param {boolean} isExternalCall - isExternalCall
 * @param {boolean} shopperCountry - shopperCountry
 * @returns {Object} - cart discount price info
 */
function getCartDiscountPriceInfo(cart, beforeDiscountParam, shopperCurrency, isExternalCall, shopperCountry) {
    try {
        let currencyExponent = !empty(session.privacy.rounding) && 'currencyExponent' in JSON.parse(session.privacy.rounding) ? JSON.parse(session.privacy.rounding).currencyExponent : 3;
        if (!empty(isExternalCall) && isExternalCall) {
            let eswCountryRoundingRules = eswHelper.getESWCountryRoundingRules(shopperCountry);
            if (!empty(eswCountryRoundingRules)) {
                currencyExponent = eswCountryRoundingRules[0].roundingModels[0].currencyExponent;
            }
        }
        let beforeDiscount = beforeDiscountParam,
            obj = {},
            cartDiscounts = [],
            currencyCode = eswHelper.setCurrencyISO(),
            allPriceAdjustmentIter = cart.priceAdjustments.iterator(),
            cartDiscount = {};
        if (!empty(shopperCurrency)) {
            currencyCode = eswHelper.isEswEnabledSparkPricingConversion() ? eswHelper.getBaseCurrency() : shopperCurrency;
        }
        while (allPriceAdjustmentIter.hasNext()) {
            let eachPriceAdjustment = allPriceAdjustmentIter.next();
            if (eachPriceAdjustment.promotion && eswHelper.isThresholdEnabled(eachPriceAdjustment.promotion)) {
                /* eslint-disable no-continue */
                continue;
            }
            let discountValue;
            // skip priceadjustments and FXrates for threshold order level discounts only
            if (eachPriceAdjustment.custom && eachPriceAdjustment.custom.thresholdDiscountType === 'order') {
                discountValue = empty(isExternalCall) ? eachPriceAdjustment.priceValue * -1 : getHeadlessCartDiscountamount(shopperCurrency, eachPriceAdjustment);
            } else {
                discountValue = empty(isExternalCall) ? eswHelper.getMoneyObject((eachPriceAdjustment.priceValue * -1), false, false, true).value : getHeadlessCartDiscountamount(shopperCurrency, eachPriceAdjustment);
            }
            if ((eachPriceAdjustment.promotion && eachPriceAdjustment.promotion.promotionClass === dw.campaign.Promotion.PROMOTION_CLASS_ORDER) || eachPriceAdjustment.custom.thresholdDiscountType === 'order') {
                cartDiscount = {
                    'title': eachPriceAdjustment.promotionID,
                    'description': eachPriceAdjustment.lineItemText,
                    'discount': {
                        'currency': currencyCode,
                        'amount': eachPriceAdjustment.custom.thresholdDiscountType === 'order' ? String(discountValue) : discountValue.toFixed(currencyExponent)
                    },
                    'beforeDiscount': {
                        'currency': currencyCode,
                        'amount': beforeDiscount.toFixed(currencyExponent)
                    }
                };
                cartDiscounts.push(cartDiscount);
                beforeDiscount -= discountValue;
            }
        }
        if (cartDiscounts.length > 0) {
            let finalAmount = cartDiscount.beforeDiscount.amount - cartDiscount.discount.amount;
            obj = {
                'price': {
                    'currency': currencyCode,
                    'amount': finalAmount.toFixed(currencyExponent)
                },
                'discounts': cartDiscounts
            };
        }
        return obj;
    } catch (e) {
        Logger.error('ESW cart discount price error: {0} {1}', e.message, e.stack);
    }
    return null;
}

/**
 * function to get line items for version 3
 * @param {Object} order - order
 * @param {Object} countryCode - countryCode
 * @param {Object} currencyCode - currencyCode
 * @param {Array} promotionsCalloutsMessages - promotions callouts messages
* @returns {Object} - cart items
 */
function getLineItemsV3(order, countryCode, currencyCode, promotionsCalloutsMessages) {
    let pricingHelper = require('*/cartridge/scripts/helper/eswPricingHelper').eswPricingHelper;
    let Transaction = require('dw/system/Transaction');
    let currentBasket = order || BasketMgr.currentBasket,
        lineItems = [],
        loopCtr = 1;
    let finalCartSubtotal = 0,
        localizeObj,
        conversionPrefs;
    if (empty(currencyCode)) {
        currencyCode = eswHelper.setCurrencyISO();
    }
    if (!empty(order)) {
        localizeObj = {
            localizeCountryObj: {
                countryCode: countryCode,
                currencyCode: currencyCode
            },
            applyCountryAdjustments: 'true',
            applyRoundingModel: 'true'
        };

        conversionPrefs = pricingHelper.getConversionPreference(localizeObj);
    }
    // eslint-disable-next-line guard-for-in, no-restricted-syntax
    for (let lineItemNumber in currentBasket.allProductLineItems) {
        let item = currentBasket.allProductLineItems[lineItemNumber];

        if (empty(order)) {
            // eslint-disable-next-line no-loop-func
            Transaction.wrap(function () {
                item.custom.eswLineItemId = loopCtr++;
            });
        }
        let color,
            size,
            eswImageType;
        if (!empty(item.product)) {
            let productVariationModel = item.product.variationModel;
            color = productVariationModel.getProductVariationAttribute('color') && !empty(productVariationModel.getSelectedValue(productVariationModel.getProductVariationAttribute('color'))) ? productVariationModel.getSelectedValue(productVariationModel.getProductVariationAttribute('color')).displayValue : null;
            size = productVariationModel.getProductVariationAttribute('size') && !empty(productVariationModel.getSelectedValue(productVariationModel.getProductVariationAttribute('size'))) ? productVariationModel.getSelectedValue(productVariationModel.getProductVariationAttribute('size')).displayValue : null;
            eswImageType = eswHelper.geteswImageType();
        }

        let productTitle = StringUtils.truncate(item.productName, 100, 'TRUNCATE_CHAR', '');
        let cartItem = {
            'quantity': item.quantity.value,
            'estimatedDeliveryDateFromRetailer': null,
            'lineItemId': item.custom.eswLineItemId,
            'product': {
                'productCode': item.productID,
                'upc': null,
                'title': productTitle,
                'description': item.productName, // we are using product name/title instead of description. ESW checkout page displays description as product title. same field is used for product title name in ESW OMS which is used for logistic flows.
                'productUnitPriceInfo': !empty(order) ? getProductUnitPriceInfo(item, order, localizeObj, conversionPrefs, promotionsCalloutsMessages) : getProductUnitPriceInfo(item, null, null, null, promotionsCalloutsMessages),
                'imageUrl': !empty(eswImageType) ? item.product.getImage(eswImageType, 0).httpURL.toString() : '',
                'productUrl': URLUtils.https('Product-Show', 'pid', item.product.ID).toString(),
                'color': !empty(color) ? color : '',
                'size': !empty(size) ? size : '',
                'isNonStandardCatalogItem': false,
                'metadataItems': getProductLineMetadataItems(item),
                'isDigitalProduct': eswHelper.isEswDigitalProduct(item.product),
                'isReturnProhibited': eswHelper.isReturnProhibited(item.product, countryCode)
            },
            'cartGrouping': 'Group 1',
            'metadataItems': null
        };
        if (eswHelper.isEnabledMultiOrigin()) {
            cartItem.FulfilmentCountryIso = !empty(item.product.custom.eswFulfilmentCountryIso) ? item.product.custom.eswFulfilmentCountryIso : '';
        }
        lineItems.push(cartItem);
        finalCartSubtotal += Number(cartItem.product.productUnitPriceInfo.price.amount * item.quantity.value);
    }
    return { lineItems: lineItems, finalCartSubtotal: finalCartSubtotal };
}

/**
 * function to get shopper checkout experience for version 3
 * @param {string} shopperLocale - shopperLocale
 * @returns {Object} target object
 */
function getShopperCheckoutExperience(shopperLocale) {
    let currentBasket = BasketMgr.getCurrentBasket();
    let metaDataObj = eswHelper.getMappedBasketMetadata(currentBasket);
    let checkoutExp = {
        'useDeliveryContactDetailsForPaymentContactDetails': !!eswHelper.isUseDeliveryContactDetailsForPaymentContactDetailsPrefEnabled(),
        'emailMarketingOptIn': customer.profile && customer.profile.custom.eswMarketingOptIn ? customer.profile.custom.eswMarketingOptIn : false,
        'smsMarketingOptIn': customer.profile && customer.profile.custom.eswSMSMarketingOptIn ? customer.profile.custom.eswSMSMarketingOptIn : false,
        'registeredProfileId': customer.profile ? customer.profile.customerNo : null,
        'shopperCultureLanguageIso': !empty(shopperLocale) ? shopperLocale.replace(/[_]+/g, '-') : request.getHttpCookies()['esw.LanguageIsoCode'].value.replace(/[_]+/g, '-'),
        'expressPaymentMethod': null,
        'metadataItems': metaDataObj.metaDataArray,
        'registration': metaDataObj.registration,
        'sessionTimeout': eswHelper.getEswSessionTimeout()
    };
    if (eswHelper.getEswOptinsEnabled()) {
        checkoutExp.marketingOptIns = eswHelper.getMarketingOptIns();
    }
    if (!customer.authenticated) {
        session.custom.userSessionID = session.sessionID;
    }
    return checkoutExp;
}
/**
 * Gets the delivery discounts.
 * @param {Object} cart - he cart object.
 * @param {Object} isConversionDisabled - Whether conversion is disabled.
 * @param {Object} localizeObj - The localization object.
 * @param {Object} conversionPrefs - The conversion preferences.
 * @returns {Object|null} - The delivery discounts object or null if the cart is empty.
 */
function getDeliveryDiscounts(cart, isConversionDisabled, localizeObj, conversionPrefs) {
    if (empty(cart)) return null;

    let priceFormat = eswHelper.getDeliveryDiscountsPriceFormat(cart, localizeObj, conversionPrefs);

    let beforeDiscount = (isConversionDisabled || cart.defaultShipment.shippingTotalPrice.value === 0)
        ? cart.defaultShipment.shippingTotalPrice.value
        : priceFormat;

    let ShippingDiscounts = [];
    let currencyCode = eswHelper.getDeliveryDiscountsCurrencyCode(localizeObj, session);
    let shippingPriceAdjustmentIter = cart.defaultShipment.shippingPriceAdjustments.iterator();

    if (localizeObj) localizeObj.applyRoundingModel = 'false';

    while (shippingPriceAdjustmentIter.hasNext()) {
        let shippingPriceAdjustment = shippingPriceAdjustmentIter.next();
        if (shippingPriceAdjustment.promotion && eswHelper.isThresholdEnabled(shippingPriceAdjustment.promotion)) {
            continue;
        }

        let shippingDiscountAmount = eswHelper.calculateShippingDiscountAmount(
            shippingPriceAdjustment,
            beforeDiscount,
            isConversionDisabled,
            localizeObj,
            conversionPrefs
        );

        let shippingDiscount = eswHelper.createShippingDiscount(
            shippingPriceAdjustment,
            shippingDiscountAmount,
            beforeDiscount,
            currencyCode,
            localizeObj,
            conversionPrefs
        );

        ShippingDiscounts.push(shippingDiscount);
        beforeDiscount -= shippingDiscount.discount.amount;
    }

    if (localizeObj) localizeObj.applyRoundingModel = 'true';

    let obj = {
        'ShippingDiscounts': ShippingDiscounts,
        'finalPrice': beforeDiscount
    };

    return obj;
}

module.exports = {
    getLineItemsV3: getLineItemsV3,
    getCartDiscountPriceInfo: getCartDiscountPriceInfo,
    getShopperCheckoutExperience: getShopperCheckoutExperience,
    getDeliveryDiscounts: getDeliveryDiscounts,
    convertPromotionMessage: convertPromotionMessage,
    getProductUnitPriceInfo: getProductUnitPriceInfo,
    getHeadlessCartDiscountamount: getHeadlessCartDiscountamount
};
