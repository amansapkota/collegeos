'use strict';
require('dotenv').config();

function required(name, fallback) {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') {
    throw new Error(`Missing required environment variable ${name}`);
  }
  return v;
}

const env = {
  nodeEnv: process.env.NODE_ENV || 'production',
  port: parseInt(process.env.PORT || '3000', 10),
  appUrl: process.env.APP_URL || 'http://localhost:3000',
  appName: process.env.APP_NAME || 'Astra College OS',

  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    user: required('DB_USER', 'root'),
    password: process.env.DB_PASSWORD || '',
    database: required('DB_NAME', 'astracollege'),
    connectionLimit: parseInt(process.env.DB_POOL || '8', 10),
  },

  jwt: {
    secret: required('JWT_SECRET'),
    accessTtl: process.env.JWT_ACCESS_TTL || '30m',
    refreshDays: parseInt(process.env.JWT_REFRESH_DAYS || '14', 10),
  },

  uploads: {
    dir: process.env.UPLOAD_DIR || require('path').join(__dirname, '..', '..', 'storage', 'uploads'),
    maxMb: parseInt(process.env.UPLOAD_MAX_MB || '25', 10),
  },

  mail: {
    host: process.env.SMTP_HOST || '',
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.MAIL_FROM || 'Astra College OS <no-reply@astracloud.host>',
    enabled: process.env.MAIL_ENABLED !== 'false',
  },

  institution: {
    name: process.env.INSTITUTION_NAME || 'Astra College',
    shortName: process.env.INSTITUTION_SHORT || 'ACO',
    logoUrl: process.env.INSTITUTION_LOGO || 'https://drive.astracloud.host/astracloud-logo-ondark.png',
    currency: process.env.CURRENCY || 'NPR',
  },
};

module.exports = env;
