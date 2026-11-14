import test from 'node:test';import assert from 'node:assert/strict';
import {createApplication} from './application.js';
const base={LOOKOUT_MODE:'secure',LOOKOUT_AUTH:'supabase',DATABASE_URL:'postgresql://runtime@127.0.0.1/test',SUPABASE_URL:'https://project.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',APP_ORIGIN:'https://app.example'};
test('missing identity connection fails before database access even if administrator URL exists',async()=>{
 await assert.rejects(createApplication({...base,MIGRATION_DATABASE_URL:'postgresql://admin@127.0.0.1/test'}),error => error.startupCategory === 'configuration_missing');
});
test('application rejects shared runtime/identity login instead of weakening credential separation',async()=>{
 await assert.rejects(createApplication({...base,AUTH_DATABASE_URL:base.DATABASE_URL}),error => error.startupCategory === 'configuration_invalid');
});
test('local development auth reaches its normal separation check without requiring hosted provider configuration',async()=>{
 await assert.rejects(createApplication({NODE_ENV:'development',LOOKOUT_MODE:'secure',LOOKOUT_AUTH:'local-dev',DATABASE_URL:base.DATABASE_URL,AUTH_DATABASE_URL:base.DATABASE_URL}),error=>error.startupCategory==='configuration_invalid');
});


test('same effective username is rejected when one URI percent-encodes it', async () => {
  const identityUrl = base.DATABASE_URL.replace('runtime@', '%72untime@');
  await assert.rejects(createApplication({ ...base, AUTH_DATABASE_URL: identityUrl }),
    error => error.startupCategory === 'configuration_invalid');
});

test('local development authentication rejects a remote identity database before connecting', async () => {
  await assert.rejects(createApplication({
    ...base, NODE_ENV: 'development', LOOKOUT_AUTH: 'local-dev', APP_ORIGIN: 'http://127.0.0.1:4173',
    AUTH_DATABASE_URL: 'postgresql://identity@remote.example/db?sslmode=verify-full',
  }), error => error.startupCategory === 'configuration_invalid');
});
