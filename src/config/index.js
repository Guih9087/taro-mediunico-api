'use strict';

const isProduction = process.env.NODE_ENV === 'production';

function jwtSecret() {
    const secret = process.env.JWT_SECRET;
    if (!secret || secret.length < 32) {
        throw new Error('JWT_SECRET precisa ter no mínimo 32 caracteres. Configure o arquivo .env.');
    }
    return secret;
}

function demoEnabled() {
    return !isProduction && process.env.DEMO_MODE === 'true';
}

function allowedOrigins() {
    return (process.env.ALLOWED_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000')
        .split(',').map(origin => origin.trim()).filter(Boolean);
}

module.exports = { jwtSecret, demoEnabled, allowedOrigins, isProduction };
