import assert from 'node:assert/strict';
import test from 'node:test';
import { pdnConsentPurposes, pdnOperatorConfig, pdnOperatorConfigured, pdnConsentOperatorProfileDefaults } from './pdn-operator-config.js';

const completeEnv = {
  PDN_OPERATOR_NAME: 'Тестовый оператор СПК',
  PDN_OPERATOR_INN: '1234567890',
  PDN_OPERATOR_OGRN: '1234567890123',
  PDN_OPERATOR_ADDRESS: 'Тестовый адрес, не использовать в production',
  PDN_OPERATOR_CONTACT: 'privacy-test@example.invalid',
  PDN_RESPONSIBLE: 'Тестовый ответственный, должность, контакт',
  PDN_OPERATOR_RETENTION: 'Тестовый срок: 1 год после завершения цели',
  PDN_PROCESSORS: 'Не привлекаются (тестовая конфигурация)',
  PDN_CONSENT_DATA_CATEGORIES: 'Тестовые контактные данные',
  PDN_CONSENT_OPERATIONS: 'Сбор, хранение, удаление (тест)',
  PDN_CONSENT_PURPOSES_JSON: JSON.stringify([{ code: 'test_staff_purpose', label: 'Тестовая цель, не для production' }]),
};

test('empty PDN environment blocks consent form configuration', () => {
  assert.equal(pdnOperatorConfigured({}), false);
  assert.deepEqual(pdnConsentPurposes({}), []);
  assert.equal(Object.values(pdnOperatorConfig({})).every(value => value === ''), true);
});

test('partial and malformed PDN environment remains blocked', () => {
  assert.equal(pdnOperatorConfigured({ PDN_OPERATOR_NAME: 'Тест' }), false);
  assert.equal(pdnOperatorConfigured({ ...completeEnv, PDN_OPERATOR_INN: 'not-an-inn' }), false);
  assert.equal(pdnOperatorConfigured({ ...completeEnv, PDN_CONSENT_PURPOSES_JSON: '{broken' }), false);
  assert.equal(pdnOperatorConfigured({ ...completeEnv, PDN_CONSENT_PURPOSES_JSON: JSON.stringify([{ code: 'duplicate', label: 'Первая цель' }, { code: 'duplicate', label: 'Вторая цель' }]) }), false);
});

test('complete synthetic test configuration passes without embedding real operator data', () => {
  assert.equal(pdnOperatorConfigured(completeEnv), true);
  assert.deepEqual(pdnConsentPurposes(completeEnv), [{ code: 'test_staff_purpose', label: 'Тестовая цель, не для production' }]);
});


test('SPK operator profile has safe legal-entity defaults and allows environment overrides', () => {
  const defaults = pdnConsentOperatorProfileDefaults({});
  assert.equal(defaults.inn, '7720352009');
  assert.equal(defaults.ogrn, '1167746829579');
  assert.match(defaults.address, /^115408,/);
  assert.equal(defaults.policyUrl, '/personal-data-policy.html');
  assert.match(defaults.responsible, /не указан/i);
  const configured = pdnConsentOperatorProfileDefaults({
    PDN_OPERATOR_NAME: 'СПК «ХОРОШОВО-1»',
    PDN_OPERATOR_ADDRESS: 'Адрес из подтверждённых документов',
    PDN_RESPONSIBLE: 'Ответственный из переменных окружения',
    PDN_RESPONSIBLE_BASIS: 'Протокол правления № 1',
  });
  assert.equal(configured.legalName, 'СПК «ХОРОШОВО-1»');
  assert.equal(configured.address, 'Адрес из подтверждённых документов');
  assert.equal(configured.responsible, 'Ответственный из переменных окружения');
  assert.equal(configured.responsibleBasis, 'Протокол правления № 1');
});
