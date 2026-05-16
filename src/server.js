import http from 'node:http'
import {
  resolveConfigFromThreeSources,
  validateConfig,
  getMode,
  getPort,
  getTrustedOrigins,
  getRateLimits,
} from './config.js'
import {
  applySecurityHeaders,
  applyCors,
  createRateLimiter,
} from './security.js'
import { createItemsRepo } from './items.js'

/**
 * Парсинг JSON тела запроса
 */
function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = ''
    req.on('data', (chunk) => {
      body += chunk.toString()
      // Защита от слишком больших тел
      if (body.length > 1024 * 1024) {
        req.destroy()
        reject(new Error('Тело запроса слишком большое'))
      }
    })
    req.on('end', () => {
      if (!body) {
        resolve(null)
        return
      }
      try {
        resolve(JSON.parse(body))
      } catch (err) {
        reject(new Error('Неверный JSON'))
      }
    })
    req.on('error', reject)
  })
}

/**
 * Отправка JSON ответа
 */
function sendJson(res, data, statusCode = 200) {
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(data))
}

/**
 * Запуск сервера
 */
export async function startServer(configPath, env, argv) {
  console.log('📖 Загрузка конфигурации...')

  // 1. Чтение настроек из трёх источников
  const config = resolveConfigFromThreeSources({ configPath, env, argv })

  // 2. Ранняя проверка корректности настроек
  const errors = validateConfig(config)
  if (errors.length > 0) {
    console.error('❌ Ошибки конфигурации:')
    errors.forEach((e) => console.error(`  - ${e}`))
    console.error(
      '\n⚠️ Запуск сервера невозможен. Исправьте настройки и попробуйте снова.',
    )
    process.exit(1)
  }

  // 3. Получение настроек
  const mode = getMode(config)
  const port = getPort(config)
  const trustedOrigins = getTrustedOrigins(config)
  const rateLimits = getRateLimits(config)
  const rateLimiter = createRateLimiter(rateLimits)
  const itemsRepo = createItemsRepo()

  console.log(`✅ Конфигурация загружена успешно`)
  console.log(`🎮 Режим: ${mode === 'учебный' ? '📚 УЧЕБНЫЙ' : '⚔️ БОЕВОЙ'}`)
  console.log(`🔌 Порт: ${port}`)
  console.log(`🔒 Доверенные источники (${trustedOrigins.length}):`)
  trustedOrigins.forEach((o) => console.log(`     ${o}`))
  console.log(
    `📊 Лимиты: чтение ${rateLimits.readPerMinute}/мин, запись ${rateLimits.writePerMinute}/мин`,
  )

  // 4. Создание сервера
  const server = http.createServer(async (req, res) => {
    const startTime = Date.now()

    try {
      // Применяем защитные заголовки
      applySecurityHeaders(res)

      // Проверка CORS (только доверенные источники)
      const origin = req.headers.origin
      if (origin && !trustedOrigins.includes(origin)) {
        if (mode === 'учебный') {
          console.log(`⚠️ Отклонён запрос с недоверенного источника: ${origin}`)
        }
        res.statusCode = 403
        sendJson(res, { error: 'Доступ запрещён: недоверенный источник' }, 403)
        return
      }

      // Применяем CORS заголовки для доверенных источников
      applyCors(req, res, trustedOrigins)

      // Проверка rate limiting
      if (!rateLimiter.allow(req)) {
        if (mode === 'учебный') {
          console.log(
            `⚠️ Превышен лимит запросов для ${req.socket.remoteAddress}`,
          )
        }
        res.statusCode = 429
        const errorResponse =
          mode === 'учебный'
            ? {
                error: 'Слишком много запросов',
                limit:
                  req.method === 'POST'
                    ? rateLimits.writePerMinute
                    : rateLimits.readPerMinute,
                message: 'Пожалуйста, повторите попытку позже',
              }
            : { error: 'Too Many Requests' }
        sendJson(res, errorResponse, 429)
        return
      }

      // Обработка OPTIONS запросов (preflight)
      if (req.method === 'OPTIONS') {
        res.statusCode = 204
        res.end()
        return
      }

      // Маршруты API
      const url = new URL(req.url, `http://${req.headers.host}`)

      // GET /api/items - получение всех товаров
      if (req.method === 'GET' && url.pathname === '/api/items') {
        const items = itemsRepo.list()
        if (mode === 'учебный') {
          console.log(`📖 GET /api/items - возвращено ${items.length} товаров`)
        }
        sendJson(res, items)
        return
      }

      // GET /api/items/:id - получение одного товара
      if (
        req.method === 'GET' &&
        url.pathname.match(/^\/api\/items\/[a-f0-9]+$/)
      ) {
        const id = url.pathname.split('/').pop()
        const item = itemsRepo.get(id)
        if (!item) {
          const error =
            mode === 'учебный'
              ? { error: 'Товар не найден', id }
              : { error: 'Not Found' }
          sendJson(res, error, 404)
          return
        }
        if (mode === 'учебный') {
          console.log(`📖 GET ${url.pathname} - найден товар`)
        }
        sendJson(res, item)
        return
      }

      // POST /api/items - создание товара
      if (req.method === 'POST' && url.pathname === '/api/items') {
        try {
          const body = await parseJsonBody(req)
          if (!body || !body.name || body.price === undefined) {
            const error =
              mode === 'учебный'
                ? {
                    error: 'Неверный запрос',
                    required: { name: 'string', price: 'number' },
                  }
                : { error: 'Bad Request' }
            sendJson(res, error, 400)
            return
          }

          const item = itemsRepo.create(body.name, body.price)
          if (mode === 'учебный') {
            console.log(
              `✍️ POST /api/items - создан товар "${item.name}" за ${item.price}₽`,
            )
          }
          sendJson(res, item, 201)
        } catch (err) {
          const error =
            mode === 'учебный'
              ? { error: 'Ошибка создания товара', message: err.message }
              : { error: 'Internal Server Error' }
          sendJson(res, error, 400)
        }
        return
      }

      // 404 - маршрут не найден
      if (mode === 'учебный') {
        console.log(`❓ Неизвестный маршрут: ${req.method} ${req.url}`)
      }
      const error =
        mode === 'учебный'
          ? { error: 'Маршрут не найден', path: req.url, method: req.method }
          : { error: 'Not Found' }
      sendJson(res, error, 404)
    } catch (err) {
      console.error(`❌ Ошибка обработки запроса: ${err.message}`)
      const error =
        mode === 'учебный'
          ? { error: 'Внутренняя ошибка сервера', message: err.message }
          : { error: 'Internal Server Error' }
      sendJson(res, error, 500)
    } finally {
      if (mode === 'учебный') {
        const duration = Date.now() - startTime
        console.log(`⏱️ Запрос обработан за ${duration}ms`)
      }
    }
  })

  // Запуск сервера
  server.listen(port, '0.0.0.0', () => {
    console.log(`\n🚀 Сервер успешно запущен!`)
    console.log(`📍 http://localhost:${port}`)
    console.log(`📋 Доступные маршруты:`)
    console.log(`   GET    /api/items        - получить все товары`)
    console.log(`   GET    /api/items/:id    - получить товар по ID`)
    console.log(`   POST   /api/items        - создать товар`)
    console.log(`\n💡 Пример запроса:`)
    console.log(`   curl -X POST http://localhost:${port}/api/items \\`)
    console.log(`     -H "Content-Type: application/json" \\`)
    console.log(`     -d '{"name":"Смартфон","price":25000}'`)

    if (mode === 'учебный') {
      console.log(`\n📊 УЧЕБНЫЙ РЕЖИМ: включено подробное логирование`)
    } else {
      console.log(`\n🔒 БОЕВОЙ РЕЖИМ: сообщения об ошибках минимальны`)
    }
    console.log('')
  })

  // Обработка сигналов завершения
  process.on('SIGINT', () => {
    console.log('\n🛑 Получен сигнал SIGINT, остановка сервера...')
    server.close(() => {
      console.log('✅ Сервер остановлен')
      process.exit(0)
    })
  })

  return server
}
