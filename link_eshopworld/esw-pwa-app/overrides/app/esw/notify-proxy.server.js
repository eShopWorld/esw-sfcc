'use strict'

import {helpers, ShopperLogin} from 'commerce-sdk-isomorphic'

export const proxyEswOrderConfirmation = async (request, response, config, endpoint) => {

    const siteId = typeof request.query.siteId === 'string' ? request.query.siteId : ''
    const commerceAPI = config.app.commerceAPI
    const {clientId, organizationId, shortCode} = commerceAPI.parameters
    const appOrigin = response.locals.xForwardedOrigin || process.env.APP_ORIGIN


    if (!siteId || !appOrigin) {
        response.status(400).json({
            ResponseCode: '400',
            ResponseText: 'Missing site or storefront origin'
        })
        return
    }

    const shopperLogin = new ShopperLogin({
        parameters: {clientId, organizationId, shortCode, siteId}
    })

    const {access_token: accessToken} = await helpers.loginGuestUser({
        slasClient: shopperLogin,
        parameters: {
            redirectURI: `${appOrigin}/callback`,
            dnt: false
        }
    })


    const target = new URL(
        `/custom/product/v1/organizations/${encodeURIComponent(organizationId)}/${endpoint}`,
        `https://${shortCode}.api.commercecloud.salesforce.com`
    )
    target.searchParams.set('siteId', siteId)

    const headers = {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
    }
    const eswAuthorization = request.get('esw-authorization')
    if (eswAuthorization) {
        headers['c_esw-authorization'] = eswAuthorization
    }
    const basicAuthorization = request.get('authorization')
    if (basicAuthorization && basicAuthorization.indexOf('Basic ') !== -1) {
        headers['c_authorization'] = basicAuthorization
    }

    const upstream = await fetch(target, {
        method: 'POST',
        headers,
        body: JSON.stringify({Body: request.body})
    })

    const body = await upstream.json();

    response
         .status(Number(upstream.headers.get('X-SF-CC-ESW-Notify-Status')) || upstream.status)
    .set(
        'Content-Type',
        upstream.headers.get('Content-Type') || 'application/json'
    )
    .json(body)
}