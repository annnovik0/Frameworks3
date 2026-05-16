import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert'
import {
  applySecurityHeaders,
  applyCors,
  createRateLimiter,
} from '../src/security.js'

describe('Безопасность и ограничения', () => {
  describe('Защитные заголовки', () => {
    it('Должен устанавливать X-Content-Type-Options', () => {
      const headers = {}
      const res = {
        setHeader: (k, v) => {
          headers[k] = v
        },
      }
      applySecurityHeaders(res)
      assert.strictEqual(headers['X-Content-Type-Options'], 'nosniff')
    })

    it('Должен устанавливать X-Frame-Options', () => {
      const headers = {}
      const res = {
        setHeader: (k, v) => {
          headers[k] = v
        },
      }
      applySecurityHeaders(res)
      assert.strictEqual(headers['X-Frame-Options'], 'DENY')
    })

    it('Должен устанавливать Cache-Control', () => {
      const headers = {}
      const res = {
        setHeader: (k, v) => {
          headers[k] = v
        },
      }
      applySecurityHeaders(res)
      assert.ok(headers['Cache-Control'].includes('no-store'))
    })
  })

  describe('CORS и доверенные источники', () => {
    it('Доверенный источник должен получать CORS заголовки', () => {
      const req = { headers: { origin: 'https://trusted.com' } }
      const headers = {}
      const res = {
        setHeader: (k, v) => {
          headers[k] = v
        },
      }
      applyCors(req, res, ['https://trusted.com'])
      assert.strictEqual(
        headers['Access-Control-Allow-Origin'],
        'https://trusted.com',
      )
    })

    it('Недоверенный источник не должен получать CORS заголовки', () => {
      const req = { headers: { origin: 'https://evil.com' } }
      let corsSet = false
      const res = {
        setHeader: (k, v) => {
          if (k === 'Access-Control-Allow-Origin') corsSet = true
        },
      }
      applyCors(req, res, ['https://trusted.com'])
      assert.strictEqual(corsSet, false)
    })

    it('Запрос без origin не должен получать CORS заголовки', () => {
      const req = { headers: {} }
      let corsSet = false
      const res = {
        setHeader: (k, v) => {
          if (k === 'Access-Control-Allow-Origin') corsSet = true
        },
      }
      applyCors(req, res, ['https://trusted.com'])
      assert.strictEqual(corsSet, false)
    })
  })

  describe('Rate Limiting', () => {
    let limiter
    const mockReq = (method, url, ip = '127.0.0.1') => ({
      method,
      url,
      socket: { remoteAddress: ip },
    })

    beforeEach(() => {
      limiter = createRateLimiter({ readPerMinute: 3, writePerMinute: 1 })
    })

    it('Должен разрешать чтение в пределах лимита', () => {
      const req = mockReq('GET', '/api/items')
      assert.ok(limiter.allow(req))
      assert.ok(limiter.allow(req))
      assert.ok(limiter.allow(req))
      assert.strictEqual(limiter.allow(req), false) // 4-й запрос должен быть отклонён
    })

    it('Должен разрешать запись в пределах лимита', () => {
      const req = mockReq('POST', '/api/items')
      assert.ok(limiter.allow(req))
      assert.strictEqual(limiter.allow(req), false) // 2-й запрос должен быть отклонён
    })

    it('Разные IP должны иметь разные счётчики', () => {
      const req1 = mockReq('GET', '/api/items', '192.168.1.1')
      const req2 = mockReq('GET', '/api/items', '192.168.1.2')

      for (let i = 0; i < 3; i++) {
        assert.ok(limiter.allow(req1))
      }
      assert.strictEqual(limiter.allow(req1), false)

      // Другой IP должен иметь свои лимиты
      for (let i = 0; i < 3; i++) {
        assert.ok(limiter.allow(req2))
      }
      assert.strictEqual(limiter.allow(req2), false)
    })

    it('GET на не-API маршруты не должен учитываться в лимитах', () => {
      const req = mockReq('GET', '/')
      for (let i = 0; i < 10; i++) {
        assert.ok(limiter.allow(req))
      }
    })
  })
})
