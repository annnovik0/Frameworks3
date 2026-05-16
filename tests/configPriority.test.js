import { describe, it, before, after } from 'node:test'
import assert from 'node:assert'
import fs from 'node:fs'
import path from 'node:path'
import {
  resolveConfigFromThreeSources,
  validateConfig,
  getMode,
  getPort,
  getTrustedOrigins,
  getRateLimits,
} from '../src/config.js'

describe('Конфигурация и приоритет источников', () => {
  const testConfigDir = path.join(process.cwd(), 'test-temp')
  const testConfigPath = path.join(testConfigDir, 'appsettings.json')

  before(() => {
    if (!fs.existsSync(testConfigDir)) {
      fs.mkdirSync(testConfigDir, { recursive: true })
    }
    const defaultConfig = {
      app: {
        mode: 'учебный',
        port: 3000,
        trustedOrigins: ['http://localhost:5173'],
        rateLimits: {
          readPerMinute: 60,
          writePerMinute: 20,
        },
      },
    }
    fs.writeFileSync(testConfigPath, JSON.stringify(defaultConfig, null, 2))
  })

  after(() => {
    if (fs.existsSync(testConfigDir)) {
      fs.rmSync(testConfigDir, { recursive: true, force: true })
    }
  })

  it('Должен загрузить настройки из файла', () => {
    const cfg = resolveConfigFromThreeSources({
      configPath: testConfigPath,
      env: {},
      argv: [],
    })
    assert.strictEqual(cfg.app.mode, 'учебный')
    assert.strictEqual(cfg.app.port, 3000)
    assert.deepStrictEqual(cfg.app.trustedOrigins, ['http://localhost:5173'])
  })

  it('Переменные окружения должны переопределять файл', () => {
    const env = {
      APP_MODE: 'боевой',
      APP_PORT: '4000',
      APP_TRUSTED_ORIGINS: 'https://example.com,https://test.com',
    }
    const cfg = resolveConfigFromThreeSources({
      configPath: testConfigPath,
      env,
      argv: [],
    })
    assert.strictEqual(cfg.app.mode, 'боевой')
    assert.strictEqual(cfg.app.port, 4000)
    assert.deepStrictEqual(cfg.app.trustedOrigins, [
      'https://example.com',
      'https://test.com',
    ])
  })

  it('Аргументы командной строки должны иметь наивысший приоритет', () => {
    const env = {
      APP_MODE: 'боевой',
      APP_PORT: '4000',
    }
    const argv = [
      '--mode=учебный',
      '--port=5000',
      '--trustedOrigins=http://localhost:8080',
    ]
    const cfg = resolveConfigFromThreeSources({
      configPath: testConfigPath,
      env,
      argv,
    })
    assert.strictEqual(cfg.app.mode, 'учебный')
    assert.strictEqual(cfg.app.port, 5000)
    assert.deepStrictEqual(cfg.app.trustedOrigins, ['http://localhost:8080'])
  })

  it('Должен валидировать порт (только положительные числа до 65535)', () => {
    const validCfg = {
      app: {
        mode: 'учебный',
        port: 8080,
        trustedOrigins: ['http://a.com'],
        rateLimits: { readPerMinute: 10, writePerMinute: 5 },
      },
    }
    const invalidPortCfg = { ...validCfg, app: { ...validCfg.app, port: -100 } }

    assert.strictEqual(validateConfig(validCfg).length, 0)
    assert.ok(
      validateConfig(invalidPortCfg).some((e) =>
        e.includes('Порт задан неверно'),
      ),
    )
  })

  it('Пустой список доверенных источников должен вызывать ошибку', () => {
    const cfg = {
      app: {
        mode: 'учебный',
        port: 3000,
        trustedOrigins: [],
        rateLimits: { readPerMinute: 10, writePerMinute: 5 },
      },
    }
    const errors = validateConfig(cfg)
    assert.ok(
      errors.some((e) => e.includes('Список доверенных источников пуст')),
    )
  })

  it('Некорректный URL доверенного источника должен вызывать ошибку', () => {
    const cfg = {
      app: {
        mode: 'учебный',
        port: 3000,
        trustedOrigins: ['not-a-url', 'http://valid.com'],
        rateLimits: { readPerMinute: 10, writePerMinute: 5 },
      },
    }
    const errors = validateConfig(cfg)
    assert.ok(
      errors.some((e) => e.includes('Доверенный источник задан неверно')),
    )
  })

  it('Лимит записи не должен превышать лимит чтения', () => {
    const cfg = {
      app: {
        mode: 'учебный',
        port: 3000,
        trustedOrigins: ['http://a.com'],
        rateLimits: { readPerMinute: 10, writePerMinute: 20 },
      },
    }
    const errors = validateConfig(cfg)
    assert.ok(
      errors.some((e) => e.includes('Лимит записи не должен быть выше')),
    )
  })
})
